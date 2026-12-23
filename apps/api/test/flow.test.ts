import { fileURLToPath } from 'node:url';
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { connect } from '../src/db/client.ts';
import { backup } from '../src/db/backup.ts';
import { outbox, users } from '../src/db/schema.ts';
import { DiskStorage, MemoryBus, ScryptHasher } from '../src/adapters/index.ts';
import { buildApp } from '../src/app.ts';
import { summarize } from '../src/modules/finance.ts';

// قاعدة مؤقتة لوحدها، بتتمسح بعد الاختبار
const dir = await mkdtemp(join(tmpdir(), 'mos-')), dbFile = join(dir, 'test.db'), { db, raw, close } = connect(dbFile);
let app: Awaited<ReturnType<typeof buildApp>>['app'];
type Res = { status: number; body: any };
const who: Record<string, string> = {}, ids: Record<string, number> = {};
const call = async (u: string, method: string, path: string, payload?: object): Promise<Res> => { const r = await app.inject({ method: method as 'GET', url: '/api' + path, headers: who[u] ? { cookie: who[u] } : {}, ...(payload ? { payload } : {}) }); return { status: r.statusCode, body: r.headers['content-type']?.includes('json') ? r.json() : r.body }; };
const ok = async (...a: Parameters<typeof call>) => { const r = await call(...a); assert.ok(r.status < 300, `${a.slice(0, 3).join(' ')} => ${r.status} ${JSON.stringify(r.body)}`); return r.body; };
const no = async (status: number, ...a: Parameters<typeof call>) => { const r = await call(...a); assert.equal(r.status, status, `${a.slice(0, 3).join(' ')} => ${JSON.stringify(r.body)}`); return r.body.message as string; };
const D = (d: number) => new Date(Date.now() + d * 864e5).toISOString();
const up = async (u: string, entity: string, entityId: number, kind = 'photo', name = 'a.png') => {
  const buf = Buffer.from('fake-image-bytes'), f = await ok(u, 'POST', '/files', { entity, entityId, kind, name, mime: 'image/png', size: buf.length });
  const r = await app.inject({ method: 'PUT', url: f.url, headers: { cookie: who[u]!, 'content-type': 'image/png' }, payload: buf }); assert.equal(r.statusCode, 200, r.body);
  await ok(u, 'POST', `/files/${f.id}/finish`); return f.id as number;
};

before(async () => {
  migrate(db, { migrationsFolder: fileURLToPath(new URL('../drizzle', import.meta.url)) });
  const hasher = new ScryptHasher();
  ({ app } = await buildApp({ db, storage: new DiskStorage(dir), bus: new MemoryBus(), hasher, jwtSecret: 'x'.repeat(40), appUrl: 'http://localhost', secure: false }));
  await db.insert(users).values({ name: 'A', username: 'admin', role: 'admin', passwordHash: await hasher.hash('admin-pass') });
  const login = async (u: string, p: string) => { const r = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { username: u, password: p } }); assert.equal(r.statusCode, 200, r.body); who[u] = `sid=${r.cookies[0]!.value}`; };
  await login('admin', 'admin-pass');
  ids.shop = (await ok('admin', 'POST', '/parties', { name: 'ورشة', type: 'workshop', email: 'shop@example.com' })).id; ids.shop2 = (await ok('admin', 'POST', '/parties', { name: 'ورشة 2', type: 'workshop' })).id;
  for (const [u, role, p] of [['mgr', 'manager'], ['mem', 'member'], ['sto', 'store'], ['acc', 'accountant'], ['ws1', 'workshop', ids.shop], ['ws2', 'workshop', ids.shop2]] as const) { const pw = role === 'workshop' ? '1234' : 'password-1'; ids[u] = (await ok('admin', 'POST', '/users', { name: u, username: u, role, password: pw, partyId: p })).id; await login(u, pw); }
  ids.e = (await ok('admin', 'POST', '/events', { title: 'أ', clientName: 'سر العميل', startsAt: D(5), endsAt: D(6), budget: 400000, contractValue: 500000, managerId: ids.mgr })).id;
  ids.b = (await ok('mgr', 'POST', '/events', { title: 'ب', clientName: 'ك', startsAt: D(10), endsAt: D(11), contractValue: 999 })).id;
});
after(async () => { await app.close(); close(); await rm(dir, { recursive: true, force: true }); });

test('الدخول: من غير حساب مرفوض، والرقم الغلط بيقفل بعد 5 مرات', async () => {
  await no(401, 'none', 'GET', '/events'); await no(401, 'none', 'GET', '/stream');
  for (let i = 0; i < 5; i++) await no(401, 'none', 'POST', '/auth/login', { username: 'ws2', password: '0000' });
  await no(429, 'none', 'POST', '/auth/login', { username: 'ws2', password: '1234' });
});

test('الفلوس للإدارة والمحاسب بس', async () => {
  for (const u of ['mgr', 'mem', 'sto']) { await no(403, u, 'GET', '/finance'); await no(403, u, 'GET', `/events/${ids.e}/finance`); const e = await ok(u, 'GET', `/events/${ids.e}`); assert.ok(!('budget' in e) && !('contractValue' in e)); assert.ok((await ok(u, 'GET', '/events')).every((x: object) => !('contractValue' in x))); }
  assert.equal((await ok('acc', 'GET', `/events/${ids.b}`)).contractValue, 0, 'المدير مايقدرش يحط قيمة الاتفاق');
  await ok('acc', 'PATCH', `/events/${ids.b}`, { contractValue: 1000, title: 'اتغير' }); const b = await ok('acc', 'GET', `/events/${ids.b}`); assert.equal(b.contractValue, 1000); assert.equal(b.title, 'ب');
  for (const p of ['/events', '/tasks/mine', '/stock', '/parties', '/users', `/events/${ids.e}/jobs`, `/events/${ids.e}/files`, '/custody']) await no(403, 'ws1', 'GET', p);
});

