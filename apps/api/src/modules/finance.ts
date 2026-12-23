import type { FastifyInstance } from 'fastify';
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import { AdvanceIn, ExpenseIn, ExtraIn, PartyIn, PaymentIn, RatingIn, SUPPLY_STATUS, SupplyIn, can, type Finance, type Me } from '@mostiic/shared';
import type { Db } from '../db/client.ts';
import { advances, events, expenses, extras, jobs, parties, payments, payrollLines, payrollRuns, ratings, supplies, users } from '../db/schema.ts';
import { Crud } from '../core/crud.ts';
import { AppError, forbidden, rule } from '../core/errors.ts';
import { allow, pid } from '../core/http.ts';
import type { Notify } from './notify.ts';

const r2 = (n: number) => Math.round(n * 100) / 100;

/** المعادلات في مكان واحد ومن غير قاعدة بيانات، عشان تتجرّب لوحدها */
export function summarize(x: Pick<Finance, 'contract' | 'extras' | 'budget' | 'jobs' | 'supplies' | 'expenses' | 'received' | 'paidOut'> & Partial<Pick<Finance, 'purchases' | 'purchasesPaid'>>): Finance {
  const purchases = x.purchases ?? 0, purchasesPaid = x.purchasesPaid ?? 0, revenue = r2(x.contract + x.extras), cost = r2(x.jobs + x.supplies + x.expenses + purchases);
  return { ...x, purchases, purchasesPaid, revenue, cost, profit: r2(revenue - cost), clientLeft: r2(revenue - x.received), partiesLeft: r2(x.jobs + x.supplies + purchases - x.paidOut - purchasesPaid), cash: r2(x.received - x.paidOut - x.expenses - purchasesPaid), budgetUsed: x.budget ? Math.round((cost / x.budget) * 100) : 0 };
}

export class PartyService {
  readonly repo; readonly supplies;
  constructor(private db: Db, private notify: Notify) { this.repo = new Crud(db, parties); this.supplies = new Crud(db, supplies); }
  async list() {
    const rt = this.db.select({ partyId: ratings.partyId, p: sql<number>`avg(${ratings.punctuality})`.as('p'), q: sql<number>`avg(${ratings.quality})`.as('q'), n: sql<number>`count(*)`.as('n') }).from(ratings).groupBy(ratings.partyId).as('rt');
    const rows = await this.db.select({ party: parties, p: rt.p, q: rt.q, n: rt.n }).from(parties).leftJoin(rt, eq(rt.partyId, parties.id)).orderBy(asc(parties.name));
    return rows.map((x) => ({ ...x.party, punctuality: x.p && Math.round(+x.p * 10) / 10, quality: x.q && Math.round(+x.q * 10) / 10, rated: Number(x.n ?? 0) }));
  }
  async rate(partyId: number, body: unknown) { const v = RatingIn.parse(body); await this.db.insert(ratings).values({ ...v, partyId }).onConflictDoUpdate({ target: [ratings.partyId, ratings.eventId], set: { punctuality: v.punctuality, quality: v.quality, note: v.note ?? null } }); this.notify.changed(null, 'parties'); }
  async supplyList(me: Me, eventId: number) {
    const r = await this.db.select({ s: supplies, party: parties.name, phone: parties.phone }).from(supplies).innerJoin(parties, eq(parties.id, supplies.partyId)).where(eq(supplies.eventId, eventId)).orderBy(sql`${supplies.status} = 'arrived', ${supplies.dueAt} is null, ${supplies.dueAt}`);
    return r.map(({ s: { price, ...s }, party, phone }) => ({ ...s, party, phone, ...(can(me.role, 'money') ? { price } : {}) }));
  }
  async addSupply(me: Me, eventId: number, body: unknown) { const v = SupplyIn.parse(body); if (!can(me.role, 'money')) delete v.price; const id = await this.supplies.add({ ...v, eventId }); this.notify.changed(eventId, 'finance'); return id; }
  async setSupply(me: Me, id: number, body: unknown) {
    const all = SupplyIn.partial().parse(body), s = await this.supplies.get(id), manage = can(me.role, 'manage'), money = can(me.role, 'money');
    // الفريق كله يقدر يقول وصل، والتفاصيل للمدير، والسعر للإدارة والمحاسب
    const v = { ...(manage ? all : { status: all.status }), price: money ? all.price : undefined };
    await this.supplies.set(id, v);
    if (v.status && v.status !== s.status) await this.notify.log(s.eventId, me.id, `${s.title}: ${SUPPLY_STATUS[v.status]}`);
    this.notify.changed(s.eventId, 'finance');
  }
}

export class FinanceService {
  readonly extras; readonly payments; readonly expenses; readonly advances;
  constructor(private db: Db, private notify: Notify) { this.extras = new Crud(db, extras); this.payments = new Crud(db, payments); this.expenses = new Crud(db, expenses); this.advances = new Crud(db, advances); }

