import { randomBytes } from 'node:crypto';
import { deflateSync } from 'node:zlib';
import { Readable } from 'node:stream';
import { env } from '../core/env.ts';
import type { Db } from './client.ts';
import { users } from './schema.ts';
import { MemoryBus } from '../adapters/index.ts';
import type { Hasher, Storage } from '../core/ports.ts';
import { buildApp } from '../app.ts';

/** صورة PNG بسيطة للتجربة: مستطيلات ملونة */
function png(w: number, h: number, bg: number[], rects: [number, number, number, number, number[]][]) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let c = bg; for (const [rx, ry, rw, rh, rc] of rects) if (x >= rx && x < rx + rw && y >= ry && y < ry + rh) c = rc; raw.set(c, y * (w * 3 + 1) + 1 + x * 3); }
  const T = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
  const chunk = (t: string, d: Buffer) => { const b = Buffer.concat([Buffer.from(t), d]); let c = 0xffffffff; for (const x of b) c = T[(c ^ x) & 255]! ^ (c >>> 8); const l = Buffer.alloc(4), e = Buffer.alloc(4); l.writeUInt32BE(d.length); e.writeUInt32BE((c ^ 0xffffffff) >>> 0); return Buffer.concat([l, b, e]); };
  const ih = Buffer.alloc(13); ih.writeUInt32BE(w); ih.writeUInt32BE(h, 4); ih.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ih), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

/** أول تشغيل بس: يوزر الإدارة، والداتا التجريبية لو SEED_DEMO=1. بيرجّع false لو في يوزرات أصلًا */
export async function seed(db: Db, storage: Storage, hasher: Hasher) {
  const [any] = await db.select({ id: users.id }).from(users).limit(1);
  if (any) return false;
  const username = (process.env.ADMIN_USERNAME || 'admin').trim().toLowerCase(), given = process.env.ADMIN_PASSWORD ?? '', good = given.length >= 8, pass = good ? given : randomBytes(9).toString('base64url');
  await db.insert(users).values({ name: 'الإدارة', username, role: 'admin', passwordHash: await hasher.hash(pass) });
  console.log(good ? `اتعمل يوزر الإدارة: ${username}، والباسورد هو ADMIN_PASSWORD اللي في .env` : `${given ? 'ADMIN_PASSWORD أقل من 8 حروف' : 'ADMIN_PASSWORD فاضي'}، فاتعمل باسورد جديد. احفظه دلوقتي\n  اليوزر: ${username}\n  الباسورد: ${pass}`);
  if (process.env.SEED_DEMO === '1' && env.NODE_ENV !== 'production') await demo(db, storage, hasher, username, pass);
  return true;
}

