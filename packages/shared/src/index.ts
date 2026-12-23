import { z } from 'zod';

/* ---------- القيم الثابتة وأسماؤها بالعربي: مصدر واحد للسيرفر والداشبورد ---------- */
const keys = <T extends Record<string, string>>(o: T) => Object.keys(o) as [keyof T & string, ...(keyof T & string)[]];

export const ROLE = { admin: 'الإدارة', accountant: 'محاسب', manager: 'مدير فعالية', store: 'مسؤول مخازن', member: 'فريق', workshop: 'ورشة', hr: 'شؤون العاملين', purchaser: 'مشتريات' } as const;
export const STAGE = { request: 'طلب العميل', design: 'التصميم والموافقة', prep: 'التجهيز', setup: 'التركيب', handover: 'التسليم', live: 'تشغيل اليوم', closing: 'الفك والحساب', closed: 'انتهى' } as const;
export const SECTION = { decor: 'ديكور', furniture: 'فرش وكراسي', light: 'إضاءة وصوت', print: 'مطبوعات ولوحات', media: 'ميديا', ops: 'نقل وتشغيل' } as const;
export const TASK_STATUS = { todo: 'لسه', doing: 'شغال', blocked: 'فيه مشكلة', review: 'مستني مراجعة', done: 'تم' } as const;
export const VERSION_STATUS = { pending: 'مستني العميل', approved: 'العميل وافق', rejected: 'محتاج تعديل' } as const;
export const JOB_STATUS = { sent: 'اتبعت', seen: 'الورشة استلمت', submitted: 'مستني موافقتك', rework: 'مرجّع للتعديل', approved: 'مطابق', delivered: 'وصل' } as const;
export const SUPPLY_STATUS = { agreed: 'متفق', confirmed: 'اتأكد', arrived: 'وصل' } as const;
export const PARTY_TYPE = { workshop: 'ورشة', supplier: 'مورد' } as const;
export const MOVE_TYPE = { in: 'دخول', out: 'خروج', return: 'رجوع', loss: 'فقد', repair: 'اتصلح', scrap: 'تكهين' } as const;
export const OWNER = { own: 'ملكنا', client: 'ملك العميل' } as const;
export const EXPENSE_CAT = { transport: 'نقل', labor: 'عمالة', food: 'أكل', material: 'خامات', other: 'مصاريف تانية' } as const;
export const PAY_METHOD = { cash: 'كاش', bank: 'تحويل بنكي', wallet: 'محفظة', cheque: 'شيك' } as const;
export const FILE_KIND = { photo: 'صورة', design: 'تصميم', contract: 'عقد', quote: 'كوتيشن', invoice: 'فاتورة', receipt: 'إيصال', handover: 'محضر تسليم', media: 'ميديا', voice: 'تسجيل صوتي', client: 'صور للعميل', other: 'ملف' } as const;
export const ENTITY = ['event', 'task', 'design', 'job', 'stock', 'expense', 'payment', 'request', 'quote', 'po', 'invoice', 'employee'] as const;
export const PR_STATUS = { pending: 'مستني موافقة', approved: 'اتوافق', rejected: 'اترفض', ordered: 'اتطلب', done: 'وصل' } as const;
export const PO_STATUS = { open: 'مستني التوريد', partial: 'وصل جزء', received: 'وصل كله', cancelled: 'اتلغى' } as const;
export const CONTRACT = { full: 'دوام كامل', part: 'دوام جزئي', freelance: 'بالقطعة' } as const;
export const LEAVE_TYPE = { annual: 'اعتيادي', sick: 'مرضي', unpaid: 'من غير مرتب', permission: 'إذن ساعات' } as const;
export const LEAVE_STATUS = { pending: 'مستني الموافقة', approved: 'اتوافق', rejected: 'اترفض' } as const;
export const SALARY_KIND = { bonus: 'مكافأة', deduction: 'خصم', advance: 'سلفة' } as const;
/** الأجازة الأسبوعية (0 الحد ... 5 الجمعة، 6 السبت) ومدة السماح في التأخير بالدقايق */
export const WORK = { tz: 'Africa/Cairo', weekend: [5], grace: 15 } as const;
export const MONEY_KINDS: readonly string[] = ['contract', 'quote', 'invoice', 'receipt'];

export type Role = keyof typeof ROLE;
export const CAN = {
  team: ['admin', 'accountant', 'manager', 'store', 'member', 'hr', 'purchaser'],
  manage: ['admin', 'manager'],
  money: ['admin', 'accountant'],
  store: ['admin', 'manager', 'store'],
  admin: ['admin'],
  workshop: ['workshop'],
  approve: ['admin', 'manager'],
  buy: ['admin', 'accountant', 'purchaser'],
  receive: ['admin', 'purchaser', 'store'],
  hr: ['admin', 'hr'],
  payroll: ['admin', 'accountant', 'hr'],
  sell: ['admin', 'manager', 'accountant'],
  audit: ['admin'],
} satisfies Record<string, Role[]>;
export type Ability = keyof typeof CAN;
export const can = (role: Role, a: Ability) => (CAN[a] as Role[]).includes(role);

