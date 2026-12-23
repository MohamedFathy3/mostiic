import type { FastifyInstance } from 'fastify';
import { and, asc, desc, eq, inArray, ne, sql } from 'drizzle-orm';
import { DecideIn, InvoiceIn, POIn, PurchasePayIn, PurchaseRequestIn, QuoteIn, ReceiveIn, can, type Me } from '@mostiic/shared';
import type { Db } from '../db/client.ts';
import { events, movements, parties, poInvoices, poLines, poPayments, prLines, purchaseOrders, purchaseRequests, quotes, stock, tasks, users } from '../db/schema.ts';
import { Crud } from '../core/crud.ts';
import { forbidden, notFound, rule } from '../core/errors.ts';
import { allow, pid } from '../core/http.ts';
import type { Notify } from './notify.ts';

const r2 = (n: number) => Math.round(n * 100) / 100;
/** الأسعار تبان للي بيشتري وللي بيوافق. المخازن تشوف الأصناف والكميات بس */
const seesPrices = (me: Me) => can(me.role, 'buy') || can(me.role, 'approve');
const seesAll = (me: Me) => seesPrices(me) || can(me.role, 'receive');

/**
 * الدورة: طلب شراء ← موافقة ← عروض أسعار ← أمر شراء للعرض المختار ← استلام (ويدخل المخزن) ← فواتير ← دفع
 */
export class PurchaseService {
  readonly reqs; readonly pos;
  constructor(private db: Db, private notify: Notify) { this.reqs = new Crud(db, purchaseRequests); this.pos = new Crud(db, purchaseOrders); }

  private log(eventId: number | null, me: Me, text: string) { if (eventId) this.notify.logIn(this.db, eventId, me.id, text); this.notify.changed(eventId, 'purchases', 'finance'); }

