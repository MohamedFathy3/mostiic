import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { and, asc, desc, eq, gte, inArray, isNotNull, lt, lte, sql } from 'drizzle-orm';
import { ClientItemIn, can, month as Month, type Me } from '@mostiic/shared';
import type { Db } from '../db/client.ts';
import { auditLog, clientItems, designs, employees, events, expenses, extras, feedback, files, jobs, leaves, parties, payments, payrollLines, payrollRuns, poInvoices, poPayments, purchaseOrders, tasks, users, versions } from '../db/schema.ts';
import { Crud } from '../core/crud.ts';
import { forbidden, rule } from '../core/errors.ts';
import { allow, pid } from '../core/http.ts';
import type { Notify } from './notify.ts';
import type { FinanceService } from './finance.ts';

const r2 = (n: number) => Math.round(n * 100) / 100;
/** أول الشهر وأول الشهر اللي بعده بتوقيت القاهرة */
export const monthRange = (m: string) => { const [y, mo] = Month.parse(m).split('-').map(Number) as [number, number]; const at = (yy: number, mm: number) => new Date(`${yy}-${String(mm).padStart(2, '0')}-01T00:00:00+02:00`); return { from: at(y, mo), to: mo === 12 ? at(y + 1, 1) : at(y, mo + 1) }; };

/* ---------- عرض السعر والفاتورة للعميل ---------- */
export class ClientService {
  readonly items;
  constructor(private db: Db, private notify: Notify) { this.items = new Crud(db, clientItems); }
  list(eventId: number) { return this.items.list(eq(clientItems.eventId, eventId), asc(clientItems.sort), asc(clientItems.id)); }
  async add(eventId: number, body: unknown) {
    const v = ClientItemIn.parse(body), [m] = await this.db.select({ n: sql<number>`coalesce(max(${clientItems.sort}), 0)` }).from(clientItems).where(eq(clientItems.eventId, eventId));
    const id = await this.items.add({ ...v, eventId, sort: Number(m?.n ?? 0) + 1 }); this.notify.changed(eventId, 'finance'); return id;
  }
  async update(id: number, body: unknown) { const i = await this.items.get(id); await this.items.set(id, ClientItemIn.partial().parse(body)); this.notify.changed(i.eventId, 'finance'); }
  async remove(id: number) { const i = await this.items.get(id); await this.items.del(id); this.notify.changed(i.eventId, 'finance'); }
  /** كل اللي الورقة محتاجاه: البنود، الإضافات اللي العميل وافق عليها، والدفعات، والتصميمات وشغلنا القديم للعرض */
  async paper(eventId: number) {
    const [e] = await this.db.select().from(events).where(eq(events.id, eventId)); if (!e) throw rule('الإيفنت مش موجود');
    const [items, ex, pay, ds, show] = await Promise.all([
      this.list(eventId), this.db.select().from(extras).where(eq(extras.eventId, eventId)).orderBy(asc(extras.approvedAt)),
      this.db.select({ id: payments.id, amount: payments.amount, method: payments.method, paidAt: payments.paidAt }).from(payments).where(and(eq(payments.eventId, eventId), eq(payments.direction, 'in'))).orderBy(asc(payments.paidAt)),
      latestDesigns(this.db, eventId), showcase(this.db, eventId),
    ]);
    const counted = items.filter(counts), itemsTotal = r2(counted.reduce((a, i) => a + i.qty * i.unitPrice, 0)), extrasTotal = r2(ex.reduce((a, x) => a + x.amount, 0)), base = items.length ? itemsTotal : e.contractValue, total = r2(base + extrasTotal), received = r2(pay.reduce((a, p) => a + p.amount, 0));
    return { event: { id: e.id, title: e.title, clientName: e.clientName, clientPhone: e.clientPhone, venue: e.venue, startsAt: e.startsAt, endsAt: e.endsAt, contractValue: e.contractValue, createdAt: e.createdAt, proposalNote: e.proposalNote, acceptedAt: e.acceptedAt, acceptedBy: e.acceptedBy, stage: e.stage }, items, extras: ex, payments: pay, itemsTotal, extrasTotal, total, received, left: r2(total - received), matches: !items.length || itemsTotal === e.contractValue, designs: ds, ...show };
  }
  async sync(eventId: number) {
    const [r] = await this.db.select({ t: sql<number>`coalesce(sum(${clientItems.qty} * ${clientItems.unitPrice}), 0) / 100.0` }).from(clientItems).where(and(eq(clientItems.eventId, eventId), sql`(${clientItems.optional} = 0 or ${clientItems.chosen} = 1)`));
    await this.db.update(events).set({ contractValue: r2(+(r?.t ?? 0)) }).where(eq(events.id, eventId)); this.notify.changed(eventId, 'finance', 'events');
  }
}
/** البند بيتحسب لو أساسي، أو اختياري والعميل اختاره */
export const counts = (i: { optional: boolean; chosen: boolean }) => !i.optional || i.chosen;
/** آخر نسخة من كل تصميم في الإيفنت */
export async function latestDesigns(db: Db, eventId: number) {
  const rows = await db.select({ d: designs, v: versions, mime: files.mime }).from(designs).innerJoin(versions, eq(versions.designId, designs.id)).innerJoin(files, eq(files.id, versions.fileId)).where(eq(designs.eventId, eventId)).orderBy(asc(designs.id), desc(versions.no));
  const seen = new Set<number>();
  return rows.filter((r) => !seen.has(r.d.id) && seen.add(r.d.id)).map((r) => ({ id: r.d.id, title: r.d.title, versionId: r.v.id, no: r.v.no, status: r.v.status, notes: r.v.notes, fileId: r.v.fileId, mime: r.mime, clientName: r.v.clientName, decisionNote: r.v.decisionNote, decidedAt: r.v.decidedAt }));
}
/** من شغلنا: صور إيفنتات قديمة العميل بتاعها سمح ننشرها، وكلامهم عننا */
export async function showcase(db: Db, except: number) {
  const ok = await db.select({ eventId: feedback.eventId, name: feedback.name, rating: feedback.rating, comment: feedback.comment, title: events.title }).from(feedback).innerJoin(events, eq(events.id, feedback.eventId)).where(and(eq(feedback.allowPublish, true), sql`${feedback.eventId} <> ${except}`)).orderBy(desc(feedback.rating), desc(feedback.id)).limit(12);
  const ids = ok.map((x) => x.eventId);
  const pics = ids.length ? await db.select({ id: files.id, eventId: files.eventId, mime: files.mime }).from(files).where(and(inArray(files.eventId, ids), eq(files.kind, 'client'), eq(files.ready, true), sql`${files.mime} like 'image/%'`)).orderBy(desc(files.id)).limit(60) : [];
  const per = new Map<number, number>(), portfolio = pics.filter((p) => { const n = per.get(p.eventId!) ?? 0; per.set(p.eventId!, n + 1); return n < 2; }).slice(0, 6);
  return { portfolio: portfolio.map((p) => ({ fileId: p.id, title: ok.find((x) => x.eventId === p.eventId)?.title ?? '' })), testimonials: ok.filter((x) => x.rating >= 4 && x.comment).slice(0, 3).map((x) => ({ name: x.name, rating: x.rating, comment: x.comment, event: x.title })) };
}

