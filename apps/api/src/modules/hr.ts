import type { FastifyInstance } from 'fastify';
import { and, asc, desc, eq, gte, inArray, like, lte, sql } from 'drizzle-orm';
import { AttendanceIn, ClockIn, EmployeeIn, EmployeePatch, LEAVE_TYPE, LeaveIn, PayrollIn, SalaryItemIn, WORK, can, month as Month, type Me } from '@mostiic/shared';
import type { Db } from '../db/client.ts';
import { attendance, employees, leaves, payrollLines, payrollRuns, salaryItems, users } from '../db/schema.ts';
import { Crud } from '../core/crud.ts';
import { AppError, forbidden, notFound, rule } from '../core/errors.ts';
import { allow, pid } from '../core/http.ts';
import type { Notify } from './notify.ts';

const r2 = (n: number) => Math.round(n * 100) / 100;
const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: WORK.tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
/** اليوم والدقيقة بتوقيت القاهرة */
export const local = (d = new Date()) => { const p = Object.fromEntries(fmt.formatToParts(d).map((x) => [x.type, x.value])); return { day: `${p.year}-${p.month}-${p.day}`, min: +p.hour! * 60 + +p.minute! }; };
const mins = (hhmm: string) => +hhmm.slice(0, 2) * 60 + +hhmm.slice(3, 5);
/** أيام الشغل بين يومين (من غير الأجازة الأسبوعية) */
export function workDays(from: string, to: string) {
  const out: string[] = [];
  for (let d = new Date(from + 'T00:00Z'), e = new Date(to + 'T00:00Z'); d <= e; d = new Date(+d + 864e5)) if (!(WORK.weekend as readonly number[]).includes(d.getUTCDay())) out.push(d.toISOString().slice(0, 10));
  return out;
}
type Emp = typeof employees.$inferSelect;
type Ln = { type: string; fromDay: string; toDay: string; days: number; status: string };
const usedAnnual = (ls: Ln[], year: string) => ls.filter((l) => l.type === 'annual' && l.status === 'approved' && l.fromDay.startsWith(year)).reduce((a, l) => a + l.days, 0);

/** حساب مرتب شهر لموظف: من غير قاعدة بيانات عشان يتجرّب لوحده */
export function salary(e: Pick<Emp, 'baseSalary' | 'allowances' | 'workStart' | 'workEnd'>, x: { bonus: number; deductions: number; advance: number; lateMin: number; unpaidDays: number }) {
  const day = e.baseSalary / 30, minute = day / Math.max(60, mins(e.workEnd) - mins(e.workStart));
  const late = r2(x.lateMin * minute), unpaid = r2(x.unpaidDays * day);
  return { base: e.baseSalary, allowances: e.allowances, bonus: x.bonus, deductions: x.deductions, advance: x.advance, lateMin: x.lateMin, late, unpaidDays: x.unpaidDays, unpaid, net: r2(e.baseSalary + e.allowances + x.bonus - x.deductions - x.advance - late - unpaid) };
}

export class HrService {
  readonly emps;
  constructor(private db: Db, private notify: Notify) { this.emps = new Crud(db, employees); }
  private changed() { this.notify.changed(null, 'hr'); }

  /** الموظف المربوط باليوزر اللي داخل */
  async mine(me: Me) { const [e] = await this.db.select().from(employees).where(and(eq(employees.userId, me.id), eq(employees.active, true))); return e ?? null; }

