import type { FastifyInstance } from 'fastify';
import { and, asc, desc, eq, ne, sql } from 'drizzle-orm';
import { DuplicateIn, EventIn, EventPatch, STAGE, TimelineIn, can, type Me, type Role } from '@mostiic/shared';
import type { Db } from '../db/client.ts';
import { activities, events, jobs, reservations, supplies, tasks, timeline, users } from '../db/schema.ts';
import { Crud } from '../core/crud.ts';
import { AppError, rule } from '../core/errors.ts';
import { allow, pid } from '../core/http.ts';
import type { Notify } from './notify.ts';

/** الفلوس للإدارة والمحاسب، ولينكات العميل للي بيبيع بس */
const hide = <T extends { budget: number; contractValue: number; clientToken?: string | null; shareToken?: string | null }>(role: Role, e: T) => {
  const { clientToken: _t, shareToken: _s, ...noLinks } = e;
  if (can(role, 'money')) return noLinks;
  const { budget: _b, contractValue: _c, ...rest } = noLinks;
  return rest;
};
const noMoney = (role: Role, v: { budget?: number; contractValue?: number }) => { if (!can(role, 'money')) { delete v.budget; delete v.contractValue; } };
const order = (a: Date, b: Date) => { if (b <= a) throw new AppError(400, 'ميعاد النهاية لازم يكون بعد البداية'); };

export class EventService {
  readonly repo; readonly times;
  constructor(private db: Db, private notify: Notify) { this.repo = new Crud(db, events); this.times = new Crud(db, timeline); }

