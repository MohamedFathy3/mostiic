import { randomBytes } from 'node:crypto';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { and, asc, eq, sql } from 'drizzle-orm';
import { AcceptIn, ClientDecisionIn, FeedbackIn, PlanIn, SignIn, STAGE } from '@mostiic/shared';
import type { Db } from '../db/client.ts';
import { clientItems, events, feedback, files, floorPlans, reservations, stock, users } from '../db/schema.ts';
import type { Storage } from '../core/ports.ts';
import { notFound, rule } from '../core/errors.ts';
import { allow, pid } from '../core/http.ts';
import type { Notify } from './notify.ts';
import type { DesignService } from './work.ts';
import { type ClientService, counts, latestDesigns } from './office.ts';

const token = () => randomBytes(18).toString('base64url');
const STAGES = Object.keys(STAGE) as (keyof typeof STAGE)[];
type Ev = typeof events.$inferSelect;
type Plan = { width: number; height: number; items: unknown[]; approvedAt: Date | null; approvedBy: string | null; updatedAt: Date };

/* ---------- مخطط المكان ---------- */
export class PlanService {
  constructor(private db: Db, private notify: Notify) {}
  async get(eventId: number): Promise<Plan | null> {
    const [p] = await this.db.select().from(floorPlans).where(eq(floorPlans.eventId, eventId));
    return p ? { width: p.width, height: p.height, items: JSON.parse(p.items) as unknown[], approvedAt: p.approvedAt, approvedBy: p.approvedBy, updatedAt: p.updatedAt } : null;
  }
  /** الكراسي والترابيزات المحجوزة من المخزن للإيفنت، عشان تتقارن باللي في المخطط */
  async reserved(eventId: number) {
    const rows = await this.db.select({ name: stock.name, qty: sql<number>`sum(${reservations.qty})` }).from(reservations).innerJoin(stock, eq(stock.id, reservations.itemId)).where(eq(reservations.eventId, eventId)).groupBy(stock.id);
    const sum = (re: RegExp) => rows.filter((r) => re.test(r.name)).reduce((a, r) => a + Number(r.qty), 0);
    return { chairs: sum(/كرسي|كراسي|chair/i), tables: sum(/ترابيز|طاول|طربيز|table/i) };
  }
  async save(eventId: number, body: unknown) {
    const v = PlanIn.parse(body), items = JSON.stringify(v.items), [old] = await this.db.select().from(floorPlans).where(eq(floorPlans.eventId, eventId));
    // أي تغيير في المخطط بعد موافقة العميل بيرجّعه يوافق تاني
    const changed = !old || old.items !== items || old.width !== Math.round(v.width) || old.height !== Math.round(v.height);
    await this.db.insert(floorPlans).values({ eventId, width: Math.round(v.width), height: Math.round(v.height), items, updatedAt: new Date() })
      .onConflictDoUpdate({ target: floorPlans.eventId, set: { width: Math.round(v.width), height: Math.round(v.height), items, updatedAt: new Date(), ...(changed ? { approvedAt: null, approvedBy: null } : {}) } });
    this.notify.changed(eventId, 'plan');
  }
}

/* ---------- لينك العميل ---------- */
export class PortalService {
  constructor(private db: Db, private notify: Notify, private designs: DesignService, private sales: ClientService, private plans: PlanService) {}
  async links(eventId: number, renew = false) {
    const [e] = await this.db.select({ c: events.clientToken, s: events.shareToken }).from(events).where(eq(events.id, eventId)); if (!e) throw notFound('الإيفنت');
    if (e.c && e.s && !renew) return { client: e.c, share: e.s };
    const v = { clientToken: token(), shareToken: renew && e.s ? e.s : (e.s ?? token()) };
    await this.db.update(events).set(v).where(eq(events.id, eventId)); this.notify.changed(eventId);
    return { client: v.clientToken, share: v.shareToken };
  }
  private async ev(t: string): Promise<Ev> {
    if (!/^[\w-]{20,40}$/.test(t)) throw notFound('اللينك');
    const [e] = await this.db.select().from(events).where(eq(events.clientToken, t)); if (!e) throw notFound('اللينك');
    return e;
  }
  private photos(eventId: number) { return this.db.select({ id: files.id, mime: files.mime, name: files.name, at: files.createdAt }).from(files).where(and(eq(files.eventId, eventId), eq(files.kind, 'client'), eq(files.ready, true))).orderBy(asc(files.id)); }
  private ended = (e: Ev) => e.endsAt.getTime() < Date.now() || e.stage === 'closing' || e.stage === 'closed';