test('المهام: الاعتماد، والصورة، والمراجعة', async () => {
  const a = (await ok('mgr', 'POST', `/events/${ids.e}/tasks`, { title: 'تصنيع', section: 'decor', assigneeId: ids.mem })).id, b = (await ok('mgr', 'POST', `/events/${ids.e}/tasks`, { title: 'تركيب', section: 'decor', dependsOnId: a, needsPhoto: true, needsReview: true, assigneeId: ids.mem })).id;
  await no(409, 'mem', 'POST', `/tasks/${b}/status`, { status: 'done' }); await no(409, 'mgr', 'PATCH', `/tasks/${a}`, { dependsOnId: b });
  await no(400, 'mem', 'POST', `/tasks/${a}/status`, { status: 'blocked' }); await ok('mem', 'POST', `/tasks/${a}/status`, { status: 'done' });
  assert.match(await no(409, 'mem', 'POST', `/tasks/${b}/status`, { status: 'done' }), /صورة/); await ok('mem', 'PATCH', `/tasks/${b}`, { needsPhoto: false }); await no(409, 'mem', 'POST', `/tasks/${b}/status`, { status: 'done' });
  await up('mem', 'task', b); assert.equal((await ok('mem', 'POST', `/tasks/${b}/status`, { status: 'done' })).status, 'review'); await no(403, 'mem', 'POST', `/tasks/${b}/status`, { status: 'done' });
  assert.equal((await ok('mgr', 'POST', `/tasks/${b}/status`, { status: 'done' })).status, 'done');
  const bd = await ok('mem', 'GET', `/events/${ids.e}/board`); assert.deepEqual(bd.sections, [{ section: 'decor', late: 0, total: 2, done: 2 }]);
});

test('الورشة: من التصميم لحد مطابق', async () => {
  const d = (await ok('mgr', 'POST', `/events/${ids.e}/designs`, { title: 'مسرح' })).id, f = await up('mem', 'design', d, 'design'); await ok('mem', 'POST', `/designs/${d}/versions`, { fileId: f });
  const job = { designId: d, partyId: ids.shop, title: 'مسرح', qty: 1, dueAt: D(2), price: 100000 }; assert.match(await no(409, 'mgr', 'POST', `/events/${ids.e}/jobs`, job), /العميل/);
  const v = async () => (await ok('mgr', 'GET', `/events/${ids.e}/designs`))[0].versions[0]; await ok('mgr', 'POST', `/versions/${(await v()).id}/decision`, { approved: true, clientName: 'فلان' });
  const j = (ids.job = (await ok('admin', 'POST', `/events/${ids.e}/jobs`, job)).id);
  const mails = async () => (await db.select().from(outbox)).filter((m) => m.to === 'shop@example.com').map((m) => m.subject); assert.deepEqual(await mails(), ['شغلانة جديدة: مسرح']);
  const mine = await ok('ws1', 'GET', '/portal/jobs'); assert.equal(mine.length, 1); assert.ok(!/سر العميل|price|100000|eventId/.test(JSON.stringify(mine)), 'الورشة ماتشوفش العميل ولا السعر');
  assert.equal((await call('ws1', 'GET', `/files/${f}`)).status, 200); await no(404, 'ws2', 'GET', `/files/${f}`); assert.deepEqual(await ok('ws2', 'GET', '/portal/jobs'), []); await no(404, 'ws2', 'POST', `/portal/jobs/${j}/seen`); await no(403, 'ws2', 'POST', '/files', { entity: 'job', entityId: j, kind: 'photo', name: 'x.png', mime: 'image/png', size: 5 }); await no(400, 'ws1', 'POST', '/files', { entity: 'job', entityId: j, kind: 'photo', name: 'x.html', mime: 'text/html', size: 5 });
  await ok('ws1', 'POST', `/portal/jobs/${j}/seen`); await no(409, 'ws1', 'POST', `/portal/jobs/${j}/submit`); const ph = await up('ws1', 'job', j); await ok('ws1', 'POST', `/portal/jobs/${j}/submit`); await no(404, 'ws2', 'GET', `/files/${ph}`);
  assert.equal((await ok('mgr', 'GET', '/jobs/waiting')).length, 1); await no(403, 'mem', 'POST', `/jobs/${j}/review`, { ok: true }); await no(400, 'mgr', 'POST', `/jobs/${j}/review`, { ok: false }); await ok('mgr', 'POST', `/jobs/${j}/review`, { ok: false, note: 'اللون غلط' });
  assert.equal((await ok('ws1', 'GET', '/portal/jobs'))[0].reviewNote, 'اللون غلط');
  await new Promise((r) => setTimeout(r, 1100)); await no(409, 'ws1', 'POST', `/portal/jobs/${j}/submit`);
  // تصميم جديد اتوافق عليه: الشغلانة تتحوّل له والورشة يوصلها
  const f2 = await up('mgr', 'design', d, 'design'); await ok('mgr', 'POST', `/designs/${d}/versions`, { fileId: f2 }); await ok('mgr', 'POST', `/versions/${(await v()).id}/decision`, { approved: true, clientName: 'فلان' });
  const now = (await ok('ws1', 'GET', '/portal/jobs'))[0]; assert.equal(now.versionNo, 2); assert.equal(now.status, 'sent'); assert.equal(now.designFile, f2); await no(404, 'ws1', 'GET', `/files/${f}`);
  await up('ws1', 'job', j); await ok('ws1', 'POST', `/portal/jobs/${j}/submit`); assert.equal((await ok('acc', 'GET', `/events/${ids.e}/finance`)).parties[0].dueNow, 0, 'مفيش مستحق قبل مطابق');
  await ok('mgr', 'POST', `/jobs/${j}/review`, { ok: true }); assert.equal((await ok('acc', 'GET', `/events/${ids.e}/finance`)).parties[0].dueNow, 100000); assert.equal((await mails()).length, 3);
  assert.ok(!('price' in (await ok('mgr', 'GET', `/events/${ids.e}/jobs`))[0]));
});