  async list(me: Me) {
    const today = local().day, pay = can(me.role, 'payroll');
    const rows = await this.db.select({ e: employees, username: users.username, a: attendance }).from(employees).leftJoin(users, eq(users.id, employees.userId)).leftJoin(attendance, and(eq(attendance.employeeId, employees.id), eq(attendance.day, today))).orderBy(desc(employees.active), asc(employees.name));
    const onLeave = new Set((await this.db.select({ id: leaves.employeeId }).from(leaves).where(and(eq(leaves.status, 'approved'), lte(leaves.fromDay, today), gte(leaves.toDay, today), sql`${leaves.type} <> 'permission'`))).map((x) => x.id));
    return rows.map(({ e, username, a }) => ({ ...(pay ? e : { ...e, baseSalary: undefined, allowances: undefined }), username, today: onLeave.has(e.id) ? 'leave' : a?.outAt ? 'out' : a?.inAt ? (a.lateMin ? 'late' : 'in') : 'absent', inAt: a?.inAt ?? null, outAt: a?.outAt ?? null, inLat: a?.inLat ?? null, inLng: a?.inLng ?? null, inAcc: a?.inAcc ?? null, outLat: a?.outLat ?? null, outLng: a?.outLng ?? null, outAcc: a?.outAcc ?? null, lateMin: a?.lateMin ?? 0 }));
  }
  async get(me: Me, id: number) {
    const e = await this.emps.get(id), year = local().day.slice(0, 4), pay = can(me.role, 'payroll');
    const [ls, att, items, slips] = await Promise.all([
      this.db.select().from(leaves).where(eq(leaves.employeeId, id)).orderBy(desc(leaves.fromDay)).limit(100),
      this.db.select().from(attendance).where(eq(attendance.employeeId, id)).orderBy(desc(attendance.day)).limit(62),
      pay ? this.db.select().from(salaryItems).where(eq(salaryItems.employeeId, id)).orderBy(desc(salaryItems.month), desc(salaryItems.id)).limit(100) : Promise.resolve([]),
      pay ? this.db.select({ l: payrollLines, month: payrollRuns.month, status: payrollRuns.status }).from(payrollLines).innerJoin(payrollRuns, eq(payrollRuns.id, payrollLines.runId)).where(eq(payrollLines.employeeId, id)).orderBy(desc(payrollRuns.month)).limit(24) : Promise.resolve([]),
    ]);
    const used = usedAnnual(ls, year);
    return { ...(pay ? e : { ...e, baseSalary: undefined, allowances: undefined }), leaves: ls, attendance: att, items, slips: slips.map((s) => ({ ...s.l, month: s.month, status: s.status })), balance: { total: e.annualLeave, used, left: e.annualLeave - used } };
  }
  private async checkUser(userId: number | null | undefined, self?: number) {
    if (!userId) return;
    const [u] = await this.db.select({ role: users.role }).from(users).where(eq(users.id, userId));
    if (!u || u.role === 'workshop') throw new AppError(400, 'اختار يوزر من الفريق');
    const [o] = await this.db.select({ id: employees.id }).from(employees).where(eq(employees.userId, userId));
    if (o && o.id !== self) throw rule('اليوزر ده مربوط بموظف تاني');
  }
  async create(me: Me, body: unknown) {
    const v = EmployeeIn.parse(body);
    if (!can(me.role, 'payroll')) { delete (v as { baseSalary?: number }).baseSalary; delete v.allowances; }
    await this.checkUser(v.userId);
    const id = await this.emps.add({ ...v, baseSalary: v.baseSalary ?? 0 }); this.changed(); return id;
  }
  async update(me: Me, id: number, body: unknown) {
    const v = EmployeePatch.parse(body); await this.emps.get(id);
    if (!can(me.role, 'payroll')) { delete v.baseSalary; delete v.allowances; }
    await this.checkUser(v.userId, id); await this.emps.set(id, v); this.changed();
  }

