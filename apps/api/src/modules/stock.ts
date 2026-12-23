import type { FastifyInstance } from 'fastify';
import { aliasedTable, and, asc, desc, eq, sql, type SQL } from 'drizzle-orm';
import { FixIn, LossIn, OutIn, ReserveIn, ReturnIn, StockIn, StockPatch, id as Id, type Me } from '@mostiic/shared';
import { z } from 'zod';
import type { Db, Tx } from '../db/client.ts';
import { events, files, movements, reservations, stock, users } from '../db/schema.ts';
import { Crud } from '../core/crud.ts';
import { AppError, notFound, rule } from '../core/errors.ts';
import { allow, pid } from '../core/http.ts';
import type { Notify } from './notify.ts';

type Item = typeof stock.$inferSelect;
type Res = typeof reservations.$inferSelect;
const left = (r: Pick<Res, 'out' | 'back' | 'lost'>) => r.out - r.back - r.lost;

export class StockService {
  readonly repo;
  constructor(private db: Db, private notify: Notify) { this.repo = new Crud(db, stock); }

  /** المشغول من صنف في فترة:
   *  - حجز في نفس الأيام: المحجوز ناقص اللي رجع أو ضاع
   *  - حجز في أيام تانية: اللي بره فعلًا، لو اتأخر عن ميعاد رجوعه أو خرج بدري */
  private busy(item: SQL, from: Date, to: Date, except = 0) {
    return sql<number>`(select coalesce(sum(case when r.from_at < ${+to} and r.to_at > ${+from} then r.qty - r.qty_back - r.qty_lost when r.to_at < ${Date.now()} or r.from_at >= ${+to} then r.qty_out - r.qty_back - r.qty_lost else 0 end), 0) from ${reservations} r where r.item_id = ${item} and r.event_id <> ${except})`;
  }
  async list(q: { q?: string; from?: Date; to?: Date; eventId?: number }) {
    const from = q.from ?? new Date(), to = q.to ?? new Date(from.getTime() + 864e5);
    const rows = await this.db.select({ i: stock, origin: events.title, busy: this.busy(sql.raw('`stock_items`.`id`'), from, to), photo: sql<number | null>`(select max(f.id) from ${files} f where f.entity = 'stock' and f.entity_id = ${stock.id} and f.kind = 'photo' and f.ready = 1)` })
      .from(stock).leftJoin(events, eq(events.id, stock.originEventId))
      .where(and(q.q ? sql`(instr(lower(${stock.name}), ${q.q.toLowerCase()}) or instr(lower(${stock.serial}), ${q.q.toLowerCase()}))` : undefined, q.eventId ? eq(stock.originEventId, q.eventId) : undefined)).orderBy(asc(stock.name)).limit(500);
    return rows.map((r) => ({ ...r.i, origin: r.origin, photo: r.photo, free: Math.max(0, r.i.total - r.i.broken - Number(r.busy)) }));
  }
  async get(id: number) {
    const target = aliasedTable(events, 'target');
    const [i, res, mv] = await Promise.all([
      this.db.select({ i: stock, origin: events.title }).from(stock).leftJoin(events, eq(events.id, stock.originEventId)).where(eq(stock.id, id)),
      this.db.select({ r: reservations, event: events.title }).from(reservations).innerJoin(events, eq(events.id, reservations.eventId)).where(eq(reservations.itemId, id)).orderBy(desc(reservations.fromAt)),
      this.db.select({ m: movements, event: target.title, user: users.name }).from(movements).leftJoin(target, eq(target.id, movements.eventId)).innerJoin(users, eq(users.id, movements.userId)).where(eq(movements.itemId, id)).orderBy(desc(movements.id)).limit(200),
    ]);
    if (!i[0]) throw notFound('الصنف');
    return { ...i[0].i, origin: i[0].origin, reservations: res.map((x) => ({ ...x.r, event: x.event, left: left(x.r) })), movements: mv.map((x) => ({ ...x.m, event: x.event, user: x.user })) };
  }
  async byEvent(eventId: number) {
    const o = aliasedTable(events, 'o');
    const r = await this.db.select({ r: reservations, name: stock.name, location: stock.location, serial: stock.serial, origin: o.title }).from(reservations).innerJoin(stock, eq(stock.id, reservations.itemId)).leftJoin(o, eq(o.id, stock.originEventId)).where(eq(reservations.eventId, eventId)).orderBy(asc(stock.name));
    return r.map((x) => ({ ...x.r, name: x.name, location: x.location, serial: x.serial, origin: x.origin, left: left(x.r) }));
  }
  async create(me: Me, body: unknown) {
    const { qty, ...v } = StockIn.parse(body);
    const id = this.db.transaction((tx) => {
      const itemId = Number(tx.insert(stock).values({ ...v, total: qty, inside: qty }).run().lastInsertRowid);
      tx.insert(movements).values({ itemId, eventId: v.originEventId, type: 'in', qty, userId: me.id }).run(); return itemId;
    });
    if (v.originEventId) await this.notify.log(v.originEventId, me.id, `دخّل ${qty} ${v.name} المخزن`);
    this.notify.changed(v.originEventId ?? null, 'stock'); return id;
  }
  /** كل حركة معاملة واحدة، فلو اتنين خرّجوا في نفس اللحظة العدد مايغلطش */
  private async move<R>(itemId: number, eventId: number | null, fn: (tx: Tx, i: Item, r: Res | undefined) => R) {
    const out = this.db.transaction((tx) => {
      const i = tx.select().from(stock).where(eq(stock.id, itemId)).get();
      if (!i) throw notFound('الصنف');
      const r = eventId ? tx.select().from(reservations).where(and(eq(reservations.itemId, itemId), eq(reservations.eventId, eventId))).get() : undefined;
      return fn(tx, i, r);
    }, { behavior: 'immediate' });
    this.notify.changed(eventId, 'stock'); return out;
  }
  async reserve(me: Me, itemId: number, body: unknown) {
    const v = ReserveIn.parse(body); if (v.toAt <= v.fromAt) throw new AppError(400, 'ميعاد الرجوع لازم يكون بعد الخروج');
    return this.move(itemId, v.eventId, (tx, i, r) => {
      if (i.owner === 'client' && i.originEventId !== v.eventId && !v.clientConsent) throw rule('الصنف ده ملك عميل. لازم موافقته قبل ما يخرج لإيفنت تاني');
      const b = tx.select({ n: this.busy(sql`${itemId}`, v.fromAt, v.toAt, v.eventId) }).from(stock).where(eq(stock.id, itemId)).get();
      const free = i.total - i.broken - Number(b!.n);
      if (v.qty > free) throw rule(`المتاح في الأيام دي ${Math.max(0, free)} بس`);
      if (r && v.qty < r.out) throw rule(`خرج منهم ${r.out} فعلًا`);
      const vals = { qty: v.qty, fromAt: v.fromAt, toAt: v.toAt };
      if (r) tx.update(reservations).set(vals).where(eq(reservations.id, r.id)).run(); else tx.insert(reservations).values({ ...vals, itemId, eventId: v.eventId }).run();
    });
  }
  async cancel(id: number) {
    const [r] = await this.db.select().from(reservations).where(eq(reservations.id, id)); if (!r) throw notFound('الحجز');
    await this.move(r.itemId, r.eventId, (tx, _i, cur) => { if (!cur) throw notFound('الحجز'); if (cur.out) throw rule('الحاجة خرجت من المخزن. سجّل رجوعها'); tx.delete(reservations).where(eq(reservations.id, id)).run(); });
  }
  async out(me: Me, itemId: number, body: unknown) {
    const v = OutIn.parse(body);
    await this.move(itemId, v.eventId, (tx, i, r) => {
      if (!r) throw rule('احجز الصنف للإيفنت الأول');
      if (v.qty > r.qty - r.out) throw rule(`المحجوز اللي لسه ماخرجش ${r.qty - r.out} بس`);
      if (v.qty > i.inside) throw rule(`الموجود جوه المخزن دلوقتي ${i.inside} بس`);
      tx.update(stock).set({ inside: i.inside - v.qty }).where(eq(stock.id, itemId)).run();
      tx.update(reservations).set({ out: r.out + v.qty }).where(eq(reservations.id, r.id)).run();
      tx.insert(movements).values({ itemId, eventId: v.eventId, type: 'out', qty: v.qty, recipient: v.recipient, note: v.note, userId: me.id }).run();
      this.notify.logIn(tx, v.eventId, me.id, `خرّج ${v.qty} ${i.name} واستلمها ${v.recipient}`);
    });
  }
  async back(me: Me, itemId: number, body: unknown) {
    const v = ReturnIn.parse(body), n = v.good + v.damaged;
    return this.move(itemId, v.eventId, (tx, i, r) => {
      const l = r ? left(r) : 0; if (!r || n > l) throw rule(`اللي بره عند الإيفنت ده ${l} بس`);
      tx.update(stock).set({ inside: i.inside + v.good, broken: i.broken + v.damaged }).where(eq(stock.id, itemId)).run();
      tx.update(reservations).set({ back: r.back + n }).where(eq(reservations.id, r.id)).run();
      tx.insert(movements).values({ itemId, eventId: v.eventId, type: 'return', qty: n, damaged: v.damaged, note: v.note, userId: me.id }).run();
      this.notify.logIn(tx, v.eventId, me.id, `رجّع ${n} ${i.name}${v.damaged ? ` منهم ${v.damaged} تالف` : ''}${l - n ? `، ولسه ناقص ${l - n}` : ''}`);
      return { missing: l - n };
    });
  }
  async loss(me: Me, itemId: number, body: unknown) {
    const v = LossIn.parse(body);
    await this.move(itemId, v.eventId, (tx, i, r) => {
      const l = r ? left(r) : 0; if (!r || v.qty > l) throw rule(`اللي بره عند الإيفنت ده ${l} بس`);
      tx.update(stock).set({ total: i.total - v.qty }).where(eq(stock.id, itemId)).run();
      tx.update(reservations).set({ lost: r.lost + v.qty }).where(eq(reservations.id, r.id)).run();
      tx.insert(movements).values({ itemId, eventId: v.eventId, type: 'loss', qty: v.qty, note: v.note, userId: me.id }).run();
      this.notify.logIn(tx, v.eventId, me.id, `سجّل فقد ${v.qty} ${i.name}`);
    });
  }
  async fix(me: Me, itemId: number, body: unknown, ok: boolean) {
    const v = FixIn.parse(body);
    await this.move(itemId, null, (tx, i) => {
      if (v.qty > i.broken) throw rule(`في الصيانة ${i.broken} بس`);
      tx.update(stock).set({ broken: i.broken - v.qty, ...(ok ? { inside: i.inside + v.qty } : { total: i.total - v.qty }) }).where(eq(stock.id, itemId)).run();
      tx.insert(movements).values({ itemId, type: ok ? 'repair' : 'scrap', qty: v.qty, note: v.note, userId: me.id }).run();
    });
  }
}