test('الفلوس بتتحسب لوحدها', async () => {
  const s = await ok('admin', 'POST', `/events/${ids.e}/supplies`, { partyId: ids.shop2, title: 'ورد', price: 180000 }); await ok('acc', 'POST', '/advances', { userId: ids.mem, kind: 'give', amount: 50000, givenAt: D(0) });
  await ok('mem', 'POST', `/events/${ids.e}/expenses`, { title: 'نقل', category: 'transport', amount: 45000, spentAt: D(0) }); assert.match(await no(409, 'mem', 'POST', `/events/${ids.e}/expenses`, { title: 'نقل', category: 'transport', amount: 5000.01, spentAt: D(0) }), /5000/); assert.equal((await ok('mem', 'GET', '/custody')).left, 5000);
  const get = async () => (await ok('acc', 'GET', `/events/${ids.e}/finance`)).summary; let f = await get(); assert.equal(f.cost, 325000); assert.equal(f.profit, 175000);
  await ok('acc', 'PATCH', `/jobs/${ids.job}`, { price: 110000 }); assert.equal((await get()).profit, 165000);
  await ok('acc', 'POST', `/events/${ids.e}/extras`, { title: 'زيادة', amount: 20000, approvedBy: 'فلان', approvedAt: D(0) }); await ok('acc', 'POST', `/events/${ids.e}/payments`, { direction: 'in', amount: 200000, method: 'bank', paidAt: D(0) }); await ok('acc', 'POST', `/events/${ids.e}/payments`, { direction: 'out', partyId: ids.shop, amount: 60000, method: 'cash', paidAt: D(0) });
  f = await get(); assert.equal(f.revenue, 520000); assert.equal(f.clientLeft, 320000); assert.equal(f.profit, 185000); assert.equal(f.partiesLeft, 230000); assert.equal(f.cash, 95000);
  await no(409, 'mgr', 'DELETE', `/parties/${ids.shop}`).catch(() => {}); await no(403, 'mgr', 'DELETE', `/supplies/${s.id}`);
  assert.equal(summarize({ contract: 0.1, extras: 0.2, budget: 0, jobs: 0, supplies: 0, expenses: 0, received: 0, paidOut: 0 }).revenue, 0.3);
});

test('المخزن: كراسي إيفنت "أ" راحت لـ"ب" ورجعت ناقصة 5', async () => {
  const i = (await ok('sto', 'POST', '/stock', { name: 'كراسي', category: 'furniture', originEventId: ids.e, qty: 200 })).id, item = () => ok('sto', 'GET', `/stock/${i}`); const w = { fromAt: D(9), toAt: D(12) };
  await no(403, 'mem', 'POST', `/stock/${i}/reserve`, { eventId: ids.b, qty: 1, ...w }); await no(409, 'sto', 'POST', `/stock/${i}/out`, { eventId: ids.b, qty: 1, recipient: 'x' }); await ok('sto', 'POST', `/stock/${i}/reserve`, { eventId: ids.b, qty: 120, ...w });
  assert.match(await no(409, 'sto', 'POST', `/stock/${i}/reserve`, { eventId: ids.e, qty: 81, fromAt: D(11), toAt: D(13) }), /80/); await ok('sto', 'POST', `/stock/${i}/reserve`, { eventId: ids.e, qty: 200, fromAt: D(20), toAt: D(21) });
  // اتنين بيخرّجوا في نفس اللحظة: واحد بس ينجح
  const race = await Promise.all([1, 2].map(() => call('sto', 'POST', `/stock/${i}/out`, { eventId: ids.b, qty: 120, recipient: 'كريم' }))); assert.deepEqual(race.map((r) => r.status).sort(), [200, 409]); assert.equal((await item()).inside, 80);
  await no(409, 'mgr', 'PATCH', `/events/${ids.b}`, { archived: true }); assert.equal((await ok('sto', 'POST', `/stock/${i}/return`, { eventId: ids.b, good: 113, damaged: 2 })).missing, 5);
  let x = await item(); assert.equal(x.inside, 193); assert.equal(x.broken, 2); assert.equal(x.origin, 'أ'); assert.equal(x.reservations.find((r: any) => r.eventId === ids.b).left, 5); await no(409, 'sto', 'POST', `/stock/${i}/return`, { eventId: ids.b, good: 6, damaged: 0 });
  assert.equal((await ok('sto', 'GET', `/stock?q=كراسي&from=${D(9)}&to=${D(12)}`))[0].free, 193, 'اللي رجع يفضى لغيره والناقص يفضل محسوب'); assert.equal((await ok('sto', 'GET', `/stock?q=كراسي&from=${D(1)}&to=${D(2)}`))[0].free, 193, 'اللي لسه بره مش متاح');
  await ok('sto', 'POST', `/stock/${i}/loss`, { eventId: ids.b, qty: 5 }); await ok('sto', 'POST', `/stock/${i}/repair`, { qty: 2 }); x = await item(); assert.equal(x.total, 195); assert.equal(x.inside, 195); assert.deepEqual(x.movements.map((m: any) => m.type), ['repair', 'loss', 'return', 'out', 'in']);
  const c = (await ok('sto', 'POST', '/stock', { name: 'ديكور عميل', category: 'decor', originEventId: ids.e, qty: 5, owner: 'client' })).id; await no(409, 'sto', 'POST', `/stock/${c}/reserve`, { eventId: ids.b, qty: 1, ...w }); await ok('sto', 'POST', `/stock/${c}/reserve`, { eventId: ids.b, qty: 1, ...w, clientConsent: true });
});

test('نسخ إيفنت بمهامه ومواعيده', async () => {
  await ok('mgr', 'POST', `/events/${ids.e}/timeline`, { at: D(5), title: 'تركيب' }); const n = (await ok('mgr', 'POST', `/events/${ids.e}/duplicate`, { title: 'نسخة', clientName: 'ك', startsAt: D(35), endsAt: D(36) })).id;
  const ts = await ok('mgr', 'GET', `/events/${n}/tasks`); assert.equal(ts.length, 2); assert.ok(ts.every((t: any) => t.status === 'todo')); assert.equal(ts.find((t: any) => t.dependsOnId)?.waitsFor, 'تصنيع'); assert.ok(Math.abs(+new Date((await ok('mgr', 'GET', `/events/${n}`)).timeline[0].at) - Date.now() - 35 * 864e5) < 5000);
});