async function demo(db: Db, storage: Storage, hasher: Hasher, username: string, pass: string) {
  const { app } = await buildApp({ db, storage, bus: new MemoryBus(), hasher, jwtSecret: env.JWT_SECRET, appUrl: env.APP_URL, secure: false });
  const login = async (username: string, password: string) => { const r = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { username, password } }); return `sid=${r.cookies[0]!.value}`; };
  const as = (cookie: string) => async (url: string, payload: object) => { const r = await app.inject({ method: 'POST', url: '/api' + url, headers: { cookie }, payload }); if (r.statusCode >= 400) throw new Error(`${url}: ${r.body}`); return r.json().id as number; };
  const A = as(await login(username, pass));
  const day = 864e5, now = Date.now(), t = (d: number, h: number) => { const x = new Date(now + d * day); x.setUTCHours(h - 2, 0, 0, 0); return x.toISOString(); };
  const upload = async (go: typeof A, entity: string, entityId: number, kind: string, name: string, buf: Buffer) => { const id = await go('/files', { entity, entityId, kind, name, mime: 'image/png', size: buf.length }); const f = (await db.query.files.findFirst({ where: (x, { eq }) => eq(x.id, id) }))!; if (storage.write) await storage.write(f.key, Readable.from(buf)); else { const r = await fetch(await storage.uploadUrl(f), { method: 'PUT', body: new Uint8Array(buf), headers: { 'content-type': f.mime } }); if (!r.ok) throw new Error(`R2 رفض الرفع (${r.status}). راجع بيانات R2 في .env`); } await go(`/files/${id}/finish`, {}); return id; };

  const carp = await A('/parties', { name: 'ورشة النيل للنجارة', type: 'workshop', specialty: 'خشب ومسارح' }), prn = await A('/parties', { name: 'مطبعة الزمالك', type: 'workshop', specialty: 'بانر ولوحات' });
  const flo = await A('/parties', { name: 'ورد الجيزة', type: 'supplier', specialty: 'ورد طبيعي' }), snd = await A('/parties', { name: 'صوت القاهرة للتأجير', type: 'supplier', specialty: 'صوت وإضاءة' });
  const U = (name: string, username: string, role: string, extra = {}) => A('/users', { name, username, role, password: role === 'workshop' ? '1234' : 'demo-1234', ...extra });
  const mona = await U('منى', 'mona', 'manager'), kar = await U('كريم', 'karim', 'member'), sara = await U('سارة', 'sara', 'member'), omar = await U('عمر', 'omar', 'member');
  await U('رنا', 'rana', 'hr'); await U('طارق', 'tarek', 'purchaser'); await U('هاني', 'hany', 'store');
  await U('نادية', 'nadia', 'accountant'); await U('أسطى سيد', 'sayed', 'workshop', { partyId: carp }); await U('أستاذ رامي', 'ramy', 'workshop', { partyId: prn });

  const old = await A('/events', { title: 'افتتاح معرض الربيع', clientName: 'عميل تجريبي أ', venue: 'قاعة تجريبية، الجيزة', startsAt: t(-40, 18), endsAt: t(-40, 23), stage: 'closed', managerId: mona, budget: 220000, contractValue: 310000 });
  const e = await A('/events', { title: 'حفل إطلاق الفرع الجديد', clientName: 'عميل تجريبي ب', venue: 'مساحة مفتوحة، الزمالك', venueNotes: 'الدخول من البوابة الجانبية. أقصى ارتفاع 6 متر', venueContact: 'مشرف المكان', startsAt: t(3, 19), endsAt: t(3, 23), stage: 'prep', managerId: mona, budget: 380000, contractValue: 500000 });
  await A('/events', { title: 'مؤتمر المبيعات السنوي', clientName: 'عميل تجريبي ج', venue: 'فندق تجريبي، القاهرة الجديدة', startsAt: t(24, 10), endsAt: t(24, 17), stage: 'design', managerId: mona, budget: 260000, contractValue: 340000 });
  for (const [h, title] of [[8, 'تحميل من المخزن'], [10, 'بداية التركيب'], [15, 'اختبار الصوت والإضاءة'], [17, 'مراجعة العميل والتسليم'], [19, 'بداية الحفل'], [23, 'الختام والفك']] as const) await A(`/events/${e}/timeline`, { at: t(3, h), title });

  const T = (title: string, section: string, assigneeId: number, dueAt: string, x = {}) => A(`/events/${e}/tasks`, { title, section, assigneeId, dueAt, ...x }), done = (id: number) => A(`/tasks/${id}/status`, { status: 'done' });
  await done(await T('رفع مقاسات المكان', 'ops', kar, t(-3, 12)));
  await done(await T('تصميم المسرح ثلاثي الأبعاد', 'decor', sara, t(-2, 16)));
  const make = await T('متابعة تصنيع المسرح', 'decor', kar, t(1, 16)); await A(`/tasks/${make}/status`, { status: 'doing' });
  await T('تركيب المسرح', 'decor', kar, t(3, 12), { dependsOnId: make, needsPhoto: true });
  await T('مراجعة نصوص اللوحات', 'print', sara, t(-1, 14)); const per = await T('تصريح دخول العربيات', 'ops', omar, t(1, 12)); await A(`/tasks/${per}/status`, { status: 'blocked', note: 'إدارة المكان طالبة صور الرخص' });
  await T('رص الكراسي حسب المخطط', 'furniture', omar, t(3, 14)); await T('اختبار الإضاءة', 'light', kar, t(3, 15)); await T('تصوير مراحل التركيب', 'media', sara, t(3, 16)); await T('ريل الملخص', 'media', sara, t(5, 16), { needsReview: true });

  const stagePng = png(960, 600, [214, 228, 245], [[80, 420, 800, 70, [96, 118, 146]], [80, 412, 800, 10, [74, 134, 214]], [200, 120, 560, 292, [11, 58, 120]], [240, 160, 480, 212, [230, 232, 236]], [120, 160, 40, 260, [74, 134, 214]], [800, 160, 40, 260, [74, 134, 214]]]);
  const signPng = png(700, 900, [245, 245, 240], [[60, 60, 580, 780, [11, 58, 120]], [120, 180, 460, 60, [245, 245, 240]], [120, 280, 320, 40, [74, 134, 214]], [120, 640, 460, 120, [245, 245, 240]]]);
  const design = async (title: string, img: Buffer, ok = true) => { const d = await A(`/events/${e}/designs`, { title }), f = await upload(A, 'design', d, 'design', `${title}.png`, img); await A(`/designs/${d}/versions`, { fileId: f }); if (ok) { const v = await db.query.versions.findFirst({ where: (x, { eq }) => eq(x.designId, d) }); await A(`/versions/${v!.id}/decision`, { approved: true, clientName: 'ممثل العميل' }); } return d; };
  const d1 = await design('المسرح الرئيسي', stagePng), d2 = await design('لوحة الترحيب', signPng); await design('ركن التصوير', stagePng, false);
  await A(`/events/${e}/jobs`, { designId: d1, partyId: carp, title: 'مسرح خشب', dims: '8 × 4 متر، ارتفاع 60 سم', qty: 1, dueAt: t(2, 16), price: 95000, notes: 'صوّر الهيكل قبل الدهان' });
  const j2 = await A(`/events/${e}/jobs`, { designId: d2, partyId: prn, title: 'لوحة ترحيب', dims: '120 × 180 سم', qty: 2, dueAt: t(1, 16), price: 9000 });
  const R = as(await login('ramy', '1234')); await R(`/portal/jobs/${j2}/seen`, {}); await upload(R, 'job', j2, 'photo', 'لوحة.png', png(700, 900, [120, 112, 100], [[90, 70, 520, 760, [20, 66, 126]], [150, 190, 400, 54, [236, 236, 230]], [150, 284, 280, 36, [84, 140, 216]], [150, 640, 400, 104, [236, 236, 230]]])); await R(`/portal/jobs/${j2}/submit`, {});
  await A(`/events/${e}/supplies`, { partyId: flo, title: 'ورد المدخل والترابيزات', dueAt: t(3, 11), price: 38000, status: 'confirmed' }); await A(`/events/${e}/supplies`, { partyId: snd, title: 'سماعات وكشافات', dueAt: t(3, 10), price: 72000 });

  const ch = await A('/stock', { name: 'كراسي شيفاري دهبي', category: 'furniture', originEventId: old, qty: 200, location: 'رف أ1' }); await A('/stock', { name: 'ترابيزات كوكتيل', category: 'furniture', originEventId: old, qty: 24, location: 'رف أ3' }); await A('/stock', { name: 'كشاف متحرك', category: 'light', qty: 12, location: 'رف ج2', serial: 'LT-01 إلى LT-12' });
  await A(`/stock/${ch}/reserve`, { eventId: e, qty: 120, fromAt: t(2, 9), toAt: t(4, 18) });
  await A(`/events/${e}/payments`, { direction: 'in', amount: 250000, method: 'bank', paidAt: t(-5, 12), note: 'مقدم' }); await A(`/events/${e}/payments`, { direction: 'out', partyId: carp, amount: 40000, method: 'cash', paidAt: t(-2, 12) });
  await A(`/events/${e}/extras`, { title: 'لوحة ترحيب تانية', amount: 12000, approvedBy: 'ممثل العميل', approvedAt: t(-1, 12) }); await A('/advances', { userId: omar, kind: 'give', amount: 5000, givenAt: t(-2, 12) }); await A(`/events/${e}/expenses`, { title: 'نقل خشب', category: 'transport', amount: 1800, spentAt: t(-1, 12), custodyUserId: omar });

  // المشتريات: طلب مستني موافقة، وطلب وصل لأمر شراء مستني التوريد
  const B = as(await login('tarek', 'demo-1234')), K = as(await login('karim', 'demo-1234'));
  await K('/purchases', { title: 'شريط LED للمسرح', eventId: e, neededBy: t(2, 12), lines: [{ name: 'شريط LED أبيض دافي', qty: 40, unit: 'متر', category: 'light', estPrice: 85 }, { name: 'محوّل 12 فولت', qty: 4, unit: 'قطعة', category: 'light', estPrice: 350 }] });
  const pr = await K('/purchases', { title: 'قماش تغطية الترابيزات', eventId: e, neededBy: t(1, 12), lines: [{ name: 'قماش ستان أبيض', qty: 60, unit: 'متر', category: 'furniture', estPrice: 120 }] });
  await A(`/purchases/${pr}/decision`, { approved: true });
  await A(`/events/${e}/tasks`, { title: 'تلبيس الترابيزات', section: 'furniture', assigneeId: kar, dueAt: t(2, 14), requestId: pr });
  for (const [title, details, qty, unitPrice] of [['تصميم الهوية البصرية للحفل', 'لوحات المدخل والمسرح والمطبوعات', 1, 60000], ['ديكور المسرح والخلفية', 'تصنيع وتركيب وفك', 1, 180000], ['فرش وكراسي', 'كراسي ضيافة بالتلبيس', 300, 250], ['إضاءة وصوت', 'سيستم كامل بالفنيين', 1, 95000], ['تصوير وريل', 'مصور فوتو وفيديو وريل ملخص', 1, 40000], ['إدارة وتشغيل يوم الحفل', 'فريق التشغيل والتنسيق', 1, 50000]] as const) await A(`/events/${e}/client-items`, { title, details, qty, unitPrice });
  await A(`/events/${e}/client-items`, { title: 'شاشة LED عملاقة', details: '4×3 متر جنب المسرح', qty: 1, unitPrice: 35000, optional: true });
  await A(`/events/${e}/client-items`, { title: 'ركن تصوير 360', details: 'بالمصور وطباعة فورية', qty: 1, unitPrice: 18000, optional: true });
  const adm = await login(username, pass), call = (method: string, url: string, payload?: object) => app.inject({ method: method as 'GET', url: '/api' + url, headers: { cookie: adm }, ...(payload ? { payload } : {}) });
  await call('PATCH', `/events/${e}`, { proposalNote: 'حفل بإحساس هادي وفخم: أبيض ودهبي مع لمسة أزرق MOSTIIC. المدخل بيحكي قصة الفرع الجديد، والمسرح في النص بخلفية إضاءة دافية، والضيوف قاعدين على ترابيزات مدوّرة حوالين المسرح عشان الكل يشوف.' });
  const tables = Array.from({ length: 12 }, (_, k) => ({ id: `t${k}`, type: 'round', x: 3 + (k % 6) * 4, y: 9 + Math.floor(k / 6) * 4.5, w: 1.8, h: 1.8, seats: 10 }));
  await call('PUT', `/events/${e}/plan`, { width: 30, height: 20, items: [{ id: 'st', type: 'stage', x: 10, y: 1, w: 10, h: 4, label: 'المسرح' }, { id: 'sc1', type: 'screen', x: 4, y: 2, w: 4, h: 0.3, label: 'شاشة' }, { id: 'sc2', type: 'screen', x: 22, y: 2, w: 4, h: 0.3, label: 'شاشة' }, ...tables, { id: 'bar', type: 'bar', x: 24, y: 17.5, w: 5, h: 1.2, label: 'البوفيه' }, { id: 'in', type: 'entrance', x: 12, y: 19.4, w: 6, h: 0.6, label: 'المدخل' }, { id: 'ph', type: 'photo', x: 1, y: 17, w: 4, h: 2.4, label: 'ركن التصوير' }, { id: 'l1', type: 'light', x: 9, y: 1.5, w: 0.6, h: 0.6 }, { id: 'l2', type: 'light', x: 20.4, y: 1.5, w: 0.6, h: 0.6 }, { id: 'p1', type: 'plant', x: 11, y: 18.4, w: 0.8, h: 0.8 }, { id: 'p2', type: 'plant', x: 18.2, y: 18.4, w: 0.8, h: 0.8 }] });
  // الإيفنت القديم: صور للعميل وتقييمه، عشان تبان في «من شغلنا» في العروض الجديدة
  const shots: [number[], [number, number, number, number, number[]][]][] = [[[24, 40, 70], [[0, 380, 960, 220, [210, 180, 120]], [300, 90, 360, 260, [240, 220, 170]], [80, 200, 120, 180, [120, 150, 200]], [760, 200, 120, 180, [120, 150, 200]]]], [[236, 230, 220], [[100, 100, 760, 400, [26, 101, 164]], [160, 160, 640, 280, [250, 248, 240]], [400, 240, 160, 120, [212, 175, 95]]]], [[40, 30, 50], [[0, 420, 960, 180, [90, 60, 80]], [120, 120, 200, 300, [230, 200, 150]], [380, 80, 200, 340, [250, 240, 220]], [640, 120, 200, 300, [230, 200, 150]]]], [[220, 236, 245], [[60, 340, 840, 200, [9, 51, 98]], [120, 120, 220, 220, [255, 255, 255]], [620, 120, 220, 220, [212, 175, 95]]]]];
  for (const [k, [bg, r]] of shots.entries()) await upload(A, 'event', old, 'client', `صورة ${k + 1}.png`, png(960, 600, bg, r));
  for (const [k, [bg, r]] of shots.slice(0, 2).entries()) await upload(A, 'event', e, 'client', `التجهيز ${k + 1}.png`, png(960, 600, bg, r));
  const link = (await call('GET', `/events/${old}/client-link`)).json() as { client: string };
  await app.inject({ method: 'POST', url: `/api/c/${link.client}/feedback`, payload: { name: 'مدير التسويق، عميل تجريبي أ', rating: 5, comment: 'من أول يوم لحد الفك كل حاجة كانت متظبطة. الصفحة اللي كنا بنتابع منها وفّرت علينا تليفونات كتير، والمعرض طلع أحلى من التصميمات.', allowPublish: true } });
  const q = await B(`/purchases/${pr}/quotes`, { partyId: flo, total: 6900, days: 2 }); await B(`/purchases/${pr}/quotes`, { partyId: snd, total: 7600, days: 1 }); await B(`/purchases/${pr}/order`, { quoteId: q, expectedAt: t(1, 12) });

  // شؤون العاملين: ملف لكل واحد في الفريق، وحضور النهارده، وطلب أجازة
  const staff = [[mona, 'منى', 'مدير فعاليات', 'التشغيل', 18000], [kar, 'كريم', 'منسق تنفيذ', 'التشغيل', 9500], [sara, 'سارة', 'مصممة', 'التصميم', 11000], [omar, 'عمر', 'منسق لوجستيات', 'التشغيل', 8500]] as const;
  const H = as(await login('rana', 'demo-1234')), E: Record<string, number> = {};
  for (const [uid, name, jobTitle, department, baseSalary] of staff) E[name] = await H('/hr/employees', { name, userId: uid, jobTitle, department, contract: 'full', baseSalary, allowances: 750, workStart: '09:00', workEnd: '17:00', hiredAt: t(-400, 12) });
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date()), at = (h: number, m: number) => new Date(`${today}T${String(h - 2).padStart(2, '0')}:${String(m).padStart(2, '0')}:00Z`).toISOString();
  await H(`/hr/employees/${E['منى']}/attendance`, { day: today, inAt: at(8, 52) }); await H(`/hr/employees/${E['كريم']}/attendance`, { day: today, inAt: at(9, 41) }); await H(`/hr/employees/${E['سارة']}/attendance`, { day: today, inAt: at(9, 5) });
  await as(await login('omar', 'demo-1234'))('/hr/leaves', { type: 'annual', from: t(8, 12), to: t(9, 12), reason: 'ظرف عائلي' });
  await app.close();
  console.log('الداتا التجريبية جاهزة. اليوزرات في README');
}