/* ---------- تقرير الشهر للإدارة ---------- */
export class ReportService {
  constructor(private db: Db, private finance: FinanceService) {}
  async month(m: string) {
    const { from, to } = monthRange(m), inRange = (c: Parameters<typeof gte>[0]) => and(gte(c, from), lt(c, to));
    const evIds = (await this.db.select({ id: events.id }).from(events).where(inRange(events.startsAt))).map((e) => e.id);
    const sum = (x: { v: number }[]) => r2(+(x[0]?.v ?? 0));
    const cents = <T extends Parameters<typeof sql>[1]>(c: T) => sql<number>`coalesce(sum(${c}), 0) / 100.0`;
    const [evs, cin, cout, exp, po, pay, payMonth, byCat, partyOut, partyPo, js] = await Promise.all([
      evIds.length ? this.finance.summaries(evIds) : Promise.resolve([]),
      this.db.select({ v: cents(payments.amount) }).from(payments).where(and(eq(payments.direction, 'in'), inRange(payments.paidAt))),
      this.db.select({ v: cents(payments.amount) }).from(payments).where(and(eq(payments.direction, 'out'), inRange(payments.paidAt))),
      this.db.select({ v: cents(expenses.amount) }).from(expenses).where(inRange(expenses.spentAt)),
      this.db.select({ v: cents(poPayments.amount) }).from(poPayments).where(inRange(poPayments.paidAt)),
      this.db.select({ v: cents(payrollLines.net) }).from(payrollLines).where(and(eq(payrollLines.paid, true), isNotNull(payrollLines.paidAt), inRange(payrollLines.paidAt))),
      this.db.select({ v: cents(payrollLines.net) }).from(payrollLines).innerJoin(payrollRuns, eq(payrollRuns.id, payrollLines.runId)).where(eq(payrollRuns.month, m)),
      this.db.select({ cat: expenses.category, v: cents(expenses.amount) }).from(expenses).where(inRange(expenses.spentAt)).groupBy(expenses.category),
      this.db.select({ id: parties.id, name: parties.name, v: cents(payments.amount) }).from(payments).innerJoin(parties, eq(parties.id, payments.partyId)).where(and(eq(payments.direction, 'out'), inRange(payments.paidAt))).groupBy(parties.id),
      this.db.select({ id: parties.id, name: parties.name, v: cents(poPayments.amount) }).from(poPayments).innerJoin(poInvoices, eq(poInvoices.id, poPayments.invoiceId)).innerJoin(purchaseOrders, eq(purchaseOrders.id, poInvoices.poId)).innerJoin(parties, eq(parties.id, purchaseOrders.partyId)).where(inRange(poPayments.paidAt)).groupBy(parties.id),
      // مواعيد الورش في آخر 3 شهور لحد آخر الشهر ده
      this.db.select({ partyId: jobs.partyId, name: parties.name, dueAt: jobs.dueAt, doneAt: sql<number | null>`coalesce(${jobs.submittedAt}, ${jobs.approvedAt}, ${jobs.deliveredAt})` }).from(jobs).innerJoin(parties, eq(parties.id, jobs.partyId)).where(and(gte(jobs.dueAt, new Date(+from - 62 * 864e5)), lt(jobs.dueAt, to))),
    ]);
    const tops = new Map<number, { id: number; name: string; paid: number }>();
    for (const r of [...partyOut, ...partyPo]) { const t = tops.get(r.id) ?? { id: r.id, name: r.name, paid: 0 }; t.paid = r2(t.paid + +r.v); tops.set(r.id, t); }
    const now = Date.now(), late = new Map<number, { id: number; name: string; jobs: number; late: number; days: number }>();
    for (const j of js) {
      const due = +j.dueAt, done = j.doneAt ? Number(j.doneAt) : null, l = late.get(j.partyId) ?? { id: j.partyId, name: j.name, jobs: 0, late: 0, days: 0 };
      l.jobs++; const end = done ?? (due < now ? now : null);
      if (end && end > due + 36e5) { l.late++; l.days += Math.ceil((end - due) / 864e5); }
      late.set(j.partyId, l);
    }
    const cash = { in: sum(cin), parties: sum(cout), expenses: sum(exp), purchases: sum(po), payroll: sum(pay) };
    const outTotal = r2(cash.parties + cash.expenses + cash.purchases + cash.payroll);
    return {
      month: m, events: evs, revenue: r2(evs.reduce((a, e) => a + e.revenue, 0)), cost: r2(evs.reduce((a, e) => a + e.cost, 0)), profit: r2(evs.reduce((a, e) => a + e.profit, 0)),
      payroll: sum(payMonth), cash: { ...cash, out: outTotal, net: r2(cash.in - outTotal) },
      expenses: byCat.map((c) => ({ category: c.cat, amount: r2(+c.v) })).sort((a, b) => b.amount - a.amount),
      topParties: [...tops.values()].sort((a, b) => b.paid - a.paid).slice(0, 5),
      lateParties: [...late.values()].filter((x) => x.late).sort((a, b) => b.late / b.jobs - a.late / a.jobs || b.days - a.days).slice(0, 5),
    };
  }
}