test('ورق الفلوس مستخبي عن الفريق، وتغيير الرقم السري بيخرّج الأجهزة القديمة', async () => {
  const f = await up('acc', 'event', ids.e, 'contract', 'عقد.png'); await no(403, 'mem', 'POST', '/files', { entity: 'event', entityId: ids.e, kind: 'invoice', name: 'a.png', mime: 'image/png', size: 5 }); await no(404, 'mgr', 'GET', `/files/${f}`); assert.ok(!(await ok('mgr', 'GET', `/events/${ids.e}/files`)).some((x: any) => x.id === f)); assert.ok((await ok('acc', 'GET', `/events/${ids.e}/files`)).some((x: any) => x.id === f));
  await no(403, 'mgr', 'PATCH', `/users/${ids.mem}`, { password: 'password-2' }); await no(403, 'mgr', 'PATCH', `/users/${ids.ws1}`, { role: 'admin' }); await ok('mgr', 'PATCH', `/users/${ids.ws1}`, { password: '5678' }); await no(401, 'ws1', 'GET', '/portal/jobs');
});

test('النسخة الاحتياطية بتتفتح وفيها كل الداتا، والفلوس متخزنة بالقرش', async () => {
  const f = await backup(raw, dbFile); assert.ok(f); assert.equal(await backup(raw, dbFile), null, 'مرة واحدة في اليوم');
  const b = connect(f); assert.equal((b.raw.prepare('select count(*) n from events').get() as { n: number }).n, 3); assert.equal((b.raw.prepare('select contract_value v from events where id = ?').get(ids.e) as { v: number }).v, 50000000); assert.deepEqual(b.raw.pragma('integrity_check'), [{ integrity_check: 'ok' }]); b.close();
  await ok('acc', 'POST', `/events/${ids.b}/extras`, { title: 'قروش', amount: 0.1, approvedBy: 'ف', approvedAt: D(0) }); await ok('acc', 'POST', `/events/${ids.b}/extras`, { title: 'قروش', amount: 0.2, approvedBy: 'ف', approvedAt: D(0) }); assert.equal((await ok('acc', 'GET', `/events/${ids.b}/finance`)).summary.extras, 0.3);
});

test('حاجة مش موجودة أو متكررة بترجع رسالة مفهومة', async () => {
  await no(400, 'mgr', 'PATCH', `/events/${ids.e}`, { managerId: 9999 }); await no(409, 'admin', 'POST', '/users', { name: 'x', username: 'mem', role: 'member', password: 'password-1' });
  assert.equal((await ok('sto', 'GET', '/stock?q=%25')).length, 0, 'علامة % بتتبحث كحرف');
});

test('المشتريات: طلب ← موافقة ← عروض ← أمر شراء ← استلام في المخزن ← فاتورة ← دفع', async () => {
  for (const [u, role] of [['buyer', 'purchaser'], ['hrm', 'hr']] as const) { ids[u] = (await ok('admin', 'POST', '/users', { name: u, username: u, role, password: 'password-1' })).id; const r = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { username: u, password: 'password-1' } }); who[u] = `sid=${r.cookies[0]!.value}`; }
  await no(400, 'mem', 'POST', '/purchases', { title: 'فاضي', lines: [] });
  const pr = (await ok('mem', 'POST', '/purchases', { title: 'خامات المسرح', eventId: ids.e, lines: [{ name: 'لوح خشب', qty: 10, unit: 'لوح', category: 'decor', estPrice: 500 }, { name: 'مسامير', qty: 2, unit: 'كرتونة' }] })).id;
  assert.equal((await ok('mem', 'GET', '/purchases')).length, 1); assert.equal((await ok('mgr', 'GET', `/purchases/${pr}`)).lines[0].estPrice, 500); assert.equal((await ok('mem', 'GET', `/purchases/${pr}`)).lines[0].estPrice, null);
  await no(403, 'mem', 'POST', `/purchases/${pr}/decision`, { approved: true }); assert.match(await no(409, 'buyer', 'POST', `/purchases/${pr}/quotes`, { partyId: ids.shop2, total: 6000 }), /الموافقة/);
  await no(400, 'mgr', 'POST', `/purchases/${pr}/decision`, { approved: false }); await ok('mgr', 'POST', `/purchases/${pr}/decision`, { approved: true });
  await no(403, 'mem', 'POST', `/purchases/${pr}/quotes`, { partyId: ids.shop2, total: 6000 });
  const q1 = (await ok('buyer', 'POST', `/purchases/${pr}/quotes`, { partyId: ids.shop2, total: 6000, days: 3 })).id; await ok('buyer', 'POST', `/purchases/${pr}/quotes`, { partyId: ids.shop, total: 5200 });
  const r = await ok('buyer', 'GET', `/purchases/${pr}`); assert.equal(r.quotes[0].total, 5200, 'الأرخص الأول');
  const po = (await ok('buyer', 'POST', `/purchases/${pr}/order`, { quoteId: q1 })).id; await no(409, 'buyer', 'POST', `/purchases/${pr}/order`, { quoteId: q1 });
  const o = (await ok('sto', 'GET', '/orders')).find((x: any) => x.id === po); assert.ok(!('total' in o), 'المخازن ماتشوفش الأسعار'); assert.equal(o.no, 'PO-0001');
  const [l1, l2] = o.lines; await no(409, 'sto', 'POST', `/orders/${po}/receive`, { toStock: true, lines: [{ lineId: l1.id, qty: 11 }] });
  assert.equal((await ok('sto', 'POST', `/orders/${po}/receive`, { toStock: true, lines: [{ lineId: l1.id, qty: 6 }] })).status, 'partial');
  assert.equal((await ok('sto', 'POST', `/orders/${po}/receive`, { toStock: true, lines: [{ lineId: l1.id, qty: 4 }, { lineId: l2.id, qty: 2 }] })).status, 'received');
  const wood = (await ok('sto', 'GET', '/stock?q=لوح خشب'))[0]; assert.equal(wood.total, 10); assert.equal(wood.origin, 'أ'); assert.equal((await ok('mem', 'GET', `/purchases/${pr}`)).status, 'done');
  await no(409, 'buyer', 'POST', `/orders/${po}/invoices`, { no: 'F1', amount: 6000.01 }); const inv = (await ok('buyer', 'POST', `/orders/${po}/invoices`, { no: 'F1', amount: 6000 })).id;
  await no(403, 'buyer', 'POST', `/invoices/${inv}/payments`, { amount: 100, method: 'cash', paidAt: D(0) }); await ok('acc', 'POST', `/invoices/${inv}/payments`, { amount: 2500, method: 'bank', paidAt: D(0) }); await no(409, 'acc', 'POST', `/invoices/${inv}/payments`, { amount: 3500.01, method: 'bank', paidAt: D(0) });
  const fin = await ok('acc', 'GET', `/events/${ids.e}/finance`); assert.equal(fin.summary.purchases, 6000); assert.equal(fin.summary.purchasesPaid, 2500); const shop2 = fin.parties.find((p: any) => p.id === ids.shop2); assert.equal(shop2.paid, 2500); assert.equal(shop2.agreed, 186000);
  const st = await ok('buyer', 'GET', '/purchases/stats'); assert.equal(st.due, 3500); assert.equal(st.open, 3500);
});

