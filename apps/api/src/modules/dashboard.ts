import type { FastifyInstance } from 'fastify';
import { and, eq, gte, isNotNull, lt, ne, sql } from 'drizzle-orm';
import { can, type Me } from '@mostiic/shared';
import type { Db } from '../db/client.ts';
import { events, payments, tasks } from '../db/schema.ts';
import { allow } from '../core/http.ts';
import type { FinanceService } from './finance.ts';

const DAY = 864e5, r2 = (n: number) => Math.round(n * 100) / 100;
const cairo = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(d);

/** أرقام الرئيسية: كل واحد بيشوف اللي يخصه، والفلوس للإدارة والمحاسب بس */
export class DashboardService {
  constructor(private db: Db, private finance: FinanceService) {}
  async get(me: Me) {
    const now = new Date(), today = cairo(now), boss = can(me.role, 'manage'), from = new Date(now.getTime() - 13 * DAY);
    const mineOpen = and(eq(tasks.assigneeId, me.id), ne(tasks.status, 'done'));
    const [mine] = await this.db.select({
      open: sql<number>`count(*)`,
      late: sql<number>`sum(case when ${tasks.dueAt} < ${now.getTime()} then 1 else 0 end)`,
      blocked: sql<number>`sum(case when ${tasks.status} = 'blocked' then 1 else 0 end)`,
    }).from(tasks).where(mineOpen);
    const [doneWeek] = await this.db.select({ n: sql<number>`count(*)` }).from(tasks).where(and(eq(tasks.doneById, me.id), gte(tasks.doneAt, new Date(now.getTime() - 7 * DAY))));

    // المهام اللي اتقفلت كل يوم في آخر 14 يوم: للمدير كل الشغل، ولغيره شغله هو
    const done = await this.db.select({ at: tasks.doneAt }).from(tasks).where(and(eq(tasks.status, 'done'), isNotNull(tasks.doneAt), gte(tasks.doneAt, new Date(from.getTime() - DAY)), boss ? undefined : eq(tasks.doneById, me.id)));
    const days = Array.from({ length: 14 }, (_, i) => cairo(new Date(from.getTime() + i * DAY))), count = new Map(days.map((d) => [d, 0]));
    for (const t of done) { const d = cairo(t.at!); if (count.has(d)) count.set(d, count.get(d)! + 1); }
    const trend = days.map((d) => ({ day: d, done: count.get(d)! }));

    // حالة المهام في الإيفنتات الشغالة
    const mix = boss ? await this.db.select({ status: tasks.status, n: sql<number>`count(*)` }).from(tasks).innerJoin(events, eq(events.id, tasks.eventId)).where(and(eq(events.archived, false), ne(events.stage, 'closed'))).groupBy(tasks.status) : [];
    const review = boss ? (await this.db.select({ n: sql<number>`count(*)` }).from(tasks).innerJoin(events, eq(events.id, tasks.eventId)).where(and(eq(tasks.status, 'review'), me.role === 'admin' ? undefined : eq(events.managerId, me.id))))[0]?.n ?? 0 : 0;

    let money = null;
    if (can(me.role, 'money')) {
      const [sums, owed] = await Promise.all([this.finance.summaries(), this.finance.owed()]);
      // آخر 6 شهور: إيراد ومكسب الإيفنتات حسب شهر بدايتها
      const months = Array.from({ length: 6 }, (_, i) => { const d = new Date(Date.UTC(+today.slice(0, 4), +today.slice(5, 7) - 1 - (5 - i), 15)); return d.toISOString().slice(0, 7); });
      const by = new Map(months.map((m) => [m, { month: m, revenue: 0, cost: 0, profit: 0 }]));
      for (const e of sums) { const m = by.get(cairo(e.startsAt).slice(0, 7)); if (m) { m.revenue = r2(m.revenue + e.revenue); m.cost = r2(m.cost + e.cost); m.profit = r2(m.profit + e.profit); } }
      const start = new Date(`${today.slice(0, 7)}-01T00:00:00+02:00`);
      const [flow] = await this.db.select({ cin: sql<number>`coalesce(sum(case when ${payments.direction} = 'in' then ${payments.amount} end), 0) / 100.0`, cout: sql<number>`coalesce(sum(case when ${payments.direction} = 'out' then ${payments.amount} end), 0) / 100.0` }).from(payments).where(and(gte(payments.paidAt, start), lt(payments.paidAt, new Date(now.getTime() + DAY))));
      const live = sums.filter((e) => +e.startsAt >= now.getTime() - 60 * DAY);
      money = { months: [...by.values()], cashIn: r2(+(flow?.cin ?? 0)), cashOut: r2(+(flow?.cout ?? 0)), receivable: r2(live.reduce((a, e) => a + Math.max(0, e.clientLeft), 0)), owed: r2(owed.reduce((a, p) => a + p.dueNow, 0)), profitYear: r2(sums.filter((e) => cairo(e.startsAt).slice(0, 4) === today.slice(0, 4)).reduce((a, e) => a + e.profit, 0)) };
    }
    return { mine: { open: Number(mine?.open ?? 0), late: Number(mine?.late ?? 0), blocked: Number(mine?.blocked ?? 0), doneWeek: Number(doneWeek?.n ?? 0) }, trend, scope: boss ? 'all' : 'mine', mix: mix.map((m) => ({ status: m.status, n: Number(m.n) })), review: Number(review), money };
  }
}
export function dashboardRoutes(app: FastifyInstance, s: DashboardService) {
  app.get('/dashboard', { preHandler: allow('team') }, async (req) => s.get(req.me));
}
