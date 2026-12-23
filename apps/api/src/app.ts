import { existsSync } from 'node:fs';
import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import jwt from '@fastify/jwt';
import rateLimit from '@fastify/rate-limit';
import helmet from '@fastify/helmet';
import compress from '@fastify/compress';
import statics from '@fastify/static';
import type { Db } from './db/client.ts';
import type { Bus, Hasher, Storage } from './core/ports.ts';
import { AppError } from './core/errors.ts';
import { errorHandler } from './core/http.ts';
import { Notify } from './modules/notify.ts';
import { AuthService, authRoutes } from './modules/auth.ts';
import { EventService, eventRoutes } from './modules/events.ts';
import { TaskService, taskRoutes } from './modules/tasks.ts';
import { FileService, fileRoutes } from './modules/files.ts';
import { DesignService, JobService, workRoutes } from './modules/work.ts';
import { StockService, stockRoutes } from './modules/stock.ts';
import { FinanceService, PartyService, financeRoutes } from './modules/finance.ts';
import { streamRoutes } from './modules/stream.ts';
import { PurchaseService, purchaseRoutes } from './modules/purchases.ts';
import { HrService, hrRoutes } from './modules/hr.ts';
import { ClientService, ReportService, auditHook, officeRoutes } from './modules/office.ts';
import { PlanService, PortalService, clientRoutes } from './modules/client.ts';
import { TemplateService, templateRoutes } from './modules/templates.ts';
import { DashboardService, dashboardRoutes } from './modules/dashboard.ts';

declare module 'fastify' { interface FastifyContextConfig { open?: boolean } }
export type Deps = { db: Db; storage: Storage; bus: Bus; hasher: Hasher; jwtSecret: string; appUrl: string; secure: boolean; trustProxy?: boolean; webDir?: string; storageOrigin?: string; logger?: boolean };

/** المكان الوحيد اللي بيركّب الخدمات على بعض */
export async function buildApp(d: Deps) {
  const app = Fastify({ logger: d.logger ? { level: 'warn' } : false, trustProxy: d.trustProxy ?? false, bodyLimit: 256 * 1024 });
  errorHandler(app);
  const self = ["'self'"], store = d.storageOrigin ? [d.storageOrigin] : [];
  await app.register(helmet, { contentSecurityPolicy: { directives: { defaultSrc: self, imgSrc: ["'self'", 'blob:', 'data:', ...store], mediaSrc: ["'self'", 'blob:', ...store], connectSrc: ["'self'", ...store], styleSrc: ["'self'", "'unsafe-inline'"], upgradeInsecureRequests: d.secure ? [] : null } }, hsts: d.secure });
  await app.register(compress, { global: true, threshold: 1024, encodings: ['br', 'gzip'] });
  await app.register(cookie);
  await app.register(jwt, { secret: d.jwtSecret, cookie: { cookieName: 'sid', signed: false } });
  await app.register(rateLimit, { max: 600, timeWindow: '1 minute' });

  const notify = new Notify(d.db, d.bus, d.appUrl), auth = new AuthService(d.db, d.hasher), jobs = new JobService(d.db, notify), files = new FileService(d.db, d.storage, notify);
  await app.register(async (api) => {
    api.addHook('onRequest', async (req) => {
      if (req.routeOptions.config.open) return;
      const t = await req.jwtVerify<{ uid: number; v: number }>().catch(() => null), me = t && (await auth.check(t.uid, t.v));
      if (!me) throw new AppError(401, 'سجّل دخولك الأول');
      req.me = me;
    });
    api.addHook('onResponse', auditHook(d.db));
    api.get('/health', { config: { open: true } }, async () => ({ ok: true }));
    authRoutes(api, auth, d.secure);
    const eventsSvc = new EventService(d.db, notify), stockSvc = new StockService(d.db, notify);
    eventRoutes(api, eventsSvc, notify);
    taskRoutes(api, new TaskService(d.db, notify));
    fileRoutes(api, files, d.storage);
    const designs = new DesignService(d.db, notify, jobs);
    workRoutes(api, designs, jobs);
    stockRoutes(api, stockSvc, notify);
    const tpl = new TemplateService(d.db, notify, stockSvc, eventsSvc); await tpl.starters();
    templateRoutes(api, tpl);
    const finance = new FinanceService(d.db, notify);
    financeRoutes(api, new PartyService(d.db, notify), finance, notify);
    const sales = new ClientService(d.db, notify), plans = new PlanService(d.db, notify);
    officeRoutes(api, d.db, sales, new ReportService(d.db, finance));
    dashboardRoutes(api, new DashboardService(d.db, finance));
    clientRoutes(api, new PortalService(d.db, notify, designs, sales, plans), plans, d.storage);
    purchaseRoutes(api, new PurchaseService(d.db, notify));
    hrRoutes(api, new HrService(d.db, notify));
    streamRoutes(api, d.bus);
  }, { prefix: '/api' });

  const web = d.webDir && existsSync(d.webDir) ? d.webDir : null;
  if (web) await app.register(statics, { root: web, cacheControl: false, setHeaders: (r, p) => void r.header('cache-control', p.includes('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache') });
  app.setNotFoundHandler((req, reply) => (web && req.method === 'GET' && !req.url.startsWith('/api') ? reply.sendFile('index.html') : reply.status(404).send({ message: 'مش موجود' })));
  return { app, jobs, files };
}