  /** حضور أو انصراف بضغطة: أول ضغطة في اليوم حضور، والتانية انصراف */
  async clock(me: Me, body: unknown = {}) {
    const g = ClockIn.parse(body ?? {}), lat = g.lat ?? null, lng = g.lng ?? null, acc = g.acc === undefined ? null : Math.round(g.acc);
    const e = await this.mine(me);
    if (!e) throw rule('حسابك مش مربوط بملف موظف. كلّم شؤون العاملين');
    const now = new Date(), { day, min } = local(now);
    const [a] = await this.db.select().from(attendance).where(and(eq(attendance.employeeId, e.id), eq(attendance.day, day)));
    if (!a) { const lateMin = Math.max(0, min - mins(e.workStart) - WORK.grace); this.db.insert(attendance).values({ employeeId: e.id, day, inAt: now, lateMin, inLat: lat, inLng: lng, inAcc: acc }).run(); this.changed(); return { action: 'in' as const, lateMin, at: now, located: lat !== null }; }
    if (a.outAt) throw rule('سجّلت انصرافك النهارده خلاص');
    await this.db.update(attendance).set({ outAt: now, outLat: lat, outLng: lng, outAcc: acc }).where(eq(attendance.id, a.id)); this.changed();
    return { action: 'out' as const, lateMin: a.lateMin, at: now, located: lat !== null };
  }
  /** شؤون العاملين تعدّل يوم: نسي يسجّل، أو مأمورية */
  async fixDay(employeeId: number, body: unknown) {
    const v = AttendanceIn.parse(body), e = await this.emps.get(employeeId);
    const lateMin = v.inAt ? Math.max(0, local(v.inAt).min - mins(e.workStart) - WORK.grace) : 0;
    if (v.inAt && v.outAt && v.outAt <= v.inAt) throw new AppError(400, 'الانصراف لازم يكون بعد الحضور');
    this.db.insert(attendance).values({ employeeId, day: v.day, inAt: v.inAt ?? null, outAt: v.outAt ?? null, lateMin, note: v.note }).onConflictDoUpdate({ target: [attendance.employeeId, attendance.day], set: { inAt: v.inAt ?? null, outAt: v.outAt ?? null, lateMin, note: v.note ?? null } }).run();
    this.changed();
  }
  async day(day: string) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new AppError(400, 'اليوم مش مظبوط');
    return this.db.select({ a: attendance, name: employees.name }).from(attendance).innerJoin(employees, eq(employees.id, attendance.employeeId)).where(eq(attendance.day, day)).orderBy(asc(attendance.inAt));
  }

  async requestLeave(me: Me, body: unknown, forEmployee?: number) {
    const v = LeaveIn.parse(body), e = forEmployee ? await this.emps.get(forEmployee) : await this.mine(me);
    if (!e) throw rule('حسابك مش مربوط بملف موظف. كلّم شؤون العاملين');
    const fromDay = local(v.from).day, toDay = v.type === 'permission' ? fromDay : local(v.to).day, days = v.type === 'permission' ? 0 : workDays(fromDay, toDay).length;
    if (v.type !== 'permission' && !days) throw rule('الأيام دي كلها أجازة أسبوعية');
    if (v.type === 'annual') {
      const ls = await this.db.select().from(leaves).where(eq(leaves.employeeId, e.id)), left = e.annualLeave - usedAnnual(ls, fromDay.slice(0, 4)) - ls.filter((l) => l.type === 'annual' && l.status === 'pending' && l.fromDay.startsWith(fromDay.slice(0, 4))).reduce((a, l) => a + l.days, 0);
      if (days > left) throw rule(`رصيدك ${left} يوم بس`);
    }
    const [clash] = await this.db.select({ id: leaves.id }).from(leaves).where(and(eq(leaves.employeeId, e.id), inArray(leaves.status, ['pending', 'approved']), lte(leaves.fromDay, toDay), gte(leaves.toDay, fromDay), sql`${leaves.type} <> 'permission'`)).limit(1);
    if (clash && v.type !== 'permission') throw rule('في أجازة متسجلة في نفس الأيام');
    const approved = !!forEmployee;
    const id = Number(this.db.insert(leaves).values({ employeeId: e.id, type: v.type, fromDay, toDay, days, hours: v.hours ?? null, reason: v.reason, ...(approved ? { status: 'approved', decidedById: me.id, decidedAt: new Date() } : {}) }).run().lastInsertRowid);
    if (!approved) { const hr = await this.db.select({ email: users.email }).from(users).where(and(inArray(users.role, ['admin', 'hr']), eq(users.active, true))); for (const h of hr) await this.notify.mail(h.email, `طلب أجازة: ${e.name}`, { lines: [`${LEAVE_TYPE[v.type]}، من ${fromDay} لـ${toDay}`], button: 'افتح الطلبات', path: '/hr/leaves' }); }
    this.changed(); return id;
  }
  async decideLeave(me: Me, id: number, ok: boolean) {
    const [l] = await this.db.select().from(leaves).where(eq(leaves.id, id)); if (!l) throw notFound('الطلب');
    if (l.status !== 'pending') throw rule('الطلب ده اتاخد فيه قرار قبل كده');
    await this.db.update(leaves).set({ status: ok ? 'approved' : 'rejected', decidedById: me.id, decidedAt: new Date() }).where(eq(leaves.id, id));
    const [u] = await this.db.select({ email: users.email }).from(employees).innerJoin(users, eq(users.id, employees.userId)).where(eq(employees.id, l.employeeId));
    await this.notify.mail(u?.email, `طلب الأجازة ${ok ? 'اتوافق عليه' : 'اترفض'}`, { lines: [`من ${l.fromDay} لـ${l.toDay}`], button: 'افتح', path: '/' }); this.changed();
  }
  async cancelLeave(me: Me, id: number) {
    const [l] = await this.db.select().from(leaves).where(eq(leaves.id, id)); if (!l) throw notFound('الطلب');
    const e = await this.mine(me), hr = can(me.role, 'hr');
    if (!hr && (l.employeeId !== e?.id || l.status !== 'pending')) throw forbidden();
    this.db.delete(leaves).where(eq(leaves.id, id)).run(); this.changed();
  }
  pendingLeaves() { return this.db.select({ l: leaves, name: employees.name }).from(leaves).innerJoin(employees, eq(employees.id, leaves.employeeId)).where(eq(leaves.status, 'pending')).orderBy(asc(leaves.fromDay)); }
  recentLeaves() { return this.db.select({ l: leaves, name: employees.name }).from(leaves).innerJoin(employees, eq(employees.id, leaves.employeeId)).where(sql`${leaves.status} <> 'pending'`).orderBy(desc(leaves.fromDay)).limit(100); }

  async me(me: Me) {
    const e = await this.mine(me);
    if (!e) return null;
    const { day } = local(), year = day.slice(0, 4);
    const [[a], ls, slips] = await Promise.all([
      this.db.select().from(attendance).where(and(eq(attendance.employeeId, e.id), eq(attendance.day, day))),
      this.db.select().from(leaves).where(eq(leaves.employeeId, e.id)).orderBy(desc(leaves.fromDay)).limit(20),
      this.db.select({ l: payrollLines, month: payrollRuns.month }).from(payrollLines).innerJoin(payrollRuns, eq(payrollRuns.id, payrollLines.runId)).where(and(eq(payrollLines.employeeId, e.id), eq(payrollRuns.status, 'closed'))).orderBy(desc(payrollRuns.month)).limit(12),
    ]);
    const used = usedAnnual(ls, year);
    return { id: e.id, name: e.name, jobTitle: e.jobTitle, workStart: e.workStart, workEnd: e.workEnd, today: a ?? null, balance: { total: e.annualLeave, used, left: e.annualLeave - used }, leaves: ls, slips: slips.map((s) => ({ ...s.l, month: s.month })) };
  }

  async addItem(me: Me, body: unknown) {
    const v = SalaryItemIn.parse(body); await this.emps.get(v.employeeId);
    await this.closed(v.month);
    this.db.insert(salaryItems).values({ ...v, createdById: me.id }).run(); this.changed();
  }
  async removeItem(id: number) {
    const [i] = await this.db.select().from(salaryItems).where(eq(salaryItems.id, id)); if (!i) throw notFound();
    await this.closed(i.month); this.db.delete(salaryItems).where(eq(salaryItems.id, id)).run(); this.changed();
  }
  private async closed(m: string) { const [r] = await this.db.select().from(payrollRuns).where(eq(payrollRuns.month, m)); if (r?.status === 'closed') throw rule(`مرتبات ${m} اتقفلت`); }

  async payroll(m: string) {
    Month.parse(m);
    const [run] = await this.db.select().from(payrollRuns).where(eq(payrollRuns.month, m));
    const lines = run ? await this.db.select({ l: payrollLines, name: employees.name, jobTitle: employees.jobTitle }).from(payrollLines).innerJoin(employees, eq(employees.id, payrollLines.employeeId)).where(eq(payrollLines.runId, run.id)).orderBy(asc(employees.name)) : [];
    const items = await this.db.select({ i: salaryItems, name: employees.name }).from(salaryItems).innerJoin(employees, eq(employees.id, salaryItems.employeeId)).where(eq(salaryItems.month, m)).orderBy(desc(salaryItems.id));
    const rows = lines.map((x) => ({ ...x.l, name: x.name, jobTitle: x.jobTitle }));
    return { month: m, run: run ?? null, lines: rows, items: items.map((x) => ({ ...x.i, name: x.name })), total: r2(rows.reduce((a, x) => a + x.net, 0)), paid: r2(rows.filter((x) => x.paid).reduce((a, x) => a + x.net, 0)) };
  }
  /** يحسب الشهر من الأول: المرتب والبدلات والمكافآت والخصومات والسلف والتأخير والأجازات من غير مرتب */
  async generate(body: unknown) {
    const { month: m } = PayrollIn.parse(body); await this.closed(m);
    const [first, last] = [`${m}-01`, `${m}-31`];
    const emps = await this.db.select().from(employees).where(eq(employees.active, true));
    const [items, late, unpaid] = await Promise.all([
      this.db.select().from(salaryItems).where(eq(salaryItems.month, m)),
      this.db.select({ id: attendance.employeeId, n: sql<number>`sum(${attendance.lateMin})` }).from(attendance).where(like(attendance.day, `${m}-%`)).groupBy(attendance.employeeId),
      this.db.select().from(leaves).where(and(eq(leaves.type, 'unpaid'), eq(leaves.status, 'approved'), lte(leaves.fromDay, last), gte(leaves.toDay, first))),
    ]);
    const sum = (id: number, k: string) => r2(items.filter((i) => i.employeeId === id && i.kind === k).reduce((a, i) => a + i.amount, 0));
    this.db.transaction((tx) => {
      let run = tx.select().from(payrollRuns).where(eq(payrollRuns.month, m)).get();
      if (!run) run = tx.insert(payrollRuns).values({ month: m }).returning().get();
      tx.delete(payrollLines).where(eq(payrollLines.runId, run.id)).run();
      for (const e of emps) {
        const unpaidDays = unpaid.filter((l) => l.employeeId === e.id).reduce((a, l) => a + workDays(l.fromDay, l.toDay).filter((d) => d.startsWith(m)).length, 0);
        tx.insert(payrollLines).values({ runId: run.id, employeeId: e.id, ...salary(e, { bonus: sum(e.id, 'bonus'), deductions: sum(e.id, 'deduction'), advance: sum(e.id, 'advance'), lateMin: Number(late.find((x) => x.id === e.id)?.n ?? 0), unpaidDays }) }).run();
      }
    }, { behavior: 'immediate' });
    this.changed();
  }
  async close(m: string) { Month.parse(m); const [r] = await this.db.select().from(payrollRuns).where(eq(payrollRuns.month, m)); if (!r) throw rule('احسب الشهر الأول'); await this.db.update(payrollRuns).set({ status: 'closed' }).where(eq(payrollRuns.id, r.id)); this.changed(); }
  async markPaid(lineId: number, paid: boolean) {
    const [l] = await this.db.select({ runStatus: payrollRuns.status }).from(payrollLines).innerJoin(payrollRuns, eq(payrollRuns.id, payrollLines.runId)).where(eq(payrollLines.id, lineId));
    if (!l) throw notFound(); if (l.runStatus !== 'closed') throw rule('اقفل الشهر الأول، وبعدها سجّل الصرف');
    await this.db.update(payrollLines).set({ paid, paidAt: paid ? new Date() : null }).where(eq(payrollLines.id, lineId)); this.changed();
  }
}

