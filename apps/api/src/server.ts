import { fileURLToPath } from 'node:url';
import { env } from './core/env.ts';
import { connect } from './db/client.ts';
import { backup } from './db/backup.ts';
import { migrateDb } from './db/migrate-db.ts';
import { seed } from './db/seed.ts';
import { MemoryBus, ScryptHasher, SmtpMailer, openStorage } from './adapters/index.ts';
import { buildApp } from './app.ts';
import { OutboxWorker } from './modules/notify.ts';

const { db, raw, close } = connect(env.DATABASE_FILE);
const { storage, origin } = openStorage(env), hasher = new ScryptHasher();
if (!origin) console.warn('R2 مش متظبط: الملفات بتتخزن على الجهاز في ' + env.UPLOAD_DIR);

// أول تشغيل بيجهّز نفسه: الجداول، ويوزر الإدارة، والداتا التجريبية
migrateDb(db, raw);
await seed(db, storage, hasher).catch((e) => console.error('الداتا التجريبية ماكملتش، والسيستم شغال عادي:', e));

const { app, jobs, files } = await buildApp({
  db, storage, bus: new MemoryBus(), hasher, jwtSecret: env.JWT_SECRET, appUrl: env.APP_URL,
  secure: env.APP_URL.startsWith('https://'), trustProxy: env.TRUST_PROXY === '1', webDir: fileURLToPath(new URL('../../web/dist', import.meta.url)), storageOrigin: origin, logger: true,
});

const err = (e: unknown) => app.log.error(e), timers: NodeJS.Timeout[] = [];
if (env.SMTP_URL) { const w = new OutboxWorker(db, new SmtpMailer(env.SMTP_URL, env.MAIL_FROM), err); timers.push(setInterval(() => void w.tick().catch(err), 4000)); }
else console.warn('SMTP_URL فاضي: الإيميلات بتستنى في الطابور ومش بتتبعت');
const chores = () => { raw.pragma('optimize'); void backup(raw, env.DATABASE_FILE).catch(err); void jobs.remind().catch(err); void files.sweep().catch(err); };
chores(); timers.push(setInterval(chores, 30 * 60_000));

await app.listen({ port: env.PORT, host: env.HOST });
console.log(`السيرفر شغال على http://localhost:${env.PORT}`);
for (const s of ['SIGINT', 'SIGTERM'] as const) process.once(s, async () => { timers.forEach(clearInterval); setTimeout(() => process.exit(0), 3000).unref(); app.server.closeAllConnections(); await app.close(); close(); process.exit(0); });
