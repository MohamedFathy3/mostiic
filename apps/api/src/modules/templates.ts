import type { FastifyInstance } from 'fastify';
import { asc, desc, eq, sql } from 'drizzle-orm';
import { FromTemplateIn, SECTION, TemplateIn, type Me } from '@mostiic/shared';
import type { Db } from '../db/client.ts';
import { clientItems, events, reservations, stock, tasks, templates, timeline } from '../db/schema.ts';
import { notFound } from '../core/errors.ts';
import { allow, pid } from '../core/http.ts';
import type { Notify } from './notify.ts';
import type { EventService } from './events.ts';
import type { StockService } from './stock.ts';

type Section = keyof typeof SECTION;
/** المواعيد كلها بالدقايق من بداية الإيفنت: سالب يعني قبله */
export type TplTask = { key: string; title: string; section: Section; at: number | null; dep?: string | null; notes?: string | null; needsPhoto?: boolean; needsReview?: boolean };
export type TplData = { tasks: TplTask[]; timeline: { at: number; title: string }[]; items: { title: string; details?: string | null; qty: number; unitPrice: number; optional?: boolean }[]; stock: { itemId: number; name: string; qty: number }[] };

const H = 60, D = 24 * H;
const T = (key: string, title: string, section: Section, at: number | null, dep?: string, x: Partial<TplTask> = {}): TplTask => ({ key, title, section, at, dep: dep ?? null, ...x });
/** قوالب جاهزة أول ما السيستم يشتغل، وتقدر تعدّل عليها أو تمسحها */
export const STARTERS: { name: string; description: string; data: TplData }[] = [
  { name: 'فرح', description: 'من أول اجتماع مع العروسين لحد تسليم الصور', data: {
    tasks: [T('a', 'اجتماع مع العروسين وتحديد الستايل والألوان', 'decor', -30 * D, undefined, { needsReview: true }), T('b', 'تصميم الكوشة والمدخل والترابيزات', 'decor', -25 * D, 'a'), T('c', 'موافقة العروسين على التصميمات', 'decor', -20 * D, 'b'),
      T('d', 'بعت التصميمات للورش', 'decor', -19 * D, 'c'), T('e', 'حجز الكراسي والترابيزات من المخزن', 'furniture', -14 * D), T('f', 'تأكيد الإضاءة والصوت والدي جي', 'light', -7 * D), T('g', 'متابعة تصنيع الكوشة', 'decor', -5 * D, 'd'),
      T('h', 'طباعة اللوحات وكروت الترابيزات', 'print', -3 * D, 'c'), T('i', 'تحميل العربيات', 'ops', -10 * H, 'e'), T('j', 'تركيب الكوشة والديكور', 'decor', -6 * H, 'g', { needsPhoto: true }), T('k', 'رص الترابيزات والكراسي حسب المخطط', 'furniture', -5 * H, 'i'),
      T('l', 'اختبار الإضاءة والصوت', 'light', -2 * H, 'j'), T('m', 'مراجعة نهائية للمكان', 'ops', -1 * H, 'k', { needsReview: true, needsPhoto: true }), T('n', 'تصوير الفرح', 'media', 0), T('o', 'الفك وتحميل المرتجع', 'ops', 6 * H, undefined, { needsPhoto: true }), T('p', 'تسليم الصور والريل للعروسين', 'media', 3 * D, 'n')],
    timeline: [{ at: -60, title: 'وصول فريق MOSTIIC ومراجعة أخيرة' }, { at: 0, title: 'استقبال المعازيم' }, { at: 60, title: 'زفة العروسين' }, { at: 90, title: 'الرقصة الأولى' }, { at: 180, title: 'العشا' }, { at: 270, title: 'تقطيع التورتة' }, { at: 330, title: 'الختام' }],
    items: [{ title: 'الكوشة والمدخل', details: 'تصميم وتصنيع وتركيب وفك', qty: 1, unitPrice: 80000 }, { title: 'ديكور الترابيزات', details: 'ورد ومفارش وسنترات', qty: 30, unitPrice: 1500 }, { title: 'كراسي بالتلبيس', qty: 300, unitPrice: 150 }, { title: 'إضاءة وصوت ودي جي', qty: 1, unitPrice: 45000 }, { title: 'إدارة وتنسيق يوم الفرح', qty: 1, unitPrice: 25000 },
      { title: 'تصوير فوتو وفيديو', qty: 1, unitPrice: 30000, optional: true }, { title: 'ركن تصوير', qty: 1, unitPrice: 15000, optional: true }, { title: 'دخلة شماريخ وفلاشات', qty: 1, unitPrice: 12000, optional: true }],
    stock: [] } },
  { name: 'مؤتمر', description: 'مسرح وشاشات وتسجيل حضور وجلسات', data: {
    tasks: [T('a', 'تحديد المتطلبات وعدد الحضور مع العميل', 'ops', -21 * D, undefined, { needsReview: true }), T('b', 'تصميم الهوية والبانرات والبادجات', 'print', -18 * D, 'a'), T('c', 'موافقة العميل على التصميمات', 'print', -15 * D, 'b'),
      T('d', 'حجز المسرح والشاشات والصوت', 'light', -14 * D, 'a'), T('e', 'طباعة البانرات والبادجات', 'print', -5 * D, 'c'), T('f', 'تجهيز قوايم الحضور والتسجيل', 'ops', -3 * D, 'a'), T('g', 'تحميل العربيات', 'ops', -8 * H, 'd'),
      T('h', 'تركيب المسرح والشاشات', 'decor', -6 * H, 'g', { needsPhoto: true }), T('i', 'اختبار الصوت والعرض والميكروفونات', 'light', -2 * H, 'h'), T('j', 'بروفة مع المتحدثين', 'ops', -1 * H, 'i', { needsReview: true }), T('k', 'تصوير الجلسات', 'media', 0), T('l', 'الفك وتحميل المرتجع', 'ops', 9 * H, undefined, { needsPhoto: true })],
    timeline: [{ at: -90, title: 'فتح التسجيل' }, { at: 0, title: 'الافتتاح والكلمة الترحيبية' }, { at: 30, title: 'الجلسة الأولى' }, { at: 120, title: 'استراحة قهوة' }, { at: 150, title: 'الجلسة التانية' }, { at: 240, title: 'الغدا' }, { at: 300, title: 'الجلسة الختامية' }],
    items: [{ title: 'المسرح والخلفية', qty: 1, unitPrice: 90000 }, { title: 'شاشات LED', qty: 2, unitPrice: 25000 }, { title: 'صوت وميكروفونات', qty: 1, unitPrice: 20000 }, { title: 'بانرات ومطبوعات', qty: 1, unitPrice: 18000 }, { title: 'بادجات بالأسماء', qty: 300, unitPrice: 25 }, { title: 'تسجيل الحضور وفريق الاستقبال', qty: 1, unitPrice: 15000 },
      { title: 'بث مباشر', qty: 1, unitPrice: 25000, optional: true }, { title: 'ترجمة فورية', qty: 1, unitPrice: 30000, optional: true }],
    stock: [] } },
  { name: 'إطلاق منتج', description: 'عرض المنتج والمسرح والميديا', data: {
    tasks: [T('a', 'فهم المنتج والرسالة مع العميل', 'ops', -21 * D, undefined, { needsReview: true }), T('b', 'فكرة الإطلاق والتصميمات', 'decor', -17 * D, 'a'), T('c', 'موافقة العميل على الفكرة والتصميمات', 'decor', -14 * D, 'b'),
      T('d', 'تصنيع ستاند عرض المنتج', 'decor', -10 * D, 'c'), T('e', 'تجهيز فيديو الإطلاق والشاشات', 'media', -5 * D, 'c'), T('f', 'إضاءة المسرح ولحظة الكشف', 'light', -3 * D, 'c'), T('g', 'المطبوعات وهدايا الضيوف', 'print', -3 * D, 'c'),
      T('h', 'التركيب', 'decor', -6 * H, 'd', { needsPhoto: true }), T('i', 'بروفة لحظة الكشف', 'ops', -2 * H, 'h', { needsReview: true }), T('j', 'تغطية الميديا والريل', 'media', 0), T('k', 'الفك', 'ops', 5 * H, undefined, { needsPhoto: true }), T('l', 'تسليم الريل للعميل', 'media', 2 * D, 'j')],
    timeline: [{ at: -45, title: 'وصول الضيوف والإعلام' }, { at: 0, title: 'الترحيب' }, { at: 20, title: 'فيديو الإطلاق' }, { at: 30, title: 'لحظة الكشف عن المنتج' }, { at: 45, title: 'تجربة المنتج والتصوير' }, { at: 120, title: 'الختام' }],
    items: [{ title: 'فكرة الإطلاق والتصميمات', qty: 1, unitPrice: 40000 }, { title: 'ستاند عرض المنتج', qty: 1, unitPrice: 70000 }, { title: 'المسرح وإضاءة لحظة الكشف', qty: 1, unitPrice: 60000 }, { title: 'شاشات وفيديو الإطلاق', qty: 1, unitPrice: 45000 }, { title: 'إدارة وتشغيل اليوم', qty: 1, unitPrice: 30000 },
      { title: 'ريل وتغطية سوشيال', qty: 1, unitPrice: 25000, optional: true }, { title: 'هدايا الضيوف', qty: 100, unitPrice: 350, optional: true }],
    stock: [] } },
];