  async list(me: Me) {
    const rows = await this.db.select({ r: purchaseRequests, event: events.title, requester: users.name, lines: sql<number>`(select count(*) from ${prLines} l where l.request_id = ${purchaseRequests.id})`, est: sql<number>`(select coalesce(sum(l.est_price * l.qty), 0) / 100.0 from ${prLines} l where l.request_id = ${purchaseRequests.id})`, quotes: sql<number>`(select count(*) from ${quotes} q where q.request_id = ${purchaseRequests.id})` })
      .from(purchaseRequests).leftJoin(events, eq(events.id, purchaseRequests.eventId)).innerJoin(users, eq(users.id, purchaseRequests.requesterId))
      .where(seesAll(me) ? undefined : eq(purchaseRequests.requesterId, me.id)).orderBy(desc(purchaseRequests.id)).limit(500);
    return rows.map((x) => ({ ...x.r, event: x.event, requester: x.requester, lines: Number(x.lines), quotes: Number(x.quotes), ...(seesPrices(me) ? { est: +x.est } : {}) }));
  }
  async get(me: Me, id: number) {
    const [x] = await this.db.select({ r: purchaseRequests, event: events.title, requester: users.name }).from(purchaseRequests).leftJoin(events, eq(events.id, purchaseRequests.eventId)).innerJoin(users, eq(users.id, purchaseRequests.requesterId)).where(eq(purchaseRequests.id, id));
    if (!x || (!seesAll(me) && x.r.requesterId !== me.id)) throw notFound('الطلب');
    const prices = seesPrices(me);
    const [lines, qs, os, ts] = await Promise.all([
      this.db.select().from(prLines).where(eq(prLines.requestId, id)).orderBy(asc(prLines.id)),
      prices ? this.db.select({ q: quotes, party: parties.name, phone: parties.phone }).from(quotes).innerJoin(parties, eq(parties.id, quotes.partyId)).where(eq(quotes.requestId, id)).orderBy(asc(quotes.total)) : Promise.resolve([]),
      this.db.select({ id: purchaseOrders.id }).from(purchaseOrders).where(eq(purchaseOrders.requestId, id)),
      this.db.select({ id: tasks.id, title: tasks.title, status: tasks.status, eventId: tasks.eventId }).from(tasks).where(eq(tasks.requestId, id)),
    ]);
    return { ...x.r, event: x.event, requester: x.requester, lines: lines.map((l) => (prices ? l : { ...l, estPrice: null })), quotes: qs.map((q) => ({ ...q.q, party: q.party, phone: q.phone })), orders: await Promise.all(os.map((o) => this.order(me, o.id))), tasks: ts };
  }
  async create(me: Me, body: unknown) {
    const { lines, ...v } = PurchaseRequestIn.parse(body);
    if (v.eventId) { const [e] = await this.db.select({ id: events.id }).from(events).where(eq(events.id, v.eventId)); if (!e) throw notFound('الإيفنت'); }
    const id = this.db.transaction((tx) => {
      const rid = Number(tx.insert(purchaseRequests).values({ ...v, requesterId: me.id }).run().lastInsertRowid);
      tx.insert(prLines).values(lines.map((l) => ({ ...l, requestId: rid }))).run();
      return rid;
    });
    this.log(v.eventId ?? null, me, `طلب شراء: ${v.title}`);
    const bosses = await this.db.select({ email: users.email }).from(users).where(and(inArray(users.role, ['admin', 'manager']), eq(users.active, true)));
    for (const b of bosses) await this.notify.mail(b.email, `طلب شراء مستني موافقتك: ${v.title}`, { lines: [`${me.name} طلب ${lines.length} صنف.`], button: 'افتح الطلب', path: `/purchases/${id}` });
    return id;
  }
  async decide(me: Me, id: number, body: unknown) {
    const d = DecideIn.parse(body), r = await this.reqs.get(id);
    if (r.status !== 'pending') throw rule('الطلب ده اتاخد فيه قرار قبل كده');
    await this.reqs.set(id, { status: d.approved ? 'approved' : 'rejected', decidedById: me.id, decidedAt: new Date(), decisionNote: d.note });
    this.log(r.eventId, me, `${d.approved ? 'وافق على' : 'رفض'} طلب شراء ${r.title}`);
    const [u] = await this.db.select({ email: users.email }).from(users).where(eq(users.id, r.requesterId));
    await this.notify.mail(u?.email, `طلب الشراء ${d.approved ? 'اتوافق عليه' : 'اترفض'}: ${r.title}`, { lines: [d.note ?? ''], button: 'افتح الطلب', path: `/purchases/${id}` });
  }
  async addQuote(me: Me, requestId: number, body: unknown) {
    const v = QuoteIn.parse(body), r = await this.reqs.get(requestId);
    if (r.status !== 'approved') throw rule(r.status === 'pending' ? 'الطلب لسه مستني الموافقة' : 'الطلب ده مش مفتوح لعروض أسعار');
    const [p] = await this.db.select({ id: parties.id }).from(parties).where(eq(parties.id, v.partyId)); if (!p) throw notFound('المورد');
    const id = Number(this.db.insert(quotes).values({ ...v, requestId }).run().lastInsertRowid);
    this.notify.changed(null, 'purchases'); return id;
  }
  async removeQuote(id: number) {
    const [q] = await this.db.select().from(quotes).where(eq(quotes.id, id)); if (!q) throw notFound('العرض');
    if (q.chosen) throw rule('العرض ده اتعمل بيه أمر شراء');
    this.db.delete(quotes).where(eq(quotes.id, id)).run(); this.notify.changed(null, 'purchases');
  }
  /** أمر الشراء من العرض المختار. الأصناف بتتنقل من الطلب */
  async order(me: Me, id: number) {
    const [x] = await this.db.select({ o: purchaseOrders, party: parties.name, phone: parties.phone, event: events.title, title: purchaseRequests.title }).from(purchaseOrders).innerJoin(parties, eq(parties.id, purchaseOrders.partyId)).innerJoin(purchaseRequests, eq(purchaseRequests.id, purchaseOrders.requestId)).leftJoin(events, eq(events.id, purchaseOrders.eventId)).where(eq(purchaseOrders.id, id));
    if (!x) throw notFound('أمر الشراء');
    const prices = seesPrices(me);
    const [lines, inv] = await Promise.all([this.db.select().from(poLines).where(eq(poLines.poId, id)).orderBy(asc(poLines.id)), prices ? this.invoices(id) : Promise.resolve([])]);
    const billed = r2(inv.reduce((a, i) => a + i.amount, 0)), paid = r2(inv.reduce((a, i) => a + i.paid, 0));
    const { total, ...o } = x.o;
    return { ...o, no: `PO-${String(id).padStart(4, '0')}`, party: x.party, phone: x.phone, event: x.event, title: x.title, lines, ...(prices ? { total, invoices: inv, billed, paid, left: r2(total - paid) } : {}) };
  }
  private async invoices(poId: number) {
    const inv = await this.db.select().from(poInvoices).where(eq(poInvoices.poId, poId)).orderBy(asc(poInvoices.id));
    const pays = inv.length ? await this.db.select().from(poPayments).where(inArray(poPayments.invoiceId, inv.map((i) => i.id))).orderBy(asc(poPayments.paidAt)) : [];
    return inv.map((i) => { const p = pays.filter((x) => x.invoiceId === i.id), paid = r2(p.reduce((a, x) => a + x.amount, 0)); return { ...i, payments: p, paid, left: r2(i.amount - paid) }; });
  }
  async orders(me: Me) {
    const rows = await this.db.select({ id: purchaseOrders.id }).from(purchaseOrders).orderBy(desc(purchaseOrders.id)).limit(300);
    return Promise.all(rows.map((r) => this.order(me, r.id)));
  }
  async createOrder(me: Me, requestId: number, body: unknown) {
    const v = POIn.parse(body), r = await this.reqs.get(requestId);
    if (r.status !== 'approved') throw rule('الطلب لازم يكون متوافق عليه ومفيهوش أمر شراء');
    const [q] = await this.db.select().from(quotes).where(and(eq(quotes.id, v.quoteId), eq(quotes.requestId, requestId)));
    if (!q) throw notFound('العرض');
    const id = this.db.transaction((tx) => {
      const lines = tx.select().from(prLines).where(eq(prLines.requestId, requestId)).all();
      const po = Number(tx.insert(purchaseOrders).values({ requestId, quoteId: q.id, partyId: q.partyId, eventId: r.eventId, total: q.total, expectedAt: v.expectedAt ?? null, createdById: me.id }).run().lastInsertRowid);
      tx.insert(poLines).values(lines.map((l) => ({ poId: po, name: l.name, qty: l.qty, unit: l.unit, category: l.category }))).run();
      tx.update(quotes).set({ chosen: true }).where(eq(quotes.id, q.id)).run();
      tx.update(purchaseRequests).set({ status: 'ordered' }).where(eq(purchaseRequests.id, requestId)).run();
      return po;
    }, { behavior: 'immediate' });
    const [p] = await this.db.select({ name: parties.name }).from(parties).where(eq(parties.id, q.partyId));
    this.log(r.eventId, me, `أمر شراء لـ${p?.name}: ${r.title}`);
    return id;
  }
  /** الاستلام: لو toStock الأصناف بتدخل المخزن، باسم الإيفنت لو الطلب ليه إيفنت */
  async receive(me: Me, poId: number, body: unknown) {
    const v = ReceiveIn.parse(body);
    const out = this.db.transaction((tx) => {
      const po = tx.select().from(purchaseOrders).where(eq(purchaseOrders.id, poId)).get();
      if (!po) throw notFound('أمر الشراء');
      if (po.status === 'cancelled' || po.status === 'received') throw rule('أمر الشراء ده مقفول');
      const lines = tx.select().from(poLines).where(eq(poLines.poId, poId)).all(), no = `PO-${String(poId).padStart(4, '0')}`;
      for (const x of v.lines) {
        if (!x.qty) continue;
        const l = lines.find((y) => y.id === x.lineId);
        if (!l) throw notFound('الصنف');
        if (l.received + x.qty > l.qty) throw rule(`${l.name}: المطلوب ${l.qty} ووصل قبل كده ${l.received}`);
        l.received += x.qty;
        let item = l.stockItemId;
        if (v.toStock) {
          if (item) { const s = tx.select().from(stock).where(eq(stock.id, item)).get()!; tx.update(stock).set({ total: s.total + x.qty, inside: s.inside + x.qty }).where(eq(stock.id, item)).run(); }
          else item = Number(tx.insert(stock).values({ name: l.name, category: l.category ?? 'ops', originEventId: po.eventId, total: x.qty, inside: x.qty, notes: `من ${no}` }).run().lastInsertRowid);
          tx.insert(movements).values({ itemId: item, eventId: po.eventId, type: 'in', qty: x.qty, note: `استلام ${no}${v.note ? `: ${v.note}` : ''}`, userId: me.id }).run();
        }
        tx.update(poLines).set({ received: l.received, stockItemId: item }).where(eq(poLines.id, l.id)).run();
      }
      const all = lines.every((l) => l.received >= l.qty), status = all ? 'received' : 'partial';
      tx.update(purchaseOrders).set({ status }).where(eq(purchaseOrders.id, poId)).run();
      if (all) tx.update(purchaseRequests).set({ status: 'done' }).where(eq(purchaseRequests.id, po.requestId)).run();
      return { po, all };
    }, { behavior: 'immediate' });
    this.log(out.po.eventId, me, `استلم ${out.all ? 'كل' : 'جزء من'} أمر الشراء PO-${String(poId).padStart(4, '0')}`);
    this.notify.changed(out.po.eventId, 'stock');
    if (out.all) await this.wakeTasks(out.po.requestId);
    return { status: out.all ? 'received' : 'partial' };
  }
  /** الشراء وصل: المهام اللي كانت مستنياه بتتفتح، وصاحبها يوصله إيميل */
  private async wakeTasks(requestId: number) {
    const ts = await this.db.select({ title: tasks.title, eventId: tasks.eventId, email: users.email }).from(tasks).leftJoin(users, eq(users.id, tasks.assigneeId)).where(and(eq(tasks.requestId, requestId), ne(tasks.status, 'done')));
    for (const t of ts) { this.notify.changed(t.eventId); await this.notify.mail(t.email, `الحاجة وصلت: ${t.title}`, { lines: ['الشراء اللي المهمة كانت مستنياه وصل، وتقدر تبدأ.'], button: 'افتح مهامي', path: '/' }); }
  }
  async cancel(me: Me, poId: number) {
    const po = await this.pos.get(poId);
    const [l] = await this.db.select({ n: sql<number>`coalesce(sum(${poLines.received}), 0)` }).from(poLines).where(eq(poLines.poId, poId));
    if (Number(l?.n)) throw rule('في حاجات وصلت من أمر الشراء ده، فمش هينفع يتلغي');
    const [i] = await this.db.select({ id: poInvoices.id }).from(poInvoices).where(eq(poInvoices.poId, poId)).limit(1);
    if (i) throw rule('أمر الشراء عليه فواتير');
    this.db.transaction((tx) => {
      tx.update(purchaseOrders).set({ status: 'cancelled' }).where(eq(purchaseOrders.id, poId)).run();
      tx.update(quotes).set({ chosen: false }).where(eq(quotes.id, po.quoteId)).run();
      tx.update(purchaseRequests).set({ status: 'approved' }).where(eq(purchaseRequests.id, po.requestId)).run();
    });
    this.log(po.eventId, me, `لغى أمر الشراء PO-${String(poId).padStart(4, '0')}`);
  }
  async addInvoice(me: Me, poId: number, body: unknown) {
    const v = InvoiceIn.parse(body), po = await this.pos.get(poId);
    if (po.status === 'cancelled') throw rule('أمر الشراء ده اتلغى');
    const [b] = await this.db.select({ n: sql<number>`coalesce(sum(${poInvoices.amount}), 0) / 100.0` }).from(poInvoices).where(eq(poInvoices.poId, poId));
    if (r2(+b!.n + v.amount) > po.total) throw rule(`الفواتير هتعدّي قيمة أمر الشراء (${po.total} ج.م)`);
    const id = Number(this.db.insert(poInvoices).values({ ...v, poId, createdById: me.id }).run().lastInsertRowid);
    this.log(po.eventId, me, `فاتورة ${v.no} على PO-${String(poId).padStart(4, '0')}`);
    return id;
  }
  async pay(me: Me, invoiceId: number, body: unknown) {
    const v = PurchasePayIn.parse(body);
    const [i] = await this.db.select({ i: poInvoices, eventId: purchaseOrders.eventId }).from(poInvoices).innerJoin(purchaseOrders, eq(purchaseOrders.id, poInvoices.poId)).where(eq(poInvoices.id, invoiceId));
    if (!i) throw notFound('الفاتورة');
    const [p] = await this.db.select({ n: sql<number>`coalesce(sum(${poPayments.amount}), 0) / 100.0` }).from(poPayments).where(eq(poPayments.invoiceId, invoiceId));
    if (r2(+p!.n + v.amount) > i.i.amount) throw rule(`الباقي على الفاتورة ${r2(i.i.amount - +p!.n)} ج.م بس`);
    this.db.insert(poPayments).values({ ...v, invoiceId, userId: me.id }).run();
    this.log(i.eventId, me, `دفع ${v.amount} ج.م لفاتورة ${i.i.no}`);
  }
  /** أرقام الصفحة الرئيسية للمشتريات */
  async stats(me: Me) {
    const [s] = await this.db.select({ pending: sql<number>`sum(${purchaseRequests.status} = 'pending')`, approved: sql<number>`sum(${purchaseRequests.status} = 'approved')`, ordered: sql<number>`sum(${purchaseRequests.status} = 'ordered')` }).from(purchaseRequests);
    const [o] = seesPrices(me) ? this.db.all<{ open: number; due: number }>(sql`select (select coalesce(sum(total), 0) / 100.0 from purchase_orders where status <> 'cancelled') - (select coalesce(sum(amount), 0) / 100.0 from po_payments) open, (select coalesce(sum(i.amount), 0) / 100.0 from po_invoices i) - (select coalesce(sum(amount), 0) / 100.0 from po_payments) due`) : [];
    return { pending: Number(s?.pending ?? 0), approved: Number(s?.approved ?? 0), ordered: Number(s?.ordered ?? 0), ...(o ? { open: r2(+o.open), due: r2(+o.due) } : {}) };
  }
}