export function hrRoutes(app: FastifyInstance, s: HrService) {
  const hr = { preHandler: allow('hr') }, pay = { preHandler: allow('payroll') }, team = { preHandler: allow('team') }, ok = { ok: true };
  const hrOrPay = { preHandler: async (req: { me: Me }) => { if (!can(req.me.role, 'hr') && !can(req.me.role, 'payroll')) throw forbidden(); } };
  app.get('/hr/me', team, async (req) => s.me(req.me));
  app.post('/hr/clock', team, async (req) => s.clock(req.me, req.body));
  app.post('/hr/leaves', team, async (req) => ({ id: await s.requestLeave(req.me, req.body) }));
  app.delete('/hr/leaves/:id', team, async (req) => { await s.cancelLeave(req.me, pid(req)); return ok; });

  app.get('/hr/employees', hrOrPay, async (req) => s.list(req.me));
  app.get('/hr/employees/:id', hrOrPay, async (req) => s.get(req.me, pid(req)));
  app.post('/hr/employees', hr, async (req) => ({ id: await s.create(req.me, req.body) }));
  app.patch('/hr/employees/:id', hrOrPay, async (req) => { await s.update(req.me, pid(req), req.body); return ok; });
  app.post('/hr/employees/:id/attendance', hr, async (req) => { await s.fixDay(pid(req), req.body); return ok; });
  app.post('/hr/employees/:id/leaves', hr, async (req) => ({ id: await s.requestLeave(req.me, req.body, pid(req)) }));
  app.get('/hr/attendance', hr, async (req) => s.day((req.query as { day?: string }).day ?? local().day));
  app.get('/hr/leaves', hr, async () => ({ pending: (await s.pendingLeaves()).map((x) => ({ ...x.l, name: x.name })), recent: (await s.recentLeaves()).map((x) => ({ ...x.l, name: x.name })) }));
  app.post('/hr/leaves/:id/approve', hr, async (req) => { await s.decideLeave(req.me, pid(req), true); return ok; });
  app.post('/hr/leaves/:id/reject', hr, async (req) => { await s.decideLeave(req.me, pid(req), false); return ok; });

  app.get('/hr/payroll/:month', pay, async (req) => s.payroll((req.params as { month: string }).month));
  app.post('/hr/payroll', pay, async (req) => { await s.generate(req.body); return ok; });
  app.post('/hr/payroll/:month/close', pay, async (req) => { await s.close((req.params as { month: string }).month); return ok; });
  app.post('/hr/payroll-lines/:id/paid', pay, async (req) => { await s.markPaid(pid(req), (req.body as { paid?: boolean })?.paid !== false); return ok; });
  app.post('/hr/salary-items', pay, async (req) => { await s.addItem(req.me, req.body); return ok; });
  app.delete('/hr/salary-items/:id', pay, async (req) => { await s.removeItem(pid(req)); return ok; });
}