/* ---------- التقويم ---------- */
export async function calendar(db: Db, me: Me, m: string) {
  const { from, to } = monthRange(m), day = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(d);
  const fromDay = day(from), toDay = day(new Date(+to - 1));
  const [evs, ls, pos, ts] = await Promise.all([
    db.select({ id: events.id, title: events.title, stage: events.stage, startsAt: events.startsAt, endsAt: events.endsAt, venue: events.venue }).from(events).where(and(lt(events.startsAt, to), gte(events.endsAt, from), eq(events.archived, false))).orderBy(asc(events.startsAt)),
    can(me.role, 'hr') || can(me.role, 'manage') ? db.select({ id: leaves.id, name: employees.name, type: leaves.type, fromDay: leaves.fromDay, toDay: leaves.toDay }).from(leaves).innerJoin(employees, eq(employees.id, leaves.employeeId)).where(and(eq(leaves.status, 'approved'), lte(leaves.fromDay, toDay), gte(leaves.toDay, fromDay))) : Promise.resolve([]),
    can(me.role, 'buy') || can(me.role, 'receive') || can(me.role, 'approve') ? db.select({ id: purchaseOrders.id, requestId: purchaseOrders.requestId, party: parties.name, at: purchaseOrders.expectedAt }).from(purchaseOrders).innerJoin(parties, eq(parties.id, purchaseOrders.partyId)).where(and(inArray(purchaseOrders.status, ['open', 'partial']), gte(purchaseOrders.expectedAt, from), lt(purchaseOrders.expectedAt, to))) : Promise.resolve([]),
    db.select({ id: tasks.id, title: tasks.title, eventId: tasks.eventId, dueAt: tasks.dueAt }).from(tasks).where(and(eq(tasks.assigneeId, me.id), sql`${tasks.status} <> 'done'`, gte(tasks.dueAt, from), lt(tasks.dueAt, to))),
  ]);
  return { month: m, events: evs, leaves: ls, orders: pos.map((p) => ({ ...p, no: `PO-${String(p.id).padStart(4, '0')}` })), tasks: ts };
}