const ListQ = z.object({ q: z.string().max(100).optional(), from: z.coerce.date().optional(), to: z.coerce.date().optional(), eventId: Id.optional() });
export function stockRoutes(app: FastifyInstance, s: StockService, notify: Notify) {
  const team = { preHandler: allow('team') }, store = { preHandler: allow('store') }, ok = { ok: true };
  app.get('/stock', team, async (req) => s.list(ListQ.parse(req.query)));
  app.get('/stock/:id', team, async (req) => s.get(pid(req)));
  app.get('/events/:id/stock', team, async (req) => s.byEvent(pid(req)));
  app.post('/stock', store, async (req) => ({ id: await s.create(req.me, req.body) }));
  app.patch('/stock/:id', store, async (req) => { await s.repo.set(pid(req), StockPatch.parse(req.body)); notify.changed(null, 'stock'); return ok; });
  app.post('/stock/:id/reserve', store, async (req) => { await s.reserve(req.me, pid(req), req.body); return ok; });
  app.delete('/reservations/:id', store, async (req) => { await s.cancel(pid(req)); return ok; });
  app.post('/stock/:id/out', store, async (req) => { await s.out(req.me, pid(req), req.body); return ok; });
  app.post('/stock/:id/return', store, async (req) => s.back(req.me, pid(req), req.body));
  app.post('/stock/:id/loss', store, async (req) => { await s.loss(req.me, pid(req), req.body); return ok; });
  app.post('/stock/:id/repair', store, async (req) => { await s.fix(req.me, pid(req), req.body, true); return ok; });
  app.post('/stock/:id/scrap', store, async (req) => { await s.fix(req.me, pid(req), req.body, false); return ok; });
}