/* ---------- حقول مشتركة ---------- */
const empty = (v: unknown) => (v === '' || v === null ? null : v);
const text = (max = 200) => z.string().trim().min(1, 'الخانة دي مطلوبة').max(max);
const optText = (max = 2000) => z.preprocess(empty, z.string().trim().max(max).nullable()).optional();
export const id = z.coerce.number().int().positive();
const optId = z.preprocess(empty, id.nullable()).optional();
const date = z.preprocess((v) => (v === '' || v === null ? undefined : v), z.coerce.date({ error: 'اكتب تاريخ صحيح' }));
const optDate = z.preprocess(empty, z.coerce.date({ error: 'اكتب تاريخ صحيح' }).nullable()).optional();
const money = z.coerce.number().min(0, 'المبلغ لازم يكون موجب').max(9_999_999_999).multipleOf(0.01);
const pay = money.refine((n) => n > 0, 'اكتب مبلغ أكبر من صفر');
const qty = z.coerce.number().int('اكتب رقم صحيح').min(1, 'أقل كمية 1').max(1_000_000);
const qty0 = z.coerce.number().int().min(0).max(1_000_000);

/* ---------- المدخلات ---------- */
export const LoginIn = z.object({ username: text(60), password: z.string().min(1, 'اكتب الرقم السري').max(100) });

const password = z.string().min(4, 'أقل حاجة 4 حروف أو أرقام').max(100);
const userShape = z.object({
  name: text(80), username: z.string().trim().toLowerCase().regex(/^[\p{L}\p{N}._-]{3,40}$/u, 'من 3 لـ40 حرف من غير مسافات'),
  email: z.preprocess(empty, z.email('الإيميل مش مظبوط').nullable()).optional(),
  role: z.enum(keys(ROLE)), partyId: optId,
});
const strong = (role: string | undefined, p: string | undefined) => !p || role === 'workshop' || p.length >= 8;
export const UserIn = userShape.extend({ password }).refine((u) => strong(u.role, u.password), { path: ['password'], error: 'لغير الورش: 8 حروف على الأقل' }).refine((u) => u.role !== 'workshop' || u.partyId, { path: ['partyId'], error: 'اختار الورشة' });
export const UserPatch = userShape.partial().extend({ password: z.preprocess((v) => (v === '' ? undefined : v), password.optional()), active: z.boolean().optional() });

export const EventIn = z.object({
  title: text(), clientName: text(), clientPhone: optText(40), venue: optText(300), venueNotes: optText(), venueContact: optText(200),
  startsAt: date, endsAt: date, stage: z.enum(keys(STAGE)).optional(), managerId: optId, notes: optText(5000),
  budget: money.optional(), contractValue: money.optional(), proposalNote: optText(3000),
});
export const EventPatch = EventIn.partial().extend({ archived: z.boolean().optional() });
export const DuplicateIn = EventIn.pick({ title: true, clientName: true, startsAt: true, endsAt: true });
export const TimelineIn = z.object({ at: date, title: text() });