export class TemplateService {
  constructor(private db: Db, private notify: Notify, private stock: StockService, private eventsSvc: EventService) {}
  async starters() { const [r] = await this.db.select({ n: sql<number>`count(*)` }).from(templates); if (!Number(r?.n)) for (const s of STARTERS) await this.db.insert(templates).values({ ...s, data: JSON.stringify(s.data) }); }
  async list() { return (await this.db.select().from(templates).orderBy(desc(templates.used), asc(templates.id))).map(({ data, ...t }) => { const d = JSON.parse(data) as TplData; return { ...t, tasks: d.tasks.length, timeline: d.timeline.length, items: d.items.length, stock: d.stock.length }; }); }
  async get(id: number) { const [t] = await this.db.select().from(templates).where(eq(templates.id, id)); if (!t) throw notFound('القالب'); return { ...t, data: JSON.parse(t.data) as TplData }; }
  async remove(id: number) { await this.db.delete(templates).where(eq(templates.id, id)); this.notify.changed(null, 'templates'); }
  async rename(id: number, body: unknown) { const v = TemplateIn.partial().parse(body); await this.get(id); await this.db.update(templates).set(v).where(eq(templates.id, id)); this.notify.changed(null, 'templates'); }

  /** يحوّل إيفنت ناجح لقالب: المهام بالترتيب ومواعيدها نسبةً لبداية الإيفنت */
  async fromEvent(eventId: number, body: unknown) {
    const v = TemplateIn.parse(body), [e] = await this.db.select().from(events).where(eq(events.id, eventId)); if (!e) throw notFound('الإيفنت');
    const [ts, tl, items, rs] = await Promise.all([
      this.db.select().from(tasks).where(eq(tasks.eventId, eventId)).orderBy(asc(tasks.id)), this.db.select().from(timeline).where(eq(timeline.eventId, eventId)).orderBy(asc(timeline.at)),
      this.db.select().from(clientItems).where(eq(clientItems.eventId, eventId)).orderBy(asc(clientItems.sort)),
      this.db.select({ itemId: reservations.itemId, qty: reservations.qty, name: stock.name }).from(reservations).innerJoin(stock, eq(stock.id, reservations.itemId)).where(eq(reservations.eventId, eventId)),
    ]);
    const start = e.startsAt.getTime(), min = (d: Date | null) => (d ? Math.round((d.getTime() - start) / 6e4) : null);
    // ترتيب يخلّي المهمة اللي بتستنى تيجي بعد اللي مستنياها
    const done = new Set<number>(), order: typeof ts = [];
    const visit = (t: (typeof ts)[number], seen = new Set<number>()) => { if (done.has(t.id) || seen.has(t.id)) return; seen.add(t.id); const dep = ts.find((x) => x.id === t.dependsOnId); if (dep) visit(dep, seen); done.add(t.id); order.push(t); };
    ts.forEach((t) => visit(t));
    const data: TplData = {
      tasks: order.map((t) => ({ key: `t${t.id}`, title: t.title, section: t.section, at: min(t.dueAt), dep: t.dependsOnId && done.has(t.dependsOnId) ? `t${t.dependsOnId}` : null, notes: t.notes, needsPhoto: t.needsPhoto, needsReview: t.needsReview })),
      timeline: tl.map((x) => ({ at: min(x.at)!, title: x.title })), items: items.map((i) => ({ title: i.title, details: i.details, qty: i.qty, unitPrice: i.unitPrice, optional: i.optional })), stock: rs.map((r) => ({ itemId: r.itemId, name: r.name, qty: r.qty })),
    };
    const r = await this.db.insert(templates).values({ ...v, data: JSON.stringify(data) }); this.notify.changed(null, 'templates');
    return Number(r.lastInsertRowid);
  }