  /** مصاريف الشركة اللي مش على إيفنت: المرتبات */
  async payroll() {
    const [r] = await this.db.select({ paid: sql<number>`coalesce(sum(case when ${payrollLines.paid} = 1 then ${payrollLines.net} end), 0) / 100.0`, due: sql<number>`coalesce(sum(case when ${payrollLines.paid} = 0 and ${payrollRuns.status} = 'closed' then ${payrollLines.net} end), 0) / 100.0` }).from(payrollLines).innerJoin(payrollRuns, eq(payrollRuns.id, payrollLines.runId));
    return { paid: r2(+(r?.paid ?? 0)), due: r2(+(r?.due ?? 0)) };
  }
  /** استعلام واحد يجمّع أرقام كل الإيفنتات المطلوبة */
  async summaries(ids?: number[]) {
    // الاسم كامل عشان Drizzle بيشيل اسم الجدول لما الاستعلام يبقى على جدول واحد
    const owner = sql.raw('`events`.`id`');
    const sum = (col: string, table: string, cond = '') => sql<number>`(select coalesce(sum(${sql.raw('x.' + col)}), 0) / 100.0 from ${sql.raw(table)} x where x.event_id = ${owner}${sql.raw(cond)})`;
    const rows = await this.db.select({ id: events.id, title: events.title, startsAt: events.startsAt, contract: events.contractValue, budget: events.budget, extras: sum('amount', 'client_extras'), jobs: sum('price', 'jobs'), supplies: sum('price', 'supplies'), expenses: sum('amount', 'expenses'), received: sum('amount', 'payments', " and x.direction = 'in'"), paidOut: sum('amount', 'payments', " and x.direction = 'out'"), purchases: sum('total', 'purchase_orders', " and x.status <> 'cancelled'"), purchasesPaid: sql<number>`(select coalesce(sum(p.amount), 0) / 100.0 from po_payments p join po_invoices i on i.id = p.invoice_id join purchase_orders o on o.id = i.po_id where o.event_id = ${owner})` })
      .from(events).where(ids ? inArray(events.id, ids) : undefined).orderBy(desc(events.startsAt)).limit(300);
    return rows.map(({ id, title, startsAt, ...n }) => ({ id, title, startsAt, ...summarize({ contract: +n.contract, budget: +n.budget, extras: +n.extras, jobs: +n.jobs, supplies: +n.supplies, expenses: +n.expenses, received: +n.received, paidOut: +n.paidOut, purchases: +n.purchases, purchasesPaid: +n.purchasesPaid }) }));
  }
  async event(id: number) {
    const [[summary], ex, pay, exp, owed] = await Promise.all([
      this.summaries([id]), this.extras.list(eq(extras.eventId, id), asc(extras.id)),
      this.db.select({ p: payments, party: parties.name }).from(payments).leftJoin(parties, eq(parties.id, payments.partyId)).where(eq(payments.eventId, id)).orderBy(desc(payments.paidAt)),
      this.db.select({ e: expenses, custody: users.name }).from(expenses).leftJoin(users, eq(users.id, expenses.custodyUserId)).where(eq(expenses.eventId, id)).orderBy(desc(expenses.spentAt)), this.owed(id),
    ]);
    if (!summary) throw new AppError(404, 'الإيفنت مش موجود');
    return { summary, extras: ex, payments: pay.map((x) => ({ ...x.p, party: x.party })), expenses: exp.map((x) => ({ ...x.e, custody: x.custody })), parties: owed };
  }
  /** agreed = كل المتفق عليه. due = المستحق فعلًا (شغل اتقال عليه مطابق أو حاجة وصلت) */
  async owed(eventId?: number) {
    const c = eventId ? sql`where event_id = ${eventId}` : sql``, c2 = eventId ? sql`and event_id = ${eventId}` : sql``, po = eventId ? sql`and o.event_id = ${eventId}` : sql``;
    const rows = this.db.all<{ id: number; name: string; type: string; agreed: number; due: number; paid: number }>(sql`select p.id, p.name, p.type, sum(u.agreed) / 100.0 agreed, sum(u.due) / 100.0 due, sum(u.paid) / 100.0 paid from (
      select party_id, price agreed, iif(status in ('approved','delivered'), price, 0) due, 0 paid from jobs ${c}
      union all select party_id, price, iif(status = 'arrived', price, 0), 0 from supplies ${c}
      union all select party_id, 0, 0, amount from payments where direction = 'out' ${c2}
      union all select o.party_id, o.total, 0, 0 from purchase_orders o where o.status <> 'cancelled' ${po}
      union all select o.party_id, 0, i.amount, 0 from po_invoices i join purchase_orders o on o.id = i.po_id where 1 ${po}
      union all select o.party_id, 0, 0, p.amount from po_payments p join po_invoices i on i.id = p.invoice_id join purchase_orders o on o.id = i.po_id where 1 ${po}) u join parties p on p.id = u.party_id group by p.id, p.name, p.type`);
    return rows.map((r) => ({ id: r.id, name: r.name, type: r.type, agreed: +r.agreed, due: +r.due, paid: +r.paid, dueNow: r2(Math.max(0, +r.due - +r.paid)), left: r2(+r.agreed - +r.paid) })).sort((a, b) => b.dueNow - a.dueNow || b.left - a.left);
  }
  async custody(userId?: number) {
    const c = userId ? sql`where user_id = ${userId}` : sql``, c2 = userId ? sql`and custody_user_id = ${userId}` : sql``;
    const rows = this.db.all<{ id: number; name: string; given: number; spent: number }>(sql`select s.id, s.name, sum(u.given) / 100.0 given, sum(u.spent) / 100.0 spent from (
      select user_id, iif(kind = 'give', amount, -amount) given, 0 spent from advances ${c}
      union all select custody_user_id, 0, amount from expenses where custody_user_id is not null ${c2}) u join users s on s.id = u.user_id group by s.id, s.name order by s.name`);
    return rows.map((r) => ({ id: r.id, name: r.name, given: +r.given, spent: +r.spent, left: r2(+r.given - +r.spent) }));
  }
  async mine(me: Me) {
    const [[c], list] = await Promise.all([this.custody(me.id), this.db.select({ e: expenses, event: events.title }).from(expenses).innerJoin(events, eq(events.id, expenses.eventId)).where(eq(expenses.custodyUserId, me.id)).orderBy(desc(expenses.id)).limit(100)]);
    return { given: c?.given ?? 0, spent: c?.spent ?? 0, left: c?.left ?? 0, expenses: list.map((x) => ({ ...x.e, event: x.event })) };
  }
  async addExpense(me: Me, eventId: number, body: unknown) {
    const v = ExpenseIn.parse(body), money = can(me.role, 'money');
    if (!money) { v.custodyUserId = me.id; const [c] = await this.custody(me.id); if ((c?.left ?? 0) < v.amount) throw rule(`اللي باقي في عهدتك ${c?.left ?? 0} ج.م`); }
    const id = await this.expenses.add({ ...v, eventId, userId: me.id }); this.notify.changed(eventId, 'finance', 'custody'); return id;
  }
  async addPayment(me: Me, eventId: number, body: unknown) { const v = PaymentIn.parse(body); const id = await this.payments.add({ ...v, partyId: v.direction === 'in' ? null : v.partyId, eventId, userId: me.id }); this.notify.changed(eventId, 'finance'); return id; }
  async removeFrom(repo: 'extras' | 'payments' | 'expenses', id: number) { const r = await this[repo].get(id); await this[repo].del(id); this.notify.changed(r.eventId, 'finance', 'custody'); }
}