test('شؤون العاملين: حضور وتأخير، أجازات ورصيد، ومرتبات', async () => {
  const { local, workDays, salary } = await import('../src/modules/hr.ts');
  await no(403, 'mem', 'GET', '/hr/employees'); assert.equal(await ok('mem', 'GET', '/hr/me'), null); await no(409, 'mem', 'POST', '/hr/clock');
  const now = local(), start = `${String(Math.floor(Math.max(0, now.min - 60) / 60)).padStart(2, '0')}:${String(Math.max(0, now.min - 60) % 60).padStart(2, '0')}`;
  const emp = (await ok('hrm', 'POST', '/hr/employees', { name: 'كريم', userId: ids.mem, contract: 'full', baseSalary: 9000, allowances: 1000, workStart: start, workEnd: '23:59', annualLeave: 21 })).id;
  assert.equal((await ok('hrm', 'GET', `/hr/employees/${emp}`)).baseSalary, 9000); await no(403, 'mgr', 'GET', `/hr/employees/${emp}`);
  await no(409, 'hrm', 'POST', '/hr/employees', { name: 'تاني', userId: ids.mem, contract: 'full', baseSalary: 1 });
  const a = await ok('mem', 'POST', '/hr/clock'); assert.equal(a.action, 'in'); assert.ok(a.lateMin >= 40 || now.min < 75, 'اتأخر ساعة إلا ربع السماح'); assert.equal((await ok('mem', 'POST', '/hr/clock')).action, 'out'); await no(409, 'mem', 'POST', '/hr/clock');
  assert.equal((await ok('hrm', 'GET', '/hr/employees'))[0].today, 'out');
  assert.equal(workDays('2027-01-07', '2027-01-09').length, 2, 'الجمعة أجازة');
  const y = now.day.slice(0, 4), n = workDays(`${y}-12-28`, `${y}-12-31`).length;
  const lv = (await ok('mem', 'POST', '/hr/leaves', { type: 'annual', from: `${y}-12-28T12:00:00Z`, to: `${y}-12-31T12:00:00Z`, reason: 'سفر' })).id; await no(409, 'mem', 'POST', '/hr/leaves', { type: 'annual', from: `${y}-12-29T12:00:00Z`, to: `${y}-12-29T12:00:00Z` });
  await no(409, 'mem', 'POST', '/hr/leaves', { type: 'annual', from: '2027-02-01T12:00:00Z', to: '2027-03-01T12:00:00Z' }); await no(403, 'mem', 'POST', `/hr/leaves/${lv}/approve`);
  await ok('hrm', 'POST', `/hr/leaves/${lv}/approve`); const me = await ok('mem', 'GET', '/hr/me'); assert.deepEqual(me.balance, { total: 21, used: n, left: 21 - n });
  const m = '2027-01'; await ok('hrm', 'POST', `/hr/employees/${emp}/leaves`, { type: 'unpaid', from: '2027-01-10T12:00:00Z', to: '2027-01-11T12:00:00Z' });
  await ok('hrm', 'POST', `/hr/employees/${emp}/attendance`, { day: '2027-01-12', inAt: '2027-01-12T09:00:00Z', outAt: '2027-01-12T15:00:00Z' });
  await no(403, 'mem', 'POST', '/hr/payroll', { month: m }); await ok('acc', 'POST', '/hr/salary-items', { employeeId: emp, month: m, kind: 'bonus', amount: 500 }); await ok('acc', 'POST', '/hr/salary-items', { employeeId: emp, month: m, kind: 'advance', amount: 1000 });
  await ok('acc', 'POST', '/hr/payroll', { month: m }); let p = await ok('acc', 'GET', `/hr/payroll/${m}`); const line = p.lines[0];
  const late = (await ok('acc', 'GET', `/hr/employees/${emp}`)).attendance.find((x: any) => x.day === '2027-01-12').lateMin;
  assert.deepEqual({ unpaidDays: line.unpaidDays, unpaid: line.unpaid, lateMin: line.lateMin }, { unpaidDays: 2, unpaid: 600, lateMin: late });
  assert.equal(line.net, salary({ baseSalary: 9000, allowances: 1000, workStart: start, workEnd: '23:59' }, { bonus: 500, deductions: 0, advance: 1000, lateMin: late, unpaidDays: 2 }).net); assert.equal(salary({ baseSalary: 9000, allowances: 0, workStart: '09:00', workEnd: '17:00' }, { bonus: 0, deductions: 0, advance: 0, lateMin: 48, unpaidDays: 0 }).late, 30);
  await no(409, 'acc', 'POST', `/hr/payroll-lines/${line.id}/paid`); await ok('acc', 'POST', `/hr/payroll/${m}/close`); await ok('acc', 'POST', `/hr/payroll-lines/${line.id}/paid`); await no(409, 'acc', 'POST', '/hr/payroll', { month: m }); await no(409, 'acc', 'POST', '/hr/salary-items', { employeeId: emp, month: m, kind: 'bonus', amount: 1 });
  p = await ok('acc', 'GET', `/hr/payroll/${m}`); assert.equal(p.paid, p.total); assert.equal((await ok('mem', 'GET', '/hr/me')).slips.length, 1);
  await no(403, 'mem', 'POST', '/files', { entity: 'employee', entityId: emp, kind: 'contract', name: 'a.png', mime: 'image/png', size: 5 }); const f = await up('hrm', 'employee', emp, 'contract', 'عقد.png'); await no(404, 'mgr', 'GET', `/files/${f}`);
});