export const TaskIn = z.object({
  title: text(), section: z.enum(keys(SECTION)), assigneeId: optId, dueAt: optDate, dependsOnId: optId, requestId: optId, notes: optText(),
  needsPhoto: z.boolean().optional(), needsReview: z.boolean().optional(),
});
export const TaskPatch = TaskIn.partial();
export const TaskStatusIn = z.object({ status: z.enum(keys(TASK_STATUS)), note: optText(500) });
export const ClientItemIn = z.object({ title: text(200), details: optText(500), optional: z.boolean().optional(), qty: z.coerce.number().int('العدد لازم يكون رقم صحيح').min(1, 'العدد لازم يكون 1 على الأقل').max(100000), unitPrice: money });
export const PLAN_ITEM = { round: 'ترابيزة مدوّرة', rect: 'ترابيزة مستطيلة', chairs: 'صف كراسي', stage: 'مسرح', screen: 'شاشة', light: 'إضاءة', speaker: 'سماعة', bar: 'بوفيه / بار', entrance: 'مدخل', photo: 'ركن تصوير', plant: 'زرع وديكور', label: 'كلام' } as const;
const num = (min: number, max: number) => z.coerce.number().min(min).max(max);
export const PlanItem = z.object({ id: z.string().max(40), type: z.enum(keys(PLAN_ITEM)), x: num(-50, 600), y: num(-50, 600), w: num(0.2, 100), h: num(0.2, 100), rot: num(-360, 360).optional(), label: optText(60), seats: z.coerce.number().int().min(0).max(500).optional() });
export const PlanIn = z.object({ width: num(5, 500), height: num(5, 500), items: z.array(PlanItem).max(1500) });
export const AcceptIn = z.object({ name: text(120), chosen: z.array(id).max(300).default([]), agree: z.literal(true, { error: 'لازم توافق على الشروط' }) });
export const ClientDecisionIn = z.object({ approved: z.boolean(), name: text(120), note: optText(1000) }).refine((v) => v.approved || !!v.note, { path: ['note'], error: 'اكتب التعديل المطلوب' });
export const SignIn = z.object({ name: text(120) });
export const FeedbackIn = z.object({ name: text(120), rating: z.coerce.number().int().min(1, 'اختار تقييم').max(5), comment: optText(1500), allowPublish: z.boolean().default(false) });
export const ClockIn = z.object({ lat: z.coerce.number().min(-90).max(90).optional(), lng: z.coerce.number().min(-180).max(180).optional(), acc: z.coerce.number().min(0).max(1e6).optional() }).refine((v) => (v.lat === undefined) === (v.lng === undefined), { error: 'الموقع ناقص' });
export const TemplateIn = z.object({ name: text(120), description: optText(500) });
export const FromTemplateIn = z.object({ templateId: id });
export const NewEventIn = EventIn.extend({ templateId: optId });
export const CommentIn = z.object({ body: text(2000) });

export const DesignIn = z.object({ title: text(), notes: optText() });
export const VersionIn = z.object({ fileId: id, notes: optText() });
export const DecisionIn = z.object({ approved: z.boolean(), clientName: text(120), note: optText(1000) });

export const PartyIn = z.object({ name: text(), type: z.enum(keys(PARTY_TYPE)), specialty: optText(200), phone: optText(40), email: z.preprocess(empty, z.email('الإيميل مش مظبوط').nullable()).optional(), notes: optText() });
export const RatingIn = z.object({ eventId: id, punctuality: z.coerce.number().int().min(1).max(5), quality: z.coerce.number().int().min(1).max(5), note: optText(500) });

export const JobIn = z.object({ designId: id, partyId: id, title: text(), dims: optText(200), qty, dueAt: date, notes: optText(), price: money.optional() });
export const JobPatch = JobIn.omit({ designId: true, partyId: true }).partial();
export const ReviewIn = z.object({ ok: z.boolean(), note: optText(1000) }).refine((r) => r.ok || r.note, { path: ['note'], error: 'اكتب للورشة إيه اللي يتعدّل' });
export const MessageIn = z.object({ body: optText(2000), fileId: optId }).refine((m) => m.body || m.fileId, { path: ['body'], error: 'اكتب سؤالك أو سجّل صوتك' });

export const SupplyIn = z.object({ partyId: id, title: text(), qty: qty.optional(), dueAt: optDate, status: z.enum(keys(SUPPLY_STATUS)).optional(), notes: optText(), price: money.optional() });

export const StockIn = z.object({ name: text(), category: z.enum(keys(SECTION)), originEventId: optId, qty, location: optText(120), serial: optText(120), owner: z.enum(keys(OWNER)).optional(), notes: optText() });
export const StockPatch = StockIn.omit({ qty: true }).partial();
export const ReserveIn = z.object({ eventId: id, qty, fromAt: date, toAt: date, clientConsent: z.boolean().optional() });
export const OutIn = z.object({ eventId: id, qty, recipient: text(120), note: optText(500) });
export const ReturnIn = z.object({ eventId: id, good: qty0, damaged: qty0, note: optText(500) }).refine((r) => r.good + r.damaged > 0, { path: ['good'], error: 'اكتب رجع كام' });
export const LossIn = z.object({ eventId: id, qty, note: optText(500) });
export const FixIn = z.object({ qty, note: optText(500) });

export const ExtraIn = z.object({ title: text(), amount: pay, approvedBy: text(120), approvedAt: date });
export const PaymentIn = z.object({ direction: z.enum(['in', 'out']), partyId: optId, amount: pay, method: z.enum(keys(PAY_METHOD)), paidAt: date, note: optText(500) })
  .refine((p) => p.direction === 'in' || p.partyId, { path: ['partyId'], error: 'اختار الورشة أو المورد' });
export const ExpenseIn = z.object({ title: text(), category: z.enum(keys(EXPENSE_CAT)), amount: pay, spentAt: date, custodyUserId: optId });
export const AdvanceIn = z.object({ userId: id, kind: z.enum(['give', 'back']), amount: pay, givenAt: date, note: optText(500) });