export function financeRoutes(app: FastifyInstance, p: PartyService, f: FinanceService, notify: Notify) {
  const team = { preHandler: allow('team') }, manage = { preHandler: allow('manage') }, money = { preHandler: allow('money') }, ok = { ok: true };
  app.get('/parties', team, async () => p.list());
  app.post('/parties', manage, async (req) => { const id = await p.repo.add(PartyIn.parse(req.body)); notify.changed(null, 'parties'); return { id }; });
  app.patch('/parties/:id', manage, async (req) => { await p.repo.set(pid(req), PartyIn.partial().parse(req.body)); notify.changed(null, 'parties'); return ok; });
  app.post('/parties/:id/ratings', manage, async (req) => { await p.rate(pid(req), req.body); return ok; });
  app.get('/events/:id/supplies', team, async (req) => p.supplyList(req.me, pid(req)));
  app.post('/events/:id/supplies', manage, async (req) => ({ id: await p.addSupply(req.me, pid(req), req.body) }));
  app.patch('/supplies/:id', team, async (req) => { await p.setSupply(req.me, pid(req), req.body); return ok; });
  app.delete('/supplies/:id', manage, async (req) => { const s = await p.supplies.get(pid(req)); if (s.price && !can(req.me.role, 'money')) throw forbidden(); await p.supplies.del(s.id); notify.changed(s.eventId, 'finance'); return ok; });

  app.get('/finance', money, async () => { const [evs, owed, custody, payroll] = await Promise.all([f.summaries(), f.owed(), f.custody(), f.payroll()]); return { events: evs, parties: owed, custody, payroll }; });
  app.get('/events/:id/finance', money, async (req) => f.event(pid(req)));
  app.post('/events/:id/extras', money, async (req) => { const eventId = pid(req), id = await f.extras.add({ ...ExtraIn.parse(req.body), eventId }); notify.changed(eventId, 'finance'); return { id }; });
  app.post('/events/:id/payments', money, async (req) => ({ id: await f.addPayment(req.me, pid(req), req.body) }));
  app.post('/events/:id/expenses', team, async (req) => ({ id: await f.addExpense(req.me, pid(req), req.body) }));
  for (const k of ['extras', 'payments', 'expenses'] as const) app.delete(`/${k}/:id`, money, async (req) => { await f.removeFrom(k, pid(req)); return ok; });
  app.post('/advances', money, async (req) => { const id = await f.advances.add({ ...AdvanceIn.parse(req.body), createdById: req.me.id }); notify.changed(null, 'finance', 'custody'); return { id }; });
  app.get('/custody', team, async (req) => f.mine(req.me));
}