/* ---------- سجل مين عمل إيه ---------- */
const ACTIONS: Record<string, string> = {
  'POST /events': 'عمل إيفنت', 'PATCH /events/:id': 'عدّل بيانات إيفنت', 'POST /events/:id/duplicate': 'نسخ إيفنت', 'DELETE /events/:id': 'مسح إيفنت',
  'POST /events/:id/tasks': 'ضاف مهمة', 'PATCH /tasks/:id': 'عدّل مهمة', 'POST /tasks/:id/status': 'غيّر حالة مهمة', 'DELETE /tasks/:id': 'مسح مهمة', 'POST /tasks/:id/comments': 'علّق على مهمة',
  'POST /events/:id/timeline': 'ضاف لجدول اليوم', 'DELETE /timeline/:id': 'شال من جدول اليوم',
  'POST /events/:id/designs': 'ضاف تصميم', 'POST /designs/:id/versions': 'رفع نسخة تصميم', 'POST /versions/:id/decision': 'قرار على تصميم',
  'POST /events/:id/jobs': 'بعت شغلانة لورشة', 'PATCH /jobs/:id': 'عدّل شغلانة', 'POST /jobs/:id/review': 'راجع شغل ورشة', 'POST /jobs/:id/deliver': 'استلم شغل ورشة', 'POST /jobs/:id/messages': 'كتب للورشة',
  'POST /portal/jobs/:id/submit': 'الورشة رفعت شغل', 'POST /portal/jobs/:id/seen': 'الورشة شافت الشغلانة',
  'POST /events/:id/supplies': 'طلب من مورد', 'PATCH /supplies/:id': 'عدّل طلب مورد', 'DELETE /supplies/:id': 'مسح طلب مورد',
  'POST /parties': 'ضاف ورشة/مورد', 'PATCH /parties/:id': 'عدّل ورشة/مورد', 'POST /parties/:id/ratings': 'قيّم ورشة/مورد',
  'POST /stock': 'ضاف صنف للمخزن', 'PATCH /stock/:id': 'عدّل صنف', 'POST /stock/:id/reserve': 'حجز من المخزن', 'DELETE /reservations/:id': 'لغى حجز', 'POST /stock/:id/out': 'خرّج من المخزن', 'POST /stock/:id/return': 'رجّع للمخزن', 'POST /stock/:id/loss': 'سجّل فقد', 'POST /stock/:id/repair': 'بعت للصيانة', 'POST /stock/:id/scrap': 'كهّن صنف',
  'POST /events/:id/payments': 'سجّل دفعة', 'DELETE /payments/:id': 'مسح دفعة', 'POST /events/:id/expenses': 'سجّل مصروف', 'DELETE /expenses/:id': 'مسح مصروف', 'POST /events/:id/extras': 'ضاف طلب زيادة للعميل', 'DELETE /extras/:id': 'مسح طلب زيادة', 'POST /advances': 'حركة عهدة',
  'POST /events/:id/client-items': 'ضاف بند لعرض السعر', 'PATCH /client-items/:id': 'عدّل بند في عرض السعر', 'DELETE /client-items/:id': 'مسح بند من عرض السعر', 'POST /events/:id/client-items/sync': 'خلّى قيمة الاتفاق = البنود',
  'POST /purchases': 'طلب شراء', 'POST /purchases/:id/decision': 'قرار على طلب شراء', 'POST /purchases/:id/quotes': 'ضاف عرض سعر مورد', 'DELETE /quotes/:id': 'مسح عرض سعر مورد', 'POST /purchases/:id/order': 'عمل أمر شراء',
  'POST /orders/:id/receive': 'استلم مشتريات', 'POST /orders/:id/cancel': 'لغى أمر شراء', 'POST /orders/:id/invoices': 'سجّل فاتورة مورد', 'POST /invoices/:id/payments': 'دفع فاتورة مورد',
  'POST /hr/clock': 'سجّل حضور/انصراف', 'POST /hr/leaves': 'طلب أجازة', 'DELETE /hr/leaves/:id': 'لغى أجازة', 'POST /hr/employees': 'ضاف موظف', 'PATCH /hr/employees/:id': 'عدّل بيانات موظف', 'POST /hr/employees/:id/attendance': 'صحّح حضور', 'POST /hr/employees/:id/leaves': 'سجّل أجازة لموظف',
  'POST /hr/leaves/:id/approve': 'وافق على أجازة', 'POST /hr/leaves/:id/reject': 'رفض أجازة', 'POST /hr/payroll': 'حسب المرتبات', 'POST /hr/payroll/:month/close': 'قفل شهر المرتبات', 'POST /hr/payroll-lines/:id/paid': 'سجّل صرف مرتب', 'POST /hr/salary-items': 'ضاف مكافأة/خصم/سلفة', 'DELETE /hr/salary-items/:id': 'مسح مكافأة/خصم/سلفة',
  'POST /users': 'عمل يوزر', 'PATCH /users/:id': 'عدّل يوزر', 'POST /files/:id/finish': 'رفع ملف', 'DELETE /files/:id': 'مسح ملف',
};
const SKIP = new Set(['POST /files', 'POST /auth/logout', 'POST /auth/login']);
const SECRET = /pass|pin|token|secret|hash/i;
const clean = (b: unknown) => {
  if (!b || typeof b !== 'object') return null;
  const out = Object.fromEntries(Object.entries(b as Record<string, unknown>).filter(([k]) => !SECRET.test(k)).map(([k, v]) => [k, typeof v === 'string' && v.length > 80 ? v.slice(0, 80) + '…' : v]));
  const s = JSON.stringify(out); return s === '{}' ? null : s.slice(0, 600);
};
export function auditHook(db: Db) {
  return async (req: FastifyRequest, reply: FastifyReply) => {
    if (req.method === 'GET' || !req.me || reply.statusCode >= 400) return;
    const route = (req.routeOptions.url ?? '').replace(/^\/api/, ''), key = `${req.method} ${route}`;
    if (SKIP.has(key)) return;
    const params = req.params as Record<string, string>, id = Number(params?.id) || null, seg = route.split('/')[1] ?? null;
    try { db.insert(auditLog).values({ userId: req.me.id, action: ACTIONS[key] ?? key, entity: seg, entityId: id, eventId: seg === 'events' ? id : null, detail: clean(req.body), ip: req.ip }).run(); } catch { /* السجل مايوقفش الشغل */ }
  };
}

