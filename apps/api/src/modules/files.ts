import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { and, desc, eq, inArray, lt, sql, type SQL } from 'drizzle-orm';
import { FileIn, MONEY_KINDS, can, type Me } from '@mostiic/shared';
import type { Db } from '../db/client.ts';
import { employees, poInvoices, purchaseOrders, purchaseRequests, quotes, designs, events, expenses, files, jobs, messages, payments, stock, tasks, users, versions } from '../db/schema.ts';
import { Crud } from '../core/crud.ts';
import { AppError, forbidden, notFound, rule } from '../core/errors.ts';
import { allow, pid } from '../core/http.ts';
import type { Storage } from '../core/ports.ts';
import type { Notify } from './notify.ts';

type File = typeof files.$inferSelect;
const isMoney = (f: { kind: string; entity: string }) => MONEY_KINDS.includes(f.kind) || f.entity === 'payment' || f.entity === 'expense';
const BUY = new Set(['request', 'quote', 'po', 'invoice']);
/** ورق الفلوس للإدارة والمحاسب، وورق المشتريات للمشتريات، وملف الموظف لشؤون العاملين. وكل واحد يشوف اللي رفعه */
const visible = (me: Me, f: { kind: string; entity: string; userId: number }) => f.userId === me.id || (f.entity === 'employee' ? can(me.role, 'hr') : !isMoney(f) || can(me.role, 'money') || (BUY.has(f.entity) && can(me.role, 'buy')));

export class FileService {
  readonly repo;
  constructor(private db: Db, private storage: Storage, private notify: Notify) { this.repo = new Crud(db, files); }

  /** الإيفنت بيتحدد من الحاجة نفسها، مش من كلام المتصفح */
  private async eventOf(me: Me, entity: File['entity'], id: number): Promise<number | null> {
    const T = { event: events, task: tasks, design: designs, job: jobs, stock, expense: expenses, payment: payments, request: purchaseRequests, quote: quotes, po: purchaseOrders, invoice: poInvoices, employee: employees }[entity];
    const [r] = (await this.db.select().from(T).where(eq(T.id, id)).limit(1)) as { id: number; eventId?: number; originEventId?: number | null; partyId?: number; custodyUserId?: number | null }[];
    if (!r) throw notFound();
    if (me.role === 'workshop' && (entity !== 'job' || r.partyId !== me.partyId)) throw forbidden();
    if (entity === 'expense' && !can(me.role, 'money') && r.custodyUserId !== me.id) throw forbidden();
    if (BUY.has(entity) && entity !== 'request' && !can(me.role, 'buy')) throw forbidden();
    if (entity === 'employee' && !can(me.role, 'hr')) throw forbidden();
    return entity === 'event' ? r.id : entity === 'stock' ? (r.originEventId ?? null) : (r.eventId ?? null);
  }
  async start(me: Me, body: unknown) {
    const v = FileIn.parse(body), eventId = await this.eventOf(me, v.entity, v.entityId);
    if (me.role === 'workshop' && !['photo', 'voice'].includes(v.kind)) throw forbidden();
    if (isMoney(v) && v.entity !== 'expense' && !can(me.role, 'money') && !(BUY.has(v.entity) && can(me.role, 'buy')) && v.entity !== 'employee') throw forbidden();
    const ext = /\.([a-z0-9]{1,8})$/i.exec(v.name)?.[1]?.toLowerCase() ?? 'bin', key = `${eventId ?? 'store'}/${v.entity}/${randomUUID()}.${ext}`;
    const id = await this.repo.add({ ...v, eventId, key, userId: me.id });
    return { id, url: await this.storage.uploadUrl({ id, key, mime: v.mime }) };
  }
  async finish(me: Me, id: number) {
    const f = await this.repo.get(id);
    if (f.userId !== me.id) throw forbidden();
    if (f.ready) return f;
    const size = await this.storage.size(f.key);
    if (!size) throw rule('الملف مااترفعش كامل. جرّب تاني');
    if (size !== f.size) { await this.storage.remove(f.key); throw rule('حجم الملف اتغيّر وهو بيترفع. جرّب تاني'); }
    await this.repo.set(id, { ready: true });
    this.notify.changed(f.eventId, 'files');
    if (f.entity === 'job') { const [j] = await this.db.select({ p: jobs.partyId }).from(jobs).where(eq(jobs.id, f.entityId)); if (j) this.notify.portal(j.p); }
    return { ...f, ready: true };
  }
  async canRead(me: Me, f: File) {
    if (me.role === 'workshop') {
      if (f.entity === 'job') { const [j] = await this.db.select({ p: jobs.partyId }).from(jobs).where(eq(jobs.id, f.entityId)); return j?.p === me.partyId; }
      const [v] = await this.db.select({ id: jobs.id }).from(jobs).innerJoin(versions, eq(versions.id, jobs.versionId)).where(and(eq(versions.fileId, f.id), eq(jobs.partyId, me.partyId ?? 0))).limit(1);
      return !!v;
    }
    return visible(me, f);
  }
  async open(me: Me, id: number) {
    const f = await this.repo.get(id);
    if (!f.ready || !(await this.canRead(me, f))) throw notFound('الملف');
    return { f, url: await this.storage.readUrl(f) };
  }
  async list(me: Me, where: SQL | undefined) {
    const rows = await this.db.select({ f: files, user: users.name }).from(files).innerJoin(users, eq(users.id, files.userId)).where(and(eq(files.ready, true), where)).orderBy(desc(files.id)).limit(500);
    return rows.filter(({ f }) => visible(me, f)).map(({ f: { key: _k, ...f }, user }) => ({ ...f, user }));
  }
  async remove(me: Me, id: number) {
    const f = await this.repo.get(id);
    if (f.userId !== me.id && !can(me.role, 'manage') && !(isMoney(f) && can(me.role, 'money'))) throw forbidden();
    const [[v], [m], [j]] = await Promise.all([
      this.db.select({ id: versions.id }).from(versions).where(eq(versions.fileId, id)).limit(1),
      this.db.select({ id: messages.id }).from(messages).where(eq(messages.fileId, id)).limit(1),
      f.entity === 'job' ? this.db.select({ s: jobs.status }).from(jobs).where(eq(jobs.id, f.entityId)) : Promise.resolve([]),
    ]);
    if (v || m) throw rule('الملف ده جزء من سجل الشغل ومش هينفع يتمسح');
    if (j && ['approved', 'delivered'].includes(j.s)) throw rule('الشغلانة اتقفلت، وصورها بقت إثبات');
    await this.repo.del(id); await this.storage.remove(f.key).catch(() => {}); this.notify.changed(f.eventId, 'files');
  }
  async usage() { const [r] = await this.db.select({ bytes: sql<number>`coalesce(sum(${files.size}), 0)`, count: sql<number>`count(*)` }).from(files).where(eq(files.ready, true)); return { bytes: Number(r!.bytes), count: Number(r!.count) }; }
  /** الملفات اللي بدأت تترفع وماكملتش */
  async sweep() {
    const old = await this.db.select().from(files).where(and(eq(files.ready, false), lt(files.createdAt, new Date(Date.now() - 864e5)))).limit(200);
    for (const f of old) await this.storage.remove(f.key).catch(() => {});
    if (old.length) await this.db.delete(files).where(inArray(files.id, old.map((f) => f.id)));
  }
}