  /** يطبّق القالب على إيفنت: كل حاجة بتتظبط على ميعاد الإيفنت ده */
  async apply(me: Me, eventId: number, templateId: number) {
    const t = await this.get(templateId), [e] = await this.db.select().from(events).where(eq(events.id, eventId)); if (!e) throw notFound('الإيفنت');
    const start = e.startsAt.getTime(), at = (m: number | null) => (m === null ? null : new Date(start + m * 6e4));
    this.db.transaction((tx) => {
      const ids = new Map<string, number>();
      for (const k of t.data.tasks) {
        const id = Number(tx.insert(tasks).values({ eventId, title: k.title, section: k.section, dueAt: at(k.at), dependsOnId: k.dep ? ids.get(k.dep) ?? null : null, notes: k.notes ?? null, needsPhoto: !!k.needsPhoto, needsReview: !!k.needsReview }).run().lastInsertRowid);
        ids.set(k.key, id);
      }
      for (const x of t.data.timeline) tx.insert(timeline).values({ eventId, at: at(x.at)!, title: x.title }).run();
      const [m] = tx.select({ n: sql<number>`coalesce(max(${clientItems.sort}), 0)` }).from(clientItems).where(eq(clientItems.eventId, eventId)).all();
      t.data.items.forEach((i, n) => tx.insert(clientItems).values({ eventId, title: i.title, details: i.details ?? null, qty: i.qty, unitPrice: i.unitPrice, optional: !!i.optional, sort: Number(m?.n ?? 0) + n + 1 }).run());
      tx.update(templates).set({ used: sql`${templates.used} + 1` }).where(eq(templates.id, templateId)).run();
    }, { behavior: 'immediate' });
    // المخزن بيتحجز واحدة واحدة، واللي مش متاح بيرجع في الرد بدل ما يوقف الباقي
    const short: string[] = [], from = new Date(start - 864e5), to = new Date(e.endsAt.getTime() + 864e5);
    for (const s of t.data.stock) { try { await this.stock.reserve(me, s.itemId, { eventId, qty: s.qty, fromAt: from.toISOString(), toAt: to.toISOString() }); } catch (x) { short.push(`${s.name}: ${(x as Error).message}`); } }
    await this.notify.log(eventId, me.id, `طبّق قالب ${t.name}`); this.notify.changed(eventId, 'finance', 'stock');
    return { tasks: t.data.tasks.length, timeline: t.data.timeline.length, items: t.data.items.length, stock: t.data.stock.length - short.length, short };
  }
  async create(me: Me, body: unknown) {
    const { templateId } = FromTemplateIn.parse(body), id = await this.eventsSvc.create(me, body);
    return { id, ...(await this.apply(me, id, templateId)) };
  }
}

export function templateRoutes(app: FastifyInstance, s: TemplateService) {
  const manage = { preHandler: allow('manage') }, ok = { ok: true };
  app.get('/templates', { preHandler: allow('team') }, async () => s.list());
  app.get('/templates/:id', { preHandler: allow('team') }, async (req) => s.get(pid(req)));
  app.patch('/templates/:id', manage, async (req) => { await s.rename(pid(req), req.body); return ok; });
  app.delete('/templates/:id', manage, async (req) => { await s.remove(pid(req)); return ok; });
  app.post('/events/:id/save-template', manage, async (req) => ({ id: await s.fromEvent(pid(req), req.body) }));
  app.post('/events/:id/apply-template', manage, async (req) => s.apply(req.me, pid(req), FromTemplateIn.parse(req.body).templateId));
  app.post('/events/from-template', manage, async (req) => s.create(req.me, req.body));
}