export function officeRoutes(app: FastifyInstance, db: Db, c: ClientService, r: ReportService) {
  const sell = { preHandler: allow('sell') }, ok = { ok: true };
  app.get('/events/:id/client-items', sell, async (req) => c.list(pid(req)));
  app.get('/events/:id/paper', sell, async (req) => c.paper(pid(req)));
  app.post('/events/:id/client-items', sell, async (req) => ({ id: await c.add(pid(req), req.body) }));
  app.post('/events/:id/client-items/sync', { preHandler: allow('money') }, async (req) => { await c.sync(pid(req)); return ok; });
  app.patch('/client-items/:id', sell, async (req) => { await c.update(pid(req), req.body); return ok; });
  app.delete('/client-items/:id', sell, async (req) => { await c.remove(pid(req)); return ok; });

  app.get('/reports/:month', { preHandler: allow('money') }, async (req) => r.month((req.params as { month: string }).month));
  app.get('/calendar/:month', { preHandler: allow('team') }, async (req) => calendar(db, req.me, (req.params as { month: string }).month));

  app.get('/audit', { preHandler: allow('audit') }, async (req) => {
    const q = req.query as { userId?: string; before?: string; q?: string };
    if (!can(req.me.role, 'audit')) throw forbidden();
    const w = and(q.userId ? eq(auditLog.userId, +q.userId) : undefined, q.before ? lt(auditLog.id, +q.before) : undefined, q.q ? sql`(${auditLog.action} like ${'%' + q.q + '%'} or ${auditLog.detail} like ${'%' + q.q + '%'})` : undefined);
    const rows = await db.select({ a: auditLog, user: users.name, event: events.title }).from(auditLog).leftJoin(users, eq(users.id, auditLog.userId)).leftJoin(events, eq(events.id, auditLog.eventId)).where(w).orderBy(desc(auditLog.id)).limit(100);
    return rows.map((x) => ({ ...x.a, user: x.user, event: x.event }));
  });
}