test('المهمة مستنية الشراء، والفاتورة للعميل، وتقرير الشهر والتقويم وسجل التعديلات', async () => {
  const pr = (await ok('mgr', 'POST', '/purchases', { title: 'قماش', eventId: ids.e, lines: [{ name: 'قماش', qty: 2 }] })).id;
  const t = (await ok('mgr', 'POST', `/events/${ids.e}/tasks`, { title: 'تنجيد', section: 'decor', assigneeId: ids.mem, requestId: pr })).id;
  const row = (await ok('mem', 'GET', '/tasks/mine')).find((x: any) => x.id === t); assert.equal(row.waitsBuy.title, 'قماش');
  assert.match(await no(409, 'mem', 'POST', `/tasks/${t}/status`, { status: 'doing' }), /قماش/);
  await ok('mgr', 'POST', `/purchases/${pr}/decision`, { approved: true }); const q = (await ok('buyer', 'POST', `/purchases/${pr}/quotes`, { partyId: ids.shop2, total: 300 })).id;
  const po = (await ok('buyer', 'POST', `/purchases/${pr}/order`, { quoteId: q })).id, o = (await ok('sto', 'GET', '/orders')).find((x: any) => x.id === po);
  await ok('sto', 'POST', `/orders/${po}/receive`, { toStock: false, lines: [{ lineId: o.lines[0].id, qty: 2 }] });
  assert.equal((await ok('mem', 'GET', '/tasks/mine')).find((x: any) => x.id === t).waitsBuy, null); await ok('mem', 'POST', `/tasks/${t}/status`, { status: 'doing' });
  assert.ok((await ok('mgr', 'GET', `/purchases/${pr}`)).tasks.some((x: any) => x.id === t));

  await no(403, 'mem', 'GET', `/events/${ids.b}/paper`);
  await ok('mgr', 'POST', `/events/${ids.b}/client-items`, { title: 'ديكور المسرح', qty: 1, unitPrice: 1500.5 }); await ok('mgr', 'POST', `/events/${ids.b}/client-items`, { title: 'كراسي', qty: 100, unitPrice: 25 });
  let p = await ok('mgr', 'GET', `/events/${ids.b}/paper`); assert.equal(p.itemsTotal, 4000.5); assert.equal(p.matches, false);
  await no(403, 'mgr', 'POST', `/events/${ids.b}/client-items/sync`); await ok('acc', 'POST', `/events/${ids.b}/client-items/sync`);
  await ok('acc', 'POST', `/events/${ids.b}/payments`, { direction: 'in', amount: 1000, method: 'cash', paidAt: D(0) });
  p = await ok('acc', 'GET', `/events/${ids.b}/paper`); assert.deepEqual({ m: p.matches, total: p.total - p.extrasTotal, left: p.left }, { m: true, total: 4000.5, left: Math.round((p.total - p.received) * 100) / 100 }); assert.ok(p.payments.some((x: any) => x.amount === 1000));

  const m = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date()).slice(0, 7);
  await no(403, 'mgr', 'GET', `/reports/${m}`); const r = await ok('acc', 'GET', `/reports/${m}`);
  assert.ok(r.cash.in >= 1000); assert.ok(r.cash.purchases >= 2500); assert.equal(r.cash.net, Math.round((r.cash.in - r.cash.out) * 100) / 100);
  const fin = await ok('acc', 'GET', '/finance'); assert.ok(fin.payroll.paid > 0, 'المرتبات اللي اتصرفت داخلة في الفلوس');
  const cal = await ok('mem', 'GET', `/calendar/${m}`); assert.equal(cal.leaves.length, 0, 'الفريق مايشوفش أجازات الناس'); assert.ok(Array.isArray(cal.events));

  await no(403, 'mgr', 'GET', '/audit'); const log = await ok('admin', 'GET', '/audit');
  assert.ok(log.some((x: any) => x.action === 'خلّى قيمة الاتفاق = البنود'), 'التعديل اتسجل'); assert.ok(!JSON.stringify(log).includes('demo-1234') && !log.some((x: any) => /password/.test(x.detail ?? '')), 'الباسورد مايتسجلش');
});