export function purchaseRoutes(app: FastifyInstance, s: PurchaseService) {
  const team = { preHandler: allow('team') }, buy = { preHandler: allow('buy') }, ok = { ok: true };
  app.get('/purchases', team, async (req) => s.list(req.me));
  app.get('/purchases/stats', team, async (req) => s.stats(req.me));
  app.get('/purchases/:id', team, async (req) => s.get(req.me, pid(req)));
  app.post('/purchases', team, async (req) => ({ id: await s.create(req.me, req.body) }));
  app.post('/purchases/:id/decision', { preHandler: allow('approve') }, async (req) => { await s.decide(req.me, pid(req), req.body); return ok; });
  app.post('/purchases/:id/quotes', buy, async (req) => ({ id: await s.addQuote(req.me, pid(req), req.body) }));
  app.delete('/quotes/:id', buy, async (req) => { await s.removeQuote(pid(req)); return ok; });
  app.post('/purchases/:id/order', buy, async (req) => ({ id: await s.createOrder(req.me, pid(req), req.body) }));
  app.get('/orders', { preHandler: async (req) => { if (!can(req.me.role, 'buy') && !can(req.me.role, 'receive') && !can(req.me.role, 'approve')) throw forbidden(); } }, async (req) => s.orders(req.me));
  app.post('/orders/:id/receive', { preHandler: allow('receive') }, async (req) => s.receive(req.me, pid(req), req.body));
  app.post('/orders/:id/cancel', buy, async (req) => { await s.cancel(req.me, pid(req)); return ok; });
  app.post('/orders/:id/invoices', buy, async (req) => ({ id: await s.addInvoice(req.me, pid(req), req.body) }));
  app.post('/invoices/:id/payments', { preHandler: allow('money') }, async (req) => { await s.pay(req.me, pid(req), req.body); return ok; });
}