  async list(me: Me, archived: boolean) {
    const p = this.db.select({ eventId: tasks.eventId, total: sql<number>`count(*)`.as('total'), done: sql<number>`sum(${tasks.status} = 'done')`.as('done'), late: sql<number>`sum(${tasks.status} <> 'done' and ${tasks.dueAt} < ${Date.now()})`.as('late') }).from(tasks).groupBy(tasks.eventId).as('p');
    const rows = await this.db.select({ e: events, manager: users.name, total: p.total, done: p.done, late: p.late }).from(events).leftJoin(p, eq(p.eventId, events.id)).leftJoin(users, eq(users.id, events.managerId)).where(eq(events.archived, archived)).orderBy(archived ? desc(events.startsAt) : asc(events.startsAt)).limit(300);
    return rows.map((r) => ({ ...hide(me.role, r.e), manager: r.manager, total: Number(r.total ?? 0), done: Number(r.done ?? 0), late: Number(r.late ?? 0) }));
  }
  async get(me: Me, id: number) {
    const [e, times] = await Promise.all([this.repo.get(id), this.times.list(eq(timeline.eventId, id), asc(timeline.at))]);
    return { ...hide(me.role, e), timeline: times };
  }
  async create(me: Me, body: unknown) {
    const v = EventIn.parse(body); noMoney(me.role, v); order(v.startsAt, v.endsAt);
    const id = await this.repo.add(v);
    await this.notify.log(id, me.id, 'عمل الإيفنت'); this.notify.changed(id);
    return id;
  }
  async update(me: Me, id: number, body: unknown) {
    const v = EventPatch.parse(body), cur = await this.repo.get(id); noMoney(me.role, v);
    order(v.startsAt ?? cur.startsAt, v.endsAt ?? cur.endsAt);
    if (v.archived) {
      const [r] = await this.db.select({ n: sql<number>`coalesce(sum(${reservations.out} - ${reservations.back} - ${reservations.lost}), 0)` }).from(reservations).where(eq(reservations.eventId, id));
      if (Number(r?.n)) throw rule(`في ${r!.n} قطعة من المخزن لسه مارجعتش من الإيفنت ده`);
    }
    await this.repo.set(id, v);
    if (v.stage && v.stage !== cur.stage) await this.notify.log(id, me.id, `نقل الإيفنت لمرحلة ${STAGE[v.stage]}`);
    this.notify.changed(id);
  }
  /** إيفنت جديد بنفس مهام وجدول إيفنت قديم، والمواعيد بتتزحزح لوحدها */
  async duplicate(me: Me, id: number, body: unknown) {
    const v = DuplicateIn.parse(body); order(v.startsAt, v.endsAt);
    const src = await this.repo.get(id), shift = v.startsAt.getTime() - src.startsAt.getTime(), mv = (d: Date) => new Date(d.getTime() + shift);
    const nid = this.db.transaction((tx) => {
      const eid = Number(tx.insert(events).values({ ...v, managerId: src.managerId }).run().lastInsertRowid);
      const ts = tx.select().from(tasks).where(eq(tasks.eventId, id)).orderBy(asc(tasks.id)).all(), map = new Map<number, number>();
      for (const t of ts) { const n = tx.insert(tasks).values({ eventId: eid, title: t.title, section: t.section, assigneeId: t.assigneeId, dueAt: t.dueAt && mv(t.dueAt), notes: t.notes, needsPhoto: t.needsPhoto, needsReview: t.needsReview }).run(); map.set(t.id, Number(n.lastInsertRowid)); }
      for (const t of ts) if (t.dependsOnId && map.has(t.dependsOnId)) tx.update(tasks).set({ dependsOnId: map.get(t.dependsOnId)! }).where(eq(tasks.id, map.get(t.id)!)).run();
      const tl = tx.select().from(timeline).where(eq(timeline.eventId, id)).all();
      if (tl.length) tx.insert(timeline).values(tl.map((x) => ({ eventId: eid, at: mv(x.at), title: x.title }))).run();
      return eid;
    });
    await this.notify.log(nid, me.id, `عمل الإيفنت بنسخة من ${src.title}`); this.notify.changed(nid);
    return nid;
  }
  /** الشاشة العامة: كل حاجة في طلب واحد، من غير أي فلوس */
  async board(id: number) {
    const [e, sec, late, tl, act, js, ss] = await Promise.all([
      this.repo.get(id),
      this.db.select({ section: tasks.section, total: sql<number>`count(*)`, done: sql<number>`sum(${tasks.status} = 'done')`, late: sql<number>`sum(${tasks.status} <> 'done' and ${tasks.dueAt} < ${Date.now()})` }).from(tasks).where(eq(tasks.eventId, id)).groupBy(tasks.section),
      this.db.select({ id: tasks.id, title: tasks.title, section: tasks.section, status: tasks.status, problem: tasks.problem, dueAt: tasks.dueAt, assignee: users.name }).from(tasks).leftJoin(users, eq(users.id, tasks.assigneeId)).where(and(eq(tasks.eventId, id), ne(tasks.status, 'done'))).orderBy(sql`${tasks.status} = 'blocked' desc, ${tasks.dueAt} is null, ${tasks.dueAt}`).limit(40),
      this.times.list(eq(timeline.eventId, id), asc(timeline.at)),
      this.db.select({ id: activities.id, text: activities.text, at: activities.createdAt, user: users.name }).from(activities).leftJoin(users, eq(users.id, activities.userId)).where(eq(activities.eventId, id)).orderBy(desc(activities.id)).limit(8),
      this.db.select({ total: sql<number>`count(*)`, done: sql<number>`coalesce(sum(${jobs.status} in ('approved','delivered')), 0)` }).from(jobs).where(eq(jobs.eventId, id)),
      this.db.select({ total: sql<number>`count(*)`, done: sql<number>`coalesce(sum(${supplies.status} = 'arrived'), 0)` }).from(supplies).where(eq(supplies.eventId, id)),
    ]);
    const n = (r?: { total: number; done: number }) => ({ total: Number(r?.total ?? 0), done: Number(r?.done ?? 0) });
    return { id, title: e.title, venue: e.venue, startsAt: e.startsAt, endsAt: e.endsAt, stage: e.stage, sections: sec.map((s) => ({ section: s.section, late: Number(s.late ?? 0), ...n(s) })), open: late, timeline: tl, activity: act, jobs: n(js[0]), supplies: n(ss[0]) };
  }
}

export function eventRoutes(app: FastifyInstance, s: EventService, notify: Notify) {
  const team = { preHandler: allow('team') }, manage = { preHandler: allow('manage') };
  app.get('/events', team, async (req) => s.list(req.me, (req.query as { archived?: string }).archived === '1'));
  app.get('/events/:id', team, async (req) => s.get(req.me, pid(req)));
  app.get('/events/:id/board', team, async (req) => s.board(pid(req)));
  app.post('/events', manage, async (req) => ({ id: await s.create(req.me, req.body) }));
  app.post('/events/:id/duplicate', manage, async (req) => ({ id: await s.duplicate(req.me, pid(req), req.body) }));
  app.patch('/events/:id', { preHandler: async (req) => { if (!can(req.me.role, 'manage') && !can(req.me.role, 'money')) await allow('manage')(req); } }, async (req) => {
    // المحاسب يعدّل الأرقام بس
    const b = req.body as Record<string, unknown>;
    await s.update(req.me, pid(req), can(req.me.role, 'manage') ? b : { budget: b?.budget, contractValue: b?.contractValue }); return { ok: true };
  });
  app.post('/events/:id/timeline', manage, async (req) => { const eventId = pid(req); const id = await s.times.add({ ...TimelineIn.parse(req.body), eventId }); notify.changed(eventId); return { id }; });
  app.delete('/timeline/:id', manage, async (req) => { const t = await s.times.get(pid(req)); await s.times.del(t.id); notify.changed(t.eventId); return { ok: true }; });
}