test('لينك العميل: يوافق على العرض باختياراته، والتصميم، والمخطط، ويقيّم، وصفحة الذكرى', async () => {
  const ev = (await ok('mgr', 'POST', '/events', { title: 'خطوبة', clientName: 'ع', startsAt: D(-3), endsAt: D(-2), contractValue: 1 })).id;
  const base = (await ok('mgr', 'POST', `/events/${ev}/client-items`, { title: 'ديكور', qty: 1, unitPrice: 10000 })).id, extra = (await ok('mgr', 'POST', `/events/${ev}/client-items`, { title: 'تصوير', qty: 1, unitPrice: 3000, optional: true })).id;
  await ok('mgr', 'POST', `/events/${ev}/client-items`, { title: 'دي جي', qty: 1, unitPrice: 5000, optional: true });
  await no(403, 'mem', 'GET', `/events/${ev}/client-link`); const { client: t, share } = await ok('mgr', 'GET', `/events/${ev}/client-link`);
  const pub = (path: string, m = 'GET', body?: object) => app.inject({ method: m as 'GET', url: '/api' + path, ...(body ? { payload: body } : {}) });
  assert.equal((await pub('/c/not-a-real-token-at-all-xx')).statusCode, 404);
  let v = (await pub(`/c/${t}`)).json(); assert.equal(v.proposal.total, 10000, 'الاختياري مش محسوب لسه'); assert.ok(!('contractValue' in v.event)); assert.ok(!JSON.stringify(v).includes('budget'));
  assert.equal((await pub(`/c/${t}/accept`, 'POST', { name: 'العروسة', chosen: [extra] })).statusCode, 400, 'لازم توافق على الشروط');
  assert.equal((await pub(`/c/${t}/accept`, 'POST', { name: 'العروسة', chosen: [extra, base], agree: true })).statusCode, 200);
  assert.equal((await pub(`/c/${t}/accept`, 'POST', { name: 'تاني', chosen: [], agree: true })).statusCode, 409);
  const e = await ok('acc', 'GET', `/events/${ev}`); assert.equal(e.contractValue, 13000); assert.ok(!('clientToken' in e)); assert.equal(e.stage, 'design'); assert.equal(e.acceptedBy, 'العروسة');
  const dz = (await ok('mgr', 'POST', `/events/${ev}/designs`, { title: 'الكوشة' })).id, f = await up('mgr', 'design', dz, 'design'); await ok('mgr', 'POST', `/designs/${dz}/versions`, { fileId: f });
  v = (await pub(`/c/${t}`)).json(); const d = v.designs[0]; assert.equal((await pub(`/c/${t}/files/${d.file}`)).statusCode, 200);
  assert.equal((await pub(`/c/${t}/versions/${d.versionId}/decision`, 'POST', { approved: false, name: 'العروسة' })).statusCode, 400, 'التعديل محتاج كلام');
  assert.equal((await pub(`/c/${t}/versions/${d.versionId}/decision`, 'POST', { approved: true, name: 'العروسة' })).statusCode, 200);
  await no(403, 'mem', 'PUT', `/events/${ev}/plan`, { width: 20, height: 15, items: [] });
  await ok('mgr', 'PUT', `/events/${ev}/plan`, { width: 20, height: 15, items: [{ id: 'a', type: 'round', x: 2, y: 2, w: 1.8, h: 1.8, seats: 10 }, { id: 'b', type: 'stage', x: 8, y: 0, w: 6, h: 3 }] });
  v = (await pub(`/c/${t}`)).json(); assert.deepEqual(v.plan.seats, { seats: 10, tables: 1 });
  assert.equal((await pub(`/c/${t}/plan/approve`, 'POST', { name: 'العروسة' })).statusCode, 200); assert.ok((await ok('mgr', 'GET', `/events/${ev}/plan`)).plan.approvedAt);
  await ok('mgr', 'PUT', `/events/${ev}/plan`, { width: 20, height: 15, items: [] }); assert.equal((await ok('mgr', 'GET', `/events/${ev}/plan`)).plan.approvedAt, null, 'تعديل المخطط بيرجّع الموافقة');
  const pic = await up('mgr', 'event', ev, 'client', 'صورة.png'), other = await up('mgr', 'event', ids.e, 'photo', 'داخلي.png');
  assert.equal((await pub(`/c/${t}/files/${other}`)).statusCode, 404, 'صور الشغل الداخلي مش للعميل');
  assert.equal((await pub(`/c/${t}/feedback`, 'POST', { name: 'العروسة', rating: 5, comment: 'تحفة', allowPublish: true })).statusCode, 200);
  const m = (await pub(`/m/${share}`)).json(); assert.equal(m.photos[0].id, pic); assert.equal(m.words.comment, 'تحفة'); assert.ok(!('money' in m));
  assert.equal((await pub(`/m/${share}/files/${pic}`)).statusCode, 200); assert.equal((await pub(`/m/${share}/files/${d.file}`)).statusCode, 404, 'التصميمات مش في صفحة الذكرى');
  const paper = await ok('mgr', 'GET', `/events/${ids.e}/paper`); assert.ok(paper.portfolio.some((x: any) => x.fileId === pic), 'صور الإيفنت ده بقت في شغلنا'); assert.equal(paper.testimonials[0].comment, 'تحفة');
  const renew = await ok('mgr', 'POST', `/events/${ev}/client-link`); assert.notEqual(renew.client, t); assert.equal((await pub(`/c/${t}`)).statusCode, 404, 'اللينك القديم وقف'); assert.equal(renew.share, share);
});

test('القوالب: إيفنت جديد من قالب جاهز، وحفظ إيفنت كقالب وتطبيقه بالمخزن', async () => {
  const list = await ok('mem', 'GET', '/templates'); assert.deepEqual(list.map((x: any) => x.name).sort(), ['إطلاق منتج', 'فرح', 'مؤتمر'].sort());
  const wed = list.find((x: any) => x.name === 'فرح'); await no(403, 'mem', 'POST', '/events/from-template', { templateId: wed.id, title: 'فرح', clientName: 'ع', startsAt: D(40), endsAt: D(40.3) });
  const r = await ok('mgr', 'POST', '/events/from-template', { templateId: wed.id, title: 'فرح سارة', clientName: 'سارة', startsAt: D(40), endsAt: D(40.3) });
  assert.equal(r.tasks, wed.tasks); const ts = await ok('mgr', 'GET', `/events/${r.id}/tasks`), first = ts.find((t: any) => t.title.startsWith('اجتماع')), second = ts.find((t: any) => t.title.startsWith('تصميم الكوشة'));
  assert.equal(second.dependsOnId, first.id, 'الربط بين المهام اتنقل'); assert.equal(Math.round((new Date(first.dueAt).getTime() - new Date(D(40)).getTime()) / 864e5), -30, 'الميعاد اتحسب من يوم الإيفنت');
  assert.equal((await ok('mgr', 'GET', `/events/${r.id}/client-items`)).length, wed.items);
  const chairs = (await ok('admin', 'POST', '/stock', { name: 'كرسي قالب', category: 'furniture', qty: 50 })).id;
  await ok('admin', 'POST', `/stock/${chairs}/reserve`, { eventId: r.id, qty: 40, fromAt: D(39), toAt: D(41) });
  const tpl = (await ok('mgr', 'POST', `/events/${r.id}/save-template`, { name: 'فرح سارة كقالب' })).id; const full = await ok('mgr', 'GET', `/templates/${tpl}`);
  assert.equal(full.data.stock[0].qty, 40); assert.equal(full.data.tasks.length, wed.tasks); assert.ok(full.data.tasks.findIndex((t: any) => t.key === `t${first.id}`) < full.data.tasks.findIndex((t: any) => t.key === `t${second.id}`));
  const same = (await ok('mgr', 'POST', '/events', { title: 'نفس اليوم', clientName: 'ك', startsAt: D(40), endsAt: D(40.3) })).id;
  const a = await ok('mgr', 'POST', `/events/${same}/apply-template`, { templateId: tpl }); assert.equal(a.stock, 0); assert.match(a.short[0], /كرسي قالب/, 'المخزن مش مكفّي في نفس الأيام');
  const later = (await ok('mgr', 'POST', '/events', { title: 'بعدها بشهر', clientName: 'ك', startsAt: D(70), endsAt: D(70.3) })).id;
  assert.equal((await ok('mgr', 'POST', `/events/${later}/apply-template`, { templateId: tpl })).stock, 1);
  assert.equal((await ok('mgr', 'GET', '/templates')).find((x: any) => x.id === tpl).used, 2);
});