export const MAX_FILE = 200 * 1024 * 1024;
export const FileIn = z.object({
  eventId: optId, entity: z.enum(ENTITY), entityId: id, kind: z.enum(keys(FILE_KIND)), name: text(200),
  mime: z.string().regex(/^(image\/(jpeg|png|webp|gif|heic)|video\/(mp4|quicktime|webm)|audio\/(webm|mp4|mpeg|ogg|wav|aac)|application\/(pdf|zip|x-zip-compressed|postscript|msword|vnd\.ms-excel|vnd\.openxmlformats-officedocument\.[\w.]+)|image\/vnd\.(adobe\.photoshop|dwg)|text\/plain)$/, 'نوع الملف ده مش مسموح'),
  size: z.coerce.number().int().min(1).max(MAX_FILE, 'أكبر حجم 200 ميجا. الفيديو الخام حط لينكه في الملاحظات'),
});

/* ---------- المشتريات ---------- */
const section = z.preprocess(empty, z.enum(keys(SECTION)).nullable()).optional();
export const PRLineIn = z.object({ name: text(), qty, unit: optText(30), category: section, estPrice: money.optional() });
export const PurchaseRequestIn = z.object({ title: text(), eventId: optId, neededBy: optDate, notes: optText(), lines: z.array(PRLineIn).min(1, 'ضيف صنف واحد على الأقل').max(100) });
export const DecideIn = z.object({ approved: z.boolean(), note: optText(1000) }).refine((d) => d.approved || d.note, { path: ['note'], error: 'اكتب سبب الرفض' });
export const QuoteIn = z.object({ partyId: id, total: pay, days: z.preprocess(empty, z.coerce.number().int().min(0).max(365).nullable()).optional(), notes: optText(1000) });
export const POIn = z.object({ quoteId: id, expectedAt: optDate });
export const ReceiveIn = z.object({ lines: z.array(z.object({ lineId: id, qty: qty0 })).min(1), toStock: z.boolean(), note: optText(500) }).refine((r) => r.lines.some((l) => l.qty > 0), { path: ['lines'], error: 'اكتب الكمية اللي وصلت' });
export const InvoiceIn = z.object({ no: text(60), amount: pay, dueAt: optDate });
export const PurchasePayIn = z.object({ amount: pay, method: z.enum(keys(PAY_METHOD)), paidAt: date, note: optText(500) });

/* ---------- شؤون العاملين ---------- */
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'اكتب الساعة كده 09:00');
export const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'اختار الشهر');
const employeeShape = z.object({
  name: text(120), userId: optId, jobTitle: optText(100), department: optText(100), phone: optText(40), nationalId: optText(30), hiredAt: optDate,
  contract: z.enum(keys(CONTRACT)), contractEnd: optDate, baseSalary: money, allowances: money.optional(), annualLeave: z.coerce.number().int().min(0).max(60).optional(),
  workStart: hhmm.optional(), workEnd: hhmm.optional(), notes: optText(), active: z.boolean().optional(),
});
const shiftOk = (e: { workStart?: string; workEnd?: string }) => !e.workStart || !e.workEnd || e.workEnd > e.workStart;
export const EmployeeIn = employeeShape.refine(shiftOk, { path: ['workEnd'], error: 'ميعاد الانصراف لازم يكون بعد الحضور' });
export const EmployeePatch = employeeShape.partial().refine(shiftOk, { path: ['workEnd'], error: 'ميعاد الانصراف لازم يكون بعد الحضور' });
export const AttendanceIn = z.object({ day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), inAt: optDate, outAt: optDate, note: optText(300) });
export const LeaveIn = z.object({ type: z.enum(keys(LEAVE_TYPE)), from: date, to: date, hours: z.preprocess(empty, z.coerce.number().min(0.5).max(8).nullable()).optional(), reason: optText(500) })
  .refine((l) => l.to >= l.from, { path: ['to'], error: 'آخر يوم لازم يكون بعد أول يوم' }).refine((l) => l.type !== 'permission' || l.hours, { path: ['hours'], error: 'اكتب عدد الساعات' });
export const SalaryItemIn = z.object({ employeeId: id, month, kind: z.enum(keys(SALARY_KIND)), amount: pay, note: optText(300) });
export const PayrollIn = z.object({ month });

/* ---------- شكل البيانات الراجعة ---------- */
export type Me = { id: number; name: string; username: string; role: Role; partyId: number | null };
export type Finance = {
  contract: number; extras: number; revenue: number; budget: number; jobs: number; supplies: number; expenses: number;
  cost: number; profit: number; received: number; clientLeft: number; paidOut: number; purchases: number; purchasesPaid: number; partiesLeft: number; cash: number; budgetUsed: number;
};
