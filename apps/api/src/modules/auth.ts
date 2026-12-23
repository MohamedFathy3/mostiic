import type { FastifyInstance } from 'fastify';
import { asc, eq, sql } from 'drizzle-orm';
import { LoginIn, UserIn, UserPatch, can, type Me } from '@mostiic/shared';
import type { Db } from '../db/client.ts';
import { users } from '../db/schema.ts';
import type { Hasher } from '../core/ports.ts';
import { AppError, forbidden, notFound, rule } from '../core/errors.ts';
import { allow, pid } from '../core/http.ts';

type Row = typeof users.$inferSelect;
const pub = ({ id, name, username, email, role, partyId, active }: Row) => ({ id, name, username, email, role, partyId, active });

export class AuthService {
  private cache = new Map<number, { at: number; row: Row }>();
  private fails = new Map<string, { n: number; until: number }>();
  private dummy: Promise<string>;
  constructor(private db: Db, private hasher: Hasher) { this.dummy = hasher.hash('dummy'); }

  async login(username: string, password: string) {
    const key = username.trim().toLowerCase(), f = this.fails.get(key);
    if (f && f.n >= 5 && f.until > Date.now()) throw new AppError(429, 'محاولات غلط كتير. استنى 15 دقيقة أو كلّم الإدارة تغيّرلك الرقم');
    const [u] = await this.db.select().from(users).where(eq(users.username, key)).limit(1);
    const ok = await this.hasher.verify(password, u?.passwordHash ?? (await this.dummy));
    if (!u || !u.active || !ok) {
      if (this.fails.size > 10_000) this.fails.clear();
      this.fails.set(key, { n: (f && f.until > Date.now() ? f.n : 0) + 1, until: Date.now() + 15 * 60_000 });
      throw new AppError(401, 'اسم المستخدم أو الرقم السري غلط');
    }
    this.fails.delete(key);
    return u;
  }
  /** اليوزر بيتقري من الذاكرة لمدة 30 ثانية بدل ما كل طلب يروح لقاعدة البيانات */
  async check(uid: number, version: number): Promise<Me | null> {
    let c = this.cache.get(uid);
    if (!c || c.at < Date.now() - 30_000) {
      const [row] = await this.db.select().from(users).where(eq(users.id, uid)).limit(1);
      if (!row) return null;
      this.cache.set(uid, (c = { at: Date.now(), row }));
    }
    const u = c.row;
    return u.active && u.tokenVersion === version ? { id: u.id, name: u.name, username: u.username, role: u.role, partyId: u.partyId } : null;
  }
  async list() { return (await this.db.select().from(users).orderBy(asc(users.name))).map(pub); }
  async create(me: Me, body: unknown) {
    const { password, ...u } = UserIn.parse(body);
    if (me.role !== 'admin' && u.role !== 'workshop') throw forbidden();
    const r = await this.db.insert(users).values({ ...u, partyId: u.role === 'workshop' ? u.partyId : null, passwordHash: await this.hasher.hash(password) });
    return Number(r.lastInsertRowid);
  }
  async update(me: Me, id: number, body: unknown) {
    const { password, ...patch } = UserPatch.parse(body);
    const [cur] = await this.db.select().from(users).where(eq(users.id, id));
    if (!cur) throw notFound('اليوزر');
    if (me.role !== 'admin' && (cur.role !== 'workshop' || (patch.role && patch.role !== 'workshop'))) throw forbidden();
    if (id === me.id && (patch.active === false || (patch.role && patch.role !== me.role))) throw rule('مش هينفع تقفل حسابك أو تغيّر دورك بنفسك');
    const role = patch.role ?? cur.role;
    if (password && role !== 'workshop' && password.length < 8) throw new AppError(400, 'لغير الورش: 8 حروف على الأقل');
    if (role === 'workshop' && !(patch.partyId ?? cur.partyId)) throw new AppError(400, 'اختار الورشة');
    if (role !== 'workshop') patch.partyId = null;
    await this.db.update(users).set({ ...patch, ...(password ? { passwordHash: await this.hasher.hash(password) } : {}), ...(password || patch.active === false ? { tokenVersion: sql`${users.tokenVersion} + 1` } : {}) }).where(eq(users.id, id));
    this.cache.delete(id);
    if (cur.username) this.fails.delete(cur.username);
  }
}

export function authRoutes(app: FastifyInstance, s: AuthService, secure: boolean) {
  const cookie = { path: '/', httpOnly: true, sameSite: 'lax', secure, maxAge: 60 * 60 * 24 * 60 } as const;
  app.post('/auth/login', { config: { open: true, rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (req, reply) => {
    const b = LoginIn.parse(req.body), u = await s.login(b.username, b.password);
    reply.setCookie('sid', app.jwt.sign({ uid: u.id, v: u.tokenVersion }, { expiresIn: '60d' }), cookie);
    return { id: u.id, name: u.name, username: u.username, role: u.role, partyId: u.partyId } satisfies Me;
  });
  app.post('/auth/logout', { config: { open: true } }, async (_, reply) => { reply.clearCookie('sid', { path: '/' }); return { ok: true }; });
  app.get('/auth/me', async (req) => req.me);
  // الفريق محتاج أسماء بعض عشان يوزّع المهام. الإيميلات وحسابات الورش للإدارة ومديري الفعاليات
  app.get('/users', { preHandler: allow('team') }, async (req) => {
    const all = await s.list();
    return can(req.me.role, 'manage') ? all : all.filter((u) => u.role !== 'workshop').map((u) => ({ id: u.id, name: u.name, role: u.role, active: u.active }));
  });
  app.post('/users', { preHandler: allow('manage') }, async (req) => ({ id: await s.create(req.me, req.body) }));
  app.patch('/users/:id', { preHandler: allow('manage') }, async (req) => { await s.update(req.me, pid(req), req.body); return { ok: true }; });
}