  /** كل اللي العميل يشوفه في صفحة واحدة */
  async view(t: string) {
    const e = await this.ev(t), [paper, photos, plan, [fb], reserved] = await Promise.all([this.sales.paper(e.id), this.photos(e.id), this.plans.get(e.id), this.db.select().from(feedback).where(eq(feedback.eventId, e.id)), this.plans.reserved(e.id)]);
    return {
      event: { title: e.title, clientName: e.clientName, venue: e.venue, startsAt: e.startsAt, endsAt: e.endsAt, stage: e.stage, step: STAGES.indexOf(e.stage), proposalNote: e.proposalNote, acceptedAt: e.acceptedAt, acceptedBy: e.acceptedBy, ended: this.ended(e) },
      proposal: { items: paper.items.map(({ eventId: _e, sort: _s, ...i }) => i), total: paper.total, itemsTotal: paper.itemsTotal, extras: paper.extras.map((x) => ({ id: x.id, title: x.title, amount: x.amount, approvedAt: x.approvedAt })), portfolio: paper.portfolio, testimonials: paper.testimonials },
      designs: paper.designs.map(({ fileId, ...d }) => ({ ...d, file: fileId })), photos, plan: plan && { ...plan, seats: seatsOf(plan.items), reserved },
      money: { total: paper.total, received: paper.received, left: paper.left, payments: paper.payments.map((p) => ({ amount: p.amount, method: p.method, paidAt: p.paidAt })) },
      feedback: fb ? { rating: fb.rating, comment: fb.comment, name: fb.name, allowPublish: fb.allowPublish } : null, share: e.shareToken,
    };
  }
  async accept(t: string, body: unknown) {
    const e = await this.ev(t), v = AcceptIn.parse(body);
    if (e.acceptedAt) throw rule('العرض اتوافق عليه قبل كده');
    const items = await this.db.select().from(clientItems).where(eq(clientItems.eventId, e.id));
    if (!items.length) throw rule('العرض لسه بيتجهز، كلّم MOSTIIC');
    const chosen = new Set(v.chosen), total = Math.round(items.filter((i) => !i.optional || chosen.has(i.id)).reduce((a, i) => a + i.qty * i.unitPrice, 0) * 100) / 100;
    this.db.transaction((tx) => {
      for (const i of items.filter((x) => x.optional)) tx.update(clientItems).set({ chosen: chosen.has(i.id) }).where(eq(clientItems.id, i.id)).run();
      tx.update(events).set({ acceptedAt: new Date(), acceptedBy: v.name, contractValue: total, ...(e.stage === 'request' ? { stage: 'design' as const } : {}) }).where(eq(events.id, e.id)).run();
    }, { behavior: 'immediate' });
    await this.notify.log(e.id, null, `${v.name} وافق على عرض السعر أونلاين بإجمالي ${total.toLocaleString('en-US')} ج.م`);
    await this.tellTeam(e, `العميل وافق على عرض السعر: ${e.title}`, [`${v.name} وافق أونلاين.`, `الإجمالي ${total.toLocaleString('en-US')} ج.م`]);
    this.notify.changed(e.id, 'events', 'finance');
  }
  async decide(t: string, versionId: number, body: unknown) {
    const e = await this.ev(t), v = ClientDecisionIn.parse(body), d = (await latestDesigns(this.db, e.id)).find((x) => x.versionId === versionId);
    if (!d) throw notFound('التصميم');
    await this.designs.decide(null, versionId, { approved: v.approved, clientName: v.name, note: v.note });
    await this.tellTeam(e, `${v.approved ? 'العميل وافق على' : 'العميل طلب تعديل في'} تصميم: ${d.title}`, [v.note ?? '']);
  }
  async approvePlan(t: string, body: unknown) {
    const e = await this.ev(t), { name } = SignIn.parse(body), p = await this.plans.get(e.id);
    if (!p) throw notFound('المخطط'); if (p.approvedAt) throw rule('المخطط ده اتوافق عليه قبل كده');
    await this.db.update(floorPlans).set({ approvedAt: new Date(), approvedBy: name }).where(eq(floorPlans.eventId, e.id));
    await this.notify.log(e.id, null, `${name} وافق على مخطط المكان`); await this.tellTeam(e, `العميل وافق على مخطط المكان: ${e.title}`, []);
    this.notify.changed(e.id, 'plan');
  }
  async review(t: string, body: unknown) {
    const e = await this.ev(t), v = FeedbackIn.parse(body);
    if (!this.ended(e)) throw rule('التقييم بيتفتح بعد الإيفنت');
    await this.db.insert(feedback).values({ ...v, eventId: e.id }).onConflictDoUpdate({ target: feedback.eventId, set: { ...v, createdAt: new Date() } });
    await this.tellTeam(e, `تقييم العميل: ${'★'.repeat(v.rating)} ${e.title}`, [v.comment ?? '']);
    this.notify.changed(e.id);
  }
  private async tellTeam(e: Ev, subject: string, lines: string[]) {
    const us = await this.db.select({ email: users.email }).from(users).where(and(eq(users.active, true), sql`(${users.role} = 'admin' or ${users.id} = ${e.managerId ?? 0})`));
    for (const u of us) await this.notify.mail(u.email, subject, { lines, button: 'افتح الإيفنت', path: `/events/${e.id}` });
  }