export function fileRoutes(app: FastifyInstance, s: FileService, storage: Storage) {
  const team = { preHandler: allow('team') };
  app.post('/files', async (req) => s.start(req.me, req.body));
  app.post('/files/:id/finish', async (req) => { const f = await s.finish(req.me, pid(req)); return { id: f.id }; });
  app.get('/files/:id', async (req, reply) => {
    const { f, url } = await s.open(req.me, pid(req));
    reply.header('cache-control', 'private, max-age=3000');
    if (url) return reply.redirect(url, 302);
    return reply.headers({ 'content-type': f.mime, 'content-length': f.size, 'x-content-type-options': 'nosniff', 'content-disposition': `inline; filename*=UTF-8''${encodeURIComponent(f.name)}` }).send(storage.read!(f.key));
  });
  app.get('/events/:id/files', team, async (req) => s.list(req.me, eq(files.eventId, pid(req))));
  app.get('/files/of/:entity/:id', team, async (req) => { const e = FileIn.shape.entity.parse((req.params as { entity: string }).entity); return s.list(req.me, and(eq(files.entity, e), eq(files.entityId, pid(req)))); });
  app.delete('/files/:id', async (req) => { await s.remove(req.me, pid(req)); return { ok: true }; });
  app.get('/storage', { preHandler: allow('manage') }, async () => s.usage());
  if (storage.write) app.register(async (sub) => {
    sub.removeAllContentTypeParsers();
    sub.addContentTypeParser('*', (_r, payload, done) => done(null, payload));
    sub.put('/files/:id/blob', { bodyLimit: 210 * 1024 * 1024 }, async (req) => {
      const f = await s.repo.get(pid(req));
      if (f.userId !== req.me.id || f.ready) throw forbidden();
      if (Number(req.headers['content-length']) !== f.size) throw new AppError(400, 'حجم الملف مش مطابق');
      await storage.write!(f.key, req.body as never); return { ok: true };
    });
  });
}
