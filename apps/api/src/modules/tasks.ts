import type { FastifyInstance } from 'fastify';
import { alias } from 'drizzle-orm/sqlite-core';
import { and, asc, eq, ne, sql } from 'drizzle-orm';
import { CommentIn, TASK_STATUS, TaskIn, TaskPatch, TaskStatusIn, can, type Me } from '@mostiic/shared';
import type { Db } from '../db/client.ts';
import { comments, events, files, purchaseRequests, tasks, users } from '../db/schema.ts';
import { Crud } from '../core/crud.ts';
import { AppError, rule } from '../core/errors.ts';
import { allow, pid } from '../core/http.ts';
import type { Notify } from './notify.ts';

export class TaskService {
  readonly repo;
  constructor(private db: Db, private notify: Notify) { this.repo = new Crud(db, tasks); }

  private rows() {
    const dep = alias(tasks, 'dep'), who = alias(users, 'who');
    return this.db.select({ t: tasks, assignee: users.name, depTitle: dep.title, depStatus: dep.status, depWho: who.name, event: events.title, managerId: events.managerId, buyTitle: purchaseRequests.title, buyStatus: purchaseRequests.status,
      files: sql<number>`(select count(*) from ${files} f where f.entity = 'task' and f.entity_id = ${tasks.id} and f.ready = 1)`,
      comments: sql<number>`(select count(*) from ${comments} c where c.task_id = ${tasks.id})` })
      .from(tasks).innerJoin(events, eq(events.id, tasks.eventId)).leftJoin(users, eq(users.id, tasks.assigneeId)).leftJoin(dep, eq(dep.id, tasks.dependsOnId)).leftJoin(who, eq(who.id, dep.assigneeId)).leftJoin(purchaseRequests, eq(purchaseRequests.id, tasks.requestId)).$dynamic();
  }
  private static flat = (r: { t: typeof tasks.$inferSelect; assignee: string | null; depTitle: string | null; depStatus: string | null; depWho: string | null; event: string; managerId: number | null; buyTitle: string | null; buyStatus: string | null; files: number; comments: number }) =>
    ({ ...r.t, assignee: r.assignee, event: r.event, managerId: r.managerId, files: Number(r.files), comments: Number(r.comments), waitsFor: r.depTitle && r.depStatus !== 'done' ? r.depTitle : null, waitsWho: r.depStatus !== 'done' ? r.depWho : null, openedBy: r.depStatus === 'done' ? r.depTitle : null, waitsBuy: r.buyTitle && r.buyStatus !== 'done' ? { title: r.buyTitle, status: r.buyStatus } : null, boughtBy: r.buyStatus === 'done' ? r.buyTitle : null });

  async byEvent(id: number) { return (await this.rows().where(eq(tasks.eventId, id)).orderBy(sql`${tasks.status} = 'done', ${tasks.dueAt} is null, ${tasks.dueAt}, ${tasks.id}`)).map(TaskService.flat); }
  // علامة + بتخلّي SQLite يبدأ من مهام الشخص، مش من كل الإيفنتات
  async mine(me: Me) { return (await this.rows().where(and(eq(tasks.assigneeId, me.id), ne(tasks.status, 'done'), sql`+${events.archived} = 0`)).orderBy(sql`${tasks.dueAt} is null, ${tasks.dueAt}`).limit(200)).map(TaskService.flat); }

