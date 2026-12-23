import type { FastifyInstance } from 'fastify';
import { and, asc, desc, eq, gt, inArray, isNull, lt, notInArray, sql } from 'drizzle-orm';
import { DecisionIn, DesignIn, JobIn, JobPatch, MessageIn, ReviewIn, VersionIn, can, type Me } from '@mostiic/shared';
import type { Db } from '../db/client.ts';
import { designs, events, files, jobs, messages, parties, users, versions } from '../db/schema.ts';
import { Crud } from '../core/crud.ts';
import { AppError, forbidden, notFound, rule } from '../core/errors.ts';
import { allow, pid } from '../core/http.ts';
import type { Notify } from './notify.ts';

const day = (d: Date) => new Intl.DateTimeFormat('ar-EG-u-nu-latn', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Africa/Cairo' }).format(d);

/** التصميمات ونسخها وموافقة العميل */
export class DesignService {
  readonly repo; readonly vers;
  constructor(private db: Db, private notify: Notify, private jobsSvc: JobService) { this.repo = new Crud(db, designs); this.vers = new Crud(db, versions); }
  async list(eventId: number) {
    const ds = await this.repo.list(eq(designs.eventId, eventId), asc(designs.id));
    const vs = ds.length ? await this.db.select({ v: versions, mime: files.mime, name: files.name }).from(versions).innerJoin(files, eq(files.id, versions.fileId)).where(inArray(versions.designId, ds.map((d) => d.id))).orderBy(desc(versions.no)) : [];
    return ds.map((d) => ({ ...d, versions: vs.filter((x) => x.v.designId === d.id).map((x) => ({ ...x.v, mime: x.mime, fileName: x.name })) }));
  }
  async create(eventId: number, body: unknown) { const id = await this.repo.add({ ...DesignIn.parse(body), eventId }); this.notify.changed(eventId); return id; }
  async addVersion(me: Me, designId: number, body: unknown) {
    const v = VersionIn.parse(body), d = await this.repo.get(designId);
    const [f] = await this.db.select().from(files).where(eq(files.id, v.fileId));
    if (!f?.ready || f.entity !== 'design' || f.entityId !== designId) throw new AppError(400, 'ارفع ملف التصميم الأول');
    this.db.transaction((tx) => {
      const m = tx.select({ n: sql<number>`coalesce(max(${versions.no}), 0)` }).from(versions).where(eq(versions.designId, designId)).get();
      tx.insert(versions).values({ ...v, designId, no: Number(m!.n) + 1 }).run();
    }, { behavior: 'immediate' });
    await this.notify.log(d.eventId, me.id, `رفع نسخة جديدة من تصميم ${d.title}`); this.notify.changed(d.eventId);
  }
  async decide(me: Me | null, versionId: number, body: unknown) {
    const b = DecisionIn.parse(body), v = await this.vers.get(versionId), d = await this.repo.get(v.designId);
    if (v.status !== 'pending') throw rule('النسخة دي اتاخد فيها قرار قبل كده. ارفع نسخة جديدة');
    const [newer] = await this.db.select({ id: versions.id }).from(versions).where(and(eq(versions.designId, d.id), gt(versions.no, v.no))).limit(1);
    if (newer) throw rule('في نسخة أحدث من دي');
    await this.vers.set(versionId, { status: b.approved ? 'approved' : 'rejected', clientName: b.clientName, decisionNote: b.note, decidedAt: new Date() });
    await this.notify.log(d.eventId, me?.id ?? null, `${b.clientName} ${b.approved ? 'وافق على' : 'طلب تعديل في'} تصميم ${d.title} نسخة ${v.no}`);
    if (b.approved) await this.jobsSvc.moveToVersion(d.id, versionId);
    this.notify.changed(d.eventId);
  }
}

/** شغل الورش: من إرسال التصميم لحد ما تقول مطابق */
export class JobService {
  readonly repo;
  constructor(private db: Db, private notify: Notify) { this.repo = new Crud(db, jobs); }

  private async rows(where: ReturnType<typeof and>) {
    const js = await this.db.select({ j: jobs, party: parties.name, phone: parties.phone, designFile: versions.fileId, designMime: files.mime, versionNo: versions.no }).from(jobs).innerJoin(parties, eq(parties.id, jobs.partyId)).innerJoin(versions, eq(versions.id, jobs.versionId)).innerJoin(files, eq(files.id, versions.fileId)).where(where).orderBy(asc(jobs.dueAt)).limit(500);
    const ids = js.map((x) => x.j.id);
    const [ph, ms] = ids.length ? await Promise.all([
      this.db.select({ id: files.id, jobId: files.entityId, at: files.createdAt }).from(files).where(and(eq(files.entity, 'job'), inArray(files.entityId, ids), eq(files.kind, 'photo'), eq(files.ready, true))).orderBy(desc(files.id)),
      this.db.select({ id: messages.id, jobId: messages.jobId, body: messages.body, fileId: messages.fileId, at: messages.createdAt, user: users.name, role: users.role }).from(messages).innerJoin(users, eq(users.id, messages.userId)).where(inArray(messages.jobId, ids)).orderBy(asc(messages.id)),
    ]) : [[], []];
    return js.map((x) => ({ ...x.j, party: x.party, phone: x.phone, designFile: x.designFile, designMime: x.designMime, versionNo: x.versionNo, photos: ph.filter((p) => p.jobId === x.j.id), messages: ms.filter((m) => m.jobId === x.j.id) }));
  }
  async byEvent(me: Me, eventId: number) {
    const r = await this.rows(eq(jobs.eventId, eventId));
    return can(me.role, 'money') ? r : r.map(({ price: _p, ...j }) => j);
  }
  /** الورشة تشوف شغلها بس، من غير اسم العميل ولا الإيفنت ولا السعر ولا أسماء الفريق */
  async portal(me: Me) {
    const r = await this.rows(and(eq(jobs.partyId, me.partyId ?? 0), sql`(${jobs.status} <> 'delivered' or ${jobs.deliveredAt} > ${Date.now() - 14 * 864e5})`));
    return r.map((j) => ({ id: j.id, title: j.title, dims: j.dims, qty: j.qty, dueAt: j.dueAt, notes: j.notes, status: j.status, reviewNote: j.reviewNote, designFile: j.designFile, designMime: j.designMime, versionNo: j.versionNo, photos: j.photos, messages: j.messages.map((m) => ({ id: m.id, body: m.body, fileId: m.fileId, at: m.at, mine: m.role === 'workshop' })) }));
  }
  async create(me: Me, eventId: number, body: unknown) {
    const v = JobIn.parse(body);
    if (!can(me.role, 'money')) delete v.price;
    const [d] = await this.db.select().from(designs).where(and(eq(designs.id, v.designId), eq(designs.eventId, eventId)));
    if (!d) throw notFound('التصميم');
    const [ver] = await this.db.select().from(versions).where(and(eq(versions.designId, d.id), eq(versions.status, 'approved'))).orderBy(desc(versions.no)).limit(1);
    if (!ver) throw rule('العميل لسه ماوافقش على التصميم ده، فمش هينفع يتبعت لورشة');
    const [p] = await this.db.select().from(parties).where(eq(parties.id, v.partyId));
    if (p?.type !== 'workshop') throw new AppError(400, 'اختار ورشة');
    const id = await this.repo.add({ ...v, eventId, versionId: ver.id, sentAt: new Date() });
    await this.notify.log(eventId, me.id, `بعت ${v.title} لـ${p.name}`);
    await this.tell(v.partyId, `شغلانة جديدة: ${v.title}`, [v.dims ? `المقاسات: ${v.dims}` : '', `الكمية: ${v.qty}`, `التسليم: ${day(v.dueAt)}`, v.notes ?? ''], 'افتح الشغلانة', id);
    this.notify.changed(eventId, 'finance'); return id;
  }
  private async tell(partyId: number, subject: string, lines: string[], button: string, jobId: number) {
    for (const e of await this.notify.partyEmails(partyId)) await this.notify.mail(e, subject, { lines, button, path: `/#job-${jobId}` });
    this.notify.portal(partyId);
  }
  /** تصميم جديد اتوافق عليه: كل شغلانة لسه مفتوحة تتحوّل له، والورشة لازم تستلمه من جديد */
  async moveToVersion(designId: number, versionId: number) {
    const open = await this.repo.list(and(eq(jobs.designId, designId), notInArray(jobs.status, ['approved', 'delivered'])));
    for (const j of open) {
      await this.repo.set(j.id, { versionId, status: 'sent', sentAt: new Date(), seenAt: null, submittedAt: null, reviewNote: 'التصميم اتغيّر. اشتغل على النسخة الجديدة بس' });
      await this.tell(j.partyId, `التصميم اتغيّر: ${j.title}`, ['وقف الشغل على التصميم القديم، وافتح النسخة الجديدة.'], 'شوف التصميم الجديد', j.id);
    }
  }
  async update(me: Me, id: number, body: unknown) {
    const v = JobPatch.parse(body), j = await this.repo.get(id);
    if (!can(me.role, 'manage')) { await this.repo.set(id, { price: v.price }); this.notify.changed(j.eventId, 'finance'); return; }
    if (!can(me.role, 'money')) delete v.price;
    const spec = (['dims', 'qty', 'notes', 'dueAt', 'title'] as const).some((k) => v[k] !== undefined && String(v[k]) !== String(j[k]));
    if (spec && ['approved', 'delivered'].includes(j.status)) throw rule('الشغلانة اتقفلت. لو في تعديل اعمل شغلانة جديدة');
    await this.repo.set(id, v);
    if (spec) await this.tell(j.partyId, `تعديل في: ${v.title ?? j.title}`, [`المقاسات: ${v.dims ?? j.dims ?? '-'}`, `الكمية: ${v.qty ?? j.qty}`, `التسليم: ${day(v.dueAt ?? j.dueAt)}`], 'افتح الشغلانة', id);
    this.notify.changed(j.eventId, 'finance');
  }
  private async own(me: Me, id: number) { const j = await this.repo.get(id); if (j.partyId !== me.partyId) throw notFound('الشغلانة'); return j; }
  async seen(me: Me, id: number) {
    const j = await this.own(me, id); if (j.status !== 'sent') return;
    await this.repo.set(id, { status: 'seen', seenAt: new Date() }); await this.notify.log(j.eventId, me.id, `استلم تصميم ${j.title}`);
    this.notify.changed(j.eventId); this.notify.portal(j.partyId);
  }
  async submit(me: Me, id: number) {
    const j = await this.own(me, id);
    if (!['sent', 'seen', 'rework'].includes(j.status)) throw rule('الشغل ده اتبعت قبل كده');
    // لازم صورة جديدة بعد آخر مرة اتبعت فيها، عشان مايبعتش نفس الصورة القديمة
    const since = j.submittedAt ?? j.sentAt;
    const [f] = await this.db.select({ id: files.id }).from(files).where(and(eq(files.entity, 'job'), eq(files.entityId, id), eq(files.kind, 'photo'), eq(files.ready, true), gt(files.createdAt, since))).limit(1);
    if (!f) throw rule('صوّر الشغل الأول');
    await this.repo.set(id, { status: 'submitted', submittedAt: new Date(), seenAt: j.seenAt ?? new Date(), reviewNote: null });
    await this.notify.log(j.eventId, me.id, `بعت صور ${j.title} ومستني الموافقة`);
    const [m] = await this.db.select({ email: users.email }).from(events).innerJoin(users, eq(users.id, events.managerId)).where(eq(events.id, j.eventId));
    await this.notify.mail(m?.email, `مستني موافقتك: ${j.title}`, { lines: [`${me.name} رفع صور الشغل.`], button: 'قارن بالتصميم', path: `/events/${j.eventId}/jobs` });
    this.notify.changed(j.eventId, 'review'); this.notify.portal(j.partyId);
  }
  async review(me: Me, id: number, body: unknown) {
    const b = ReviewIn.parse(body), j = await this.repo.get(id);
    if (j.status !== 'submitted') throw rule('الورشة لسه مابعتتش صور جديدة');
    await this.repo.set(id, b.ok ? { status: 'approved', approvedAt: new Date(), reviewNote: b.note } : { status: 'rework', reviewNote: b.note });
    await this.notify.log(j.eventId, me.id, b.ok ? `${j.title} مطابق للتصميم` : `رجّع ${j.title} للتعديل`);
    if (b.ok) this.notify.portal(j.partyId); else await this.tell(j.partyId, `محتاج تعديل: ${j.title}`, [b.note ?? ''], 'شوف المطلوب', id);
    this.notify.changed(j.eventId, 'review', 'finance');
  }
  async deliver(me: Me, id: number) {
    const j = await this.repo.get(id); if (j.status !== 'approved') throw rule('لازم توافق على الشغل الأول');
    await this.repo.set(id, { status: 'delivered', deliveredAt: new Date() }); await this.notify.log(j.eventId, me.id, `${j.title} وصل`);
    this.notify.changed(j.eventId); this.notify.portal(j.partyId);
  }
  async message(me: Me, id: number, body: unknown) {
    const m = MessageIn.parse(body), j = me.role === 'workshop' ? await this.own(me, id) : await this.repo.get(id);
    if (m.fileId) { const [f] = await this.db.select().from(files).where(eq(files.id, m.fileId)); if (!f?.ready || f.entity !== 'job' || f.entityId !== id || f.userId !== me.id) throw new AppError(400, 'التسجيل مااترفعش'); }
    await this.db.insert(messages).values({ jobId: id, userId: me.id, body: m.body, fileId: m.fileId });
    this.notify.changed(j.eventId); this.notify.portal(j.partyId);
  }
  /** كل اللي مستني موافقة، من كل الإيفنتات */
  async waiting() { return this.db.select({ id: jobs.id, title: jobs.title, eventId: jobs.eventId, event: events.title, party: parties.name, at: jobs.submittedAt }).from(jobs).innerJoin(events, eq(events.id, jobs.eventId)).innerJoin(parties, eq(parties.id, jobs.partyId)).where(eq(jobs.status, 'submitted')).orderBy(asc(jobs.submittedAt)).limit(100); }
  /** تذكير واحد قبل ميعاد التسليم بيوم */
  async remind() {
    const rows = await this.repo.list(and(inArray(jobs.status, ['sent', 'seen', 'rework']), isNull(jobs.remindedAt), lt(jobs.dueAt, new Date(Date.now() + 864e5)), gt(jobs.dueAt, new Date())));
    for (const j of rows) { await this.repo.set(j.id, { remindedAt: new Date() }); await this.tell(j.partyId, `الميعاد قرّب: ${j.title}`, [`التسليم: ${day(j.dueAt)}`], 'افتح الشغلانة', j.id); }
  }
}

export function workRoutes(app: FastifyInstance, d: DesignService, j: JobService) {
  const team = { preHandler: allow('team') }, manage = { preHandler: allow('manage') }, shop = { preHandler: allow('workshop') };
  const ok = { ok: true };
  app.get('/events/:id/designs', team, async (req) => d.list(pid(req)));
  app.post('/events/:id/designs', team, async (req) => ({ id: await d.create(pid(req), req.body) }));
  app.post('/designs/:id/versions', team, async (req) => { await d.addVersion(req.me, pid(req), req.body); return ok; });
  app.post('/versions/:id/decision', manage, async (req) => { await d.decide(req.me, pid(req), req.body); return ok; });

  app.get('/events/:id/jobs', team, async (req) => j.byEvent(req.me, pid(req)));
  app.get('/jobs/waiting', manage, async () => j.waiting());
  app.post('/events/:id/jobs', manage, async (req) => ({ id: await j.create(req.me, pid(req), req.body) }));
  app.patch('/jobs/:id', { preHandler: async (req) => { if (!can(req.me.role, 'manage') && !can(req.me.role, 'money')) throw forbidden(); } }, async (req) => { await j.update(req.me, pid(req), req.body); return ok; });
  app.post('/jobs/:id/review', manage, async (req) => { await j.review(req.me, pid(req), req.body); return ok; });
  app.post('/jobs/:id/deliver', team, async (req) => { await j.deliver(req.me, pid(req)); return ok; });
  app.post('/jobs/:id/messages', async (req) => { await j.message(req.me, pid(req), req.body); return ok; });

  app.get('/portal/jobs', shop, async (req) => j.portal(req.me));
  app.post('/portal/jobs/:id/seen', shop, async (req) => { await j.seen(req.me, pid(req)); return ok; });
  app.post('/portal/jobs/:id/submit', shop, async (req) => { await j.submit(req.me, pid(req)); return ok; });
}