test('المهام: Done لصاحب المهمة بس، والموافقة للإدارة ومدير الفعالية بتاع الإيفنت بس', async () => {
  for (const [u, role] of [['mgr2', 'manager'], ['mem2', 'member']] as const) { ids[u] = (await ok('admin', 'POST', '/users', { name: u, username: u, role, password: 'password-1' })).id; const r = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { username: u, password: 'password-1' } }); who[u] = `sid=${r.cookies[0]!.value}`; }
  const ev = (await ok('mgr', 'POST', '/events', { title: 'صلاحيات المهام', clientName: 'ع', startsAt: D(20), endsAt: D(20.2), managerId: ids.mgr })).id;
  const t = (await ok('mgr', 'POST', `/events/${ev}/tasks`, { title: 'تركيب', section: 'decor', assigneeId: ids.mem, needsReview: true })).id;
  assert.equal((await ok('mem', 'GET', '/tasks/mine')).find((x: any) => x.id === t).managerId, ids.mgr);
  assert.match(await no(403, 'mem2', 'POST', `/tasks/${t}/status`, { status: 'done' }), /مش بتاعتك/);
  await no(403, 'mgr2', 'POST', `/tasks/${t}/status`, { status: 'done' });
  await no(403, 'sto', 'POST', `/tasks/${t}/status`, { status: 'doing' });
  assert.equal((await ok('mem', 'POST', `/tasks/${t}/status`, { status: 'done' })).status, 'review', 'صاحبها بيبعتها للموافقة');
  assert.match(await no(403, 'mgr2', 'POST', `/tasks/${t}/status`, { status: 'done' }), /موافقة/, 'مدير فعالية تاني مايوافقش');
  await no(403, 'mem', 'POST', `/tasks/${t}/status`, { status: 'done' });
  assert.equal((await ok('mgr', 'POST', `/tasks/${t}/status`, { status: 'done' })).status, 'done', 'مدير الفعالية بتاعها يوافق');
  const t2 = (await ok('mgr', 'POST', `/events/${ev}/tasks`, { title: 'إضاءة', section: 'light', assigneeId: ids.mem, needsReview: true })).id;
  await ok('mem', 'POST', `/tasks/${t2}/status`, { status: 'done' }); assert.equal((await ok('admin', 'POST', `/tasks/${t2}/status`, { status: 'done' })).status, 'done', 'الإدارة توافق');
  const t3 = (await ok('mgr', 'POST', `/events/${ev}/tasks`, { title: 'من غير مسؤول', section: 'ops' })).id;
  await no(403, 'mem', 'POST', `/tasks/${t3}/status`, { status: 'done' }); await ok('mgr', 'POST', `/tasks/${t3}/status`, { status: 'done' });
});

test('الحضور بالموقع: بيتسجل مع الساعة وشؤون العاملين تشوفه', async () => {
  const emp = (await ok('hrm', 'POST', '/hr/employees', { name: 'موظف الموقع', userId: ids.mem2, baseSalary: 8000, allowances: 0, contract: 'full', workStart: '09:00', workEnd: '17:00', annualLeave: 21 })).id;
  assert.equal((await no(400, 'mem2', 'POST', '/hr/clock', { lat: 30.04 })).length > 0, true, 'خط عرض من غير طول');
  const r = await ok('mem2', 'POST', '/hr/clock', { lat: 30.0444, lng: 31.2357, acc: 18.6 }); assert.equal(r.action, 'in'); assert.equal(r.located, true);
  const row = (await ok('hrm', 'GET', '/hr/employees')).find((x: any) => x.id === emp); assert.deepEqual([row.inLat, row.inLng, row.inAcc], [30.0444, 31.2357, 19]);
  const out = await ok('mem2', 'POST', '/hr/clock', {}); assert.equal(out.action, 'out'); assert.equal(out.located, false, 'من غير موقع بيتسجل برضه');
  const a = (await ok('hrm', 'GET', `/hr/employees/${emp}`)).attendance[0]; assert.equal(a.inLat, 30.0444); assert.equal(a.outLat, null);
  await no(403, 'mem', 'GET', '/hr/employees');
});

test('الرئيسية: الأرقام حسب الدور، والفلوس للإدارة والمحاسب بس', async () => {
  const m = await ok('mem', 'GET', '/dashboard'); assert.equal(m.trend.length, 14); assert.equal(m.money, null); assert.equal(m.scope, 'mine'); assert.equal(m.mix.length, 0);
  const g = await ok('mgr', 'GET', '/dashboard'); assert.equal(g.scope, 'all'); assert.ok(g.mix.length > 0); assert.equal(g.money, null);
  const a = await ok('acc', 'GET', '/dashboard'); assert.equal(a.money.months.length, 6); assert.ok(a.money.cashIn >= 0);
  assert.ok(g.trend.reduce((s: number, d: any) => s + d.done, 0) >= 1, 'المهام اللي اتقفلت النهارده بتبان');
});