  private async checkDep(eventId: number, self: number | null, dep: number | null | undefined) {
    for (let cur = dep, n = 0; cur; n++) {
      if (cur === self || n > 200) throw rule('المهمتين كده مستنيين بعض، اختار مهمة تانية');
      const t = await this.repo.get(cur);
      if (t.eventId !== eventId) throw rule('المهمة دي في إيفنت تاني');
      cur = t.dependsOnId;
    }
  }
  private async checkBuy(id: number | null | undefined) {
    if (!id) return;
    const [r] = await this.db.select({ status: purchaseRequests.status }).from(purchaseRequests).where(eq(purchaseRequests.id, id));
    if (!r) throw new AppError(400, 'طلب الشراء ده مش موجود');
    if (r.status === 'rejected') throw rule('طلب الشراء ده اترفض، اختار طلب تاني');
  }
  private async checkAssignee(id: number | null | undefined) {
    if (!id) return;
    const [u] = await this.db.select().from(users).where(eq(users.id, id));
    if (!u?.active || u.role === 'workshop') throw new AppError(400, 'اختار حد من الفريق');
  }
  async create(me: Me, eventId: number, body: unknown) {
    const v = TaskIn.parse(body); await Promise.all([this.checkDep(eventId, null, v.dependsOnId), this.checkAssignee(v.assigneeId), this.checkBuy(v.requestId)]);
    const id = await this.repo.add({ ...v, eventId });
    this.notify.changed(eventId); return id;
  }
  async update(me: Me, id: number, body: unknown) {
    const v = TaskPatch.parse(body), t = await this.repo.get(id);
    // قواعد الصورة والمراجعة بيغيّرها المدير بس، عشان محدش يعدّي منها
    if (!can(me.role, 'manage')) { delete v.needsPhoto; delete v.needsReview; }
    await Promise.all([this.checkDep(t.eventId, id, v.dependsOnId), this.checkAssignee(v.assigneeId), this.checkBuy(v.requestId)]);
    await this.repo.set(id, v); this.notify.changed(t.eventId);
  }
  async status(me: Me, id: number, body: unknown) {
    const { status, note } = TaskStatusIn.parse(body), t = await this.repo.get(id);
    // اللي بيوافق على مهام الإيفنت: الإدارة ومدير الفعالية بتاعه بس. واللي بيحرّك المهمة: صاحبها، أو اللي بيوافق
    const [e] = await this.db.select({ managerId: events.managerId }).from(events).where(eq(events.id, t.eventId));
    const boss = me.role === 'admin' || (e?.managerId != null && e.managerId === me.id), mine = t.assigneeId === me.id;
    if (t.status === 'review' && !boss && !(mine && status === 'doing')) throw new AppError(403, 'المهمة مستنية موافقة الإدارة أو مدير الفعالية');
    if (!mine && !boss) throw new AppError(403, t.assigneeId ? 'المهمة دي مش بتاعتك' : 'المهمة دي مالهاش مسؤول. الإدارة أو مدير الفعالية بس يقدروا يقفلوها');
    if (status === 'blocked' && !note) throw new AppError(400, 'اكتب المشكلة إيه');
    let next = status;
    if (status === 'doing' || status === 'done' || status === 'review') {
      if (t.dependsOnId) { const d = await this.repo.get(t.dependsOnId); if (d.status !== 'done') throw rule(`لازم "${d.title}" تخلص الأول`); }
      if (t.requestId) { const [r] = await this.db.select({ title: purchaseRequests.title, status: purchaseRequests.status }).from(purchaseRequests).where(eq(purchaseRequests.id, t.requestId)); if (r && r.status !== 'done') throw rule(`المهمة مستنية الشراء "${r.title}" يوصل`); }
    }
    if (status === 'done' || status === 'review') {
      if (t.needsPhoto) { const [f] = await this.db.select({ id: files.id }).from(files).where(and(eq(files.entity, 'task'), eq(files.entityId, id), eq(files.ready, true))).limit(1); if (!f) throw rule('المهمة دي محتاجة صورة قبل ما تتقفل'); }
      next = t.needsReview && !boss ? 'review' : status;
    }
    await this.repo.set(id, { status: next, problem: next === 'blocked' ? note : null, doneById: next === 'done' ? me.id : null, doneAt: next === 'done' ? new Date() : null });
    if (next !== t.status) await this.notify.log(t.eventId, me.id, `${t.title}: ${TASK_STATUS[next]}${next === 'blocked' ? ` (${note})` : ''}`);
    if (next === 'done' && t.status !== 'done') await this.wakeNext(t);
    this.notify.changed(t.eventId);
    return { status: next };
  }
  /** أول ما مهمة تخلص، اللي عليه الدور يوصله إيميل */
  private async wakeNext(t: typeof tasks.$inferSelect) {
    const next = await this.db.select({ title: tasks.title, email: users.email }).from(tasks).innerJoin(users, eq(users.id, tasks.assigneeId)).where(and(eq(tasks.dependsOnId, t.id), ne(tasks.status, 'done')));
    for (const n of next) await this.notify.mail(n.email, `دورك: ${n.title}`, { lines: [`"${t.title}" خلصت، وتقدر تبدأ.`], button: 'افتح مهامي', path: '/' });
  }
  async remove(id: number) { const t = await this.repo.get(id); await this.repo.del(id); this.notify.changed(t.eventId); }
  comments(taskId: number) { return this.db.select({ id: comments.id, body: comments.body, at: comments.createdAt, user: users.name }).from(comments).innerJoin(users, eq(users.id, comments.userId)).where(eq(comments.taskId, taskId)).orderBy(asc(comments.id)); }
  async comment(me: Me, taskId: number, body: unknown) { const t = await this.repo.get(taskId); await this.db.insert(comments).values({ taskId, userId: me.id, body: CommentIn.parse(body).body }); this.notify.changed(t.eventId); }
}

export function taskRoutes(app: FastifyInstance, s: TaskService) {
  const team = { preHandler: allow('team') }, manage = { preHandler: allow('manage') };
  app.get('/tasks/mine', team, async (req) => s.mine(req.me));
  app.get('/events/:id/tasks', team, async (req) => s.byEvent(pid(req)));
  app.post('/events/:id/tasks', team, async (req) => ({ id: await s.create(req.me, pid(req), req.body) }));
  app.patch('/tasks/:id', team, async (req) => { await s.update(req.me, pid(req), req.body); return { ok: true }; });
  app.post('/tasks/:id/status', team, async (req) => s.status(req.me, pid(req), req.body));
  app.delete('/tasks/:id', manage, async (req) => { await s.remove(pid(req)); return { ok: true }; });
  app.get('/tasks/:id/comments', team, async (req) => s.comments(pid(req)));
  app.post('/tasks/:id/comments', team, async (req) => { await s.comment(req.me, pid(req), req.body); return { ok: true }; });
}