  /** صفحة الذكرى اللي بتتشير: الصور وكلمة الشكر بس، من غير فلوس */
  async memory(s: string) {
    if (!/^[\w-]{20,40}$/.test(s)) throw notFound('الصفحة');
    const [e] = await this.db.select().from(events).where(eq(events.shareToken, s)); if (!e) throw notFound('الصفحة');
    const [photos, [fb]] = await Promise.all([this.photos(e.id), this.db.select().from(feedback).where(eq(feedback.eventId, e.id))]);
    return { title: e.title, clientName: e.clientName, venue: e.venue, startsAt: e.startsAt, photos, words: fb?.allowPublish && fb.comment ? { name: fb.name, rating: fb.rating, comment: fb.comment } : null };
  }

  /** الملفات اللي العميل مسموحله يشوفها بس: صوره، وتصميمات إيفنته، وصور شغلنا اللي أصحابها سمحوا بيها */
  async file(by: 'client' | 'share', t: string, fileId: number) {
    const [e] = await this.db.select({ id: events.id }).from(events).where(by === 'client' ? eq(events.clientToken, t) : eq(events.shareToken, t)); if (!e || !/^[\w-]{20,40}$/.test(t)) throw notFound('الملف');
    const [f] = await this.db.select().from(files).where(and(eq(files.id, fileId), eq(files.ready, true))); if (!f) throw notFound('الملف');
    const own = f.eventId === e.id && f.kind === 'client';
    const design = by === 'client' && f.eventId === e.id && (await latestDesigns(this.db, e.id)).some((d) => d.fileId === f.id);
    const show = by === 'client' && f.kind === 'client' && !!f.eventId && (await this.db.select({ id: feedback.id }).from(feedback).where(and(eq(feedback.eventId, f.eventId), eq(feedback.allowPublish, true)))).length > 0;
    if (!own && !design && !show) throw notFound('الملف');
    return f;
  }
}
export const seatsOf = (items: unknown[]) => (items as { type: string; seats?: number }[]).reduce((a, i) => ({ seats: a.seats + (i.seats ?? 0), tables: a.tables + (i.type === 'round' || i.type === 'rect' ? 1 : 0) }), { seats: 0, tables: 0 });

export function clientRoutes(app: FastifyInstance, p: PortalService, plans: PlanService, storage: Storage) {
  const open = { config: { open: true, rateLimit: { max: 120, timeWindow: '1 minute' } } }, sell = { preHandler: allow('sell') }, ok = { ok: true };
  const tk = (req: { params: unknown }) => (req.params as { t: string }).t;
  const send = async (reply: FastifyReply, f: typeof files.$inferSelect) => {
    const url = await storage.readUrl(f); reply.header('cache-control', 'private, max-age=3000');
    if (url) return reply.redirect(url, 302);
    return reply.headers({ 'content-type': f.mime, 'content-length': f.size, 'x-content-type-options': 'nosniff' }).send(storage.read!(f.key));
  };
  // الفريق
  app.get('/events/:id/client-link', sell, async (req) => p.links(pid(req)));
  app.post('/events/:id/client-link', sell, async (req) => p.links(pid(req), true));
  app.get('/events/:id/plan', { preHandler: allow('team') }, async (req) => { const id = pid(req), [plan, reserved] = await Promise.all([plans.get(id), plans.reserved(id)]); return { plan, reserved }; });
  app.put('/events/:id/plan', { preHandler: allow('manage') }, async (req) => { await plans.save(pid(req), req.body); return ok; });
  // العميل من غير دخول
  app.get('/c/:t', open, async (req) => p.view(tk(req)));
  app.post('/c/:t/accept', open, async (req) => { await p.accept(tk(req), req.body); return ok; });
  app.post('/c/:t/versions/:id/decision', open, async (req) => { await p.decide(tk(req), pid(req), req.body); return ok; });
  app.post('/c/:t/plan/approve', open, async (req) => { await p.approvePlan(tk(req), req.body); return ok; });
  app.post('/c/:t/feedback', open, async (req) => { await p.review(tk(req), req.body); return ok; });
  app.get('/c/:t/files/:id', open, async (req, reply) => send(reply, await p.file('client', tk(req), pid(req))));
  app.get('/m/:t', open, async (req) => p.memory(tk(req)));
  app.get('/m/:t/files/:id', open, async (req, reply) => send(reply, await p.file('share', tk(req), pid(req))));
}
