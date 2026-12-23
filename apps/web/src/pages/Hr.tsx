import { LOCALE } from '../lib/lang';
import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Link, NavLink, useParams } from 'react-router-dom';
import { AttendanceIn, CONTRACT, EmployeeIn, EmployeePatch, LEAVE_STATUS, LEAVE_TYPE, LeaveIn, SALARY_KIND, SalaryItemIn } from '@mostiic/shared';
import { del, patch, post } from '../lib/api';
import { day, egp, num, time } from '../lib/format';
import { getPos, mapUrl } from '../lib/geo';
import { toast } from '../ui/toast';
import { useCan, useDo, useGet } from '../lib/live';
import type { User } from '../lib/types';
import { DataTable, Empty, Files, FormButton, Icon, Load, Modal, PageHead, Stats, Sure, type Field } from '../ui/kit';

type Today = 'in' | 'late' | 'out' | 'absent' | 'leave';
type Emp = { id: number; name: string; userId: number | null; username: string | null; jobTitle: string | null; department: string | null; phone: string | null; nationalId: string | null; hiredAt: string | null; contract: keyof typeof CONTRACT; contractEnd: string | null; baseSalary?: number; allowances?: number; annualLeave: number; workStart: string; workEnd: string; notes: string | null; active: boolean; today: Today; inLat?: number | null; inLng?: number | null; inAcc?: number | null; outLat?: number | null; outLng?: number | null; outAcc?: number | null; inAt: string | null; outAt: string | null; lateMin: number };
type Geo = { inLat?: number | null; inLng?: number | null; inAcc?: number | null; outLat?: number | null; outLng?: number | null; outAcc?: number | null };
type Att = Geo & { id: number; day: string; inAt: string | null; outAt: string | null; lateMin: number; note: string | null };
type Leave = { id: number; employeeId: number; name?: string; type: keyof typeof LEAVE_TYPE; fromDay: string; toDay: string; days: number; hours: number | null; reason: string | null; status: keyof typeof LEAVE_STATUS };
type Item = { id: number; employeeId: number; name?: string; month: string; kind: keyof typeof SALARY_KIND; amount: number; note: string | null };
type Slip = { id: number; employeeId: number; name?: string; jobTitle?: string | null; month?: string; status?: string; base: number; allowances: number; bonus: number; deductions: number; advance: number; lateMin: number; late: number; unpaidDays: number; unpaid: number; net: number; paid: boolean };
type EmpFull = Omit<Emp, 'today' | 'inAt' | 'outAt' | 'lateMin'> & { leaves: Leave[]; attendance: Att[]; items: Item[]; slips: Slip[]; balance: { total: number; used: number; left: number } };
type Run = { month: string; run: { status: 'draft' | 'closed' } | null; lines: Slip[]; items: Item[]; total: number; paid: number };
export type MyHr = { id: number; name: string; jobTitle: string | null; workStart: string; workEnd: string; today: Att | null; balance: { total: number; used: number; left: number }; leaves: Leave[]; slips: (Slip & { month: string })[] } | null;

const TODAY: Record<Today, [string, string]> = { in: ['حاضر', 'ok'], late: ['متأخر', 'red'], out: ['انصرف', ''], absent: ['لسه مجاش', ''], leave: ['أجازة', 'blue'] };
const LTONE = { pending: 'blue', approved: 'ok', rejected: 'red' } as const;
const thisMonth = () => new Date().toISOString().slice(0, 7);
const monthName = (m: string) => new Intl.DateTimeFormat(LOCALE, { month: 'long', year: 'numeric' }).format(new Date(`${m}-15`));
const leaveText = (l: Leave) => l.type === 'permission' ? `${day(l.fromDay)}، ${l.hours} ساعة` : l.days > 1 ? `${day(l.fromDay)} لـ ${day(l.toDay)} (${l.days} يوم)` : day(l.fromDay);
export const leaveFields: Field[] = [{ name: 'type', label: 'النوع', type: 'select', options: LEAVE_TYPE }, { name: 'from', label: 'من', type: 'date', half: true }, { name: 'to', label: 'لحد', type: 'date', half: true }, { name: 'hours', label: 'عدد الساعات (للإذن بس)', type: 'number' }, { name: 'reason', label: 'السبب', type: 'area' }];

function empFields(users: User[], pay: boolean): Field[] {
  return [{ name: 'name', label: 'الاسم' }, { name: 'jobTitle', label: 'الوظيفة', half: true }, { name: 'department', label: 'القسم', half: true }, { name: 'phone', label: 'الموبايل', half: true }, { name: 'nationalId', label: 'الرقم القومي', half: true },
    { name: 'userId', label: 'اليوزر بتاعه على السيستم', type: 'select', none: 'مالوش يوزر', options: users.map((u) => ({ id: u.id, name: u.name, sub: u.username })), hint: 'عشان يسجّل حضوره ويطلب أجازة من حسابه' },
    { name: 'contract', label: 'نوع العقد', type: 'select', options: CONTRACT, half: true }, { name: 'hiredAt', label: 'تاريخ التعيين', type: 'date', half: true }, { name: 'contractEnd', label: 'نهاية العقد', type: 'date', half: true }, { name: 'annualLeave', label: 'رصيد الأجازات في السنة', type: 'number', half: true },
    { name: 'workStart', label: 'ميعاد الحضور', half: true, hint: 'زي 09:00' }, { name: 'workEnd', label: 'ميعاد الانصراف', half: true, hint: 'زي 17:00' },
    ...(pay ? [{ name: 'baseSalary', label: 'المرتب الأساسي (ج.م)', type: 'number', half: true }, { name: 'allowances', label: 'البدلات (ج.م)', type: 'number', half: true }] as Field[] : []), { name: 'notes', label: 'ملاحظات', type: 'area' }];
}

export default function Hr() {
  const can = useCan(), { tab = can('hr') ? 'team' : 'payroll' } = useParams();
  const tabs = [can('hr') && ['team', 'employee', 'الموظفين'], can('hr') && ['leaves', 'leave', 'الأجازات'], can('payroll') && ['payroll', 'payroll', 'المرتبات']].filter(Boolean) as [string, 'employee', string][];
  return <div className="grid gap-6"><PageHead icon="hr" title="شؤون العاملين" note="الموظفين والحضور والأجازات والمرتبات في مكان واحد">{tab === 'team' && can('hr') && <NewEmployee />}</PageHead>
    <nav className="tabs w-fit">{tabs.map(([k, i, n]) => <NavLink key={k} to={`/hr/${k}`} className={tab === k ? 'active' : ''}><Icon name={i} cls="size-4.5" />{n}</NavLink>)}</nav>
    {tab === 'leaves' ? <Leaves /> : tab === 'payroll' ? <Payroll /> : <Team />}</div>;
}
function NewEmployee() {
  const users = useGet<User[]>(['users'], '/users'), can = useCan();
  return <FormButton label="موظف جديد" icon="userAdd" cls="btn btn-primary" fields={empFields(users.data ?? [], can('payroll'))} init={{ contract: 'full', workStart: '09:00', workEnd: '17:00', annualLeave: 21 }} schema={EmployeeIn} submit="ضيف" onSend={(v) => post('/hr/employees', v)} />;
}
function Team() {
  const q = useGet<Emp[]>(['hr', 'employees'], '/hr/employees'), pay = useCan()('payroll');
  return <Load q={q}>{(l) => { const on = l.filter((e) => e.active), c = (t: Today) => on.filter((e) => e.today === t).length;
    return <><Stats items={[{ icon: 'fingerprint', title: 'حاضرين النهارده', value: `${c('in') + c('late') + c('out')} من ${on.length}`, main: true }, { icon: 'clock', title: 'متأخرين', value: c('late'), bad: c('late') > 0 }, { icon: 'leave', title: 'في أجازة', value: c('leave') }, { icon: 'danger', title: 'لسه مجوش', value: c('absent'), bad: c('absent') > 0 }]} />
      <DataTable rows={l} find="دوّر بالاسم أو الوظيفة" search={(e) => `${e.name} ${e.jobTitle ?? ''} ${e.department ?? ''}`} empty="ضيف أول موظف" cols={[
        { head: 'الموظف', cell: (e) => <Link to={`/hr/employees/${e.id}`} className="flex items-center gap-3 no-underline"><Avatar name={e.name} /><span><b className={`font-semibold ${e.active ? 'text-slate-800' : 'text-slate-400 line-through'}`}>{e.name}</b><span className="mut block text-xs">{e.jobTitle ?? CONTRACT[e.contract]}{e.department && `، ${e.department}`}</span></span></Link> },
        { head: 'النهارده', cell: (e) => e.active ? <span className={`tag ${TODAY[e.today][1]}`}>{TODAY[e.today][0]}{e.today === 'late' && ` ${e.lateMin} د`}</span> : <span className="tag">مش شغال</span> },
        { head: 'حضر', cell: (e) => (e.inAt ? <At at={e.inAt} lat={e.inLat} lng={e.inLng} acc={e.inAcc} /> : '') }, { head: 'انصرف', cell: (e) => (e.outAt ? <At at={e.outAt} lat={e.outLat} lng={e.outLng} acc={e.outAcc} /> : '') },
        { head: 'الميعاد', cell: (e) => <bdi className="num">{e.workStart} – {e.workEnd}</bdi> },
        ...(pay ? [{ head: 'المرتب', num: true, cell: (e: Emp) => egp((e.baseSalary ?? 0) + (e.allowances ?? 0)) }] : []),
        { head: '', cell: (e) => <Link className="btn" to={`/hr/employees/${e.id}`}>الملف</Link> }]} /></>; }}</Load>;
}
/** الساعة ومعاها المكان على الخريطة والدقة بالمتر، أو إنه اتسجل من غير موقع */
export const At = ({ at, lat, lng, acc }: { at: string; lat?: number | null; lng?: number | null; acc?: number | null }) => <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-0.5"><span className="num">{time(at)}</span>{lat != null && lng != null ? <a className="inline-flex items-center gap-1 text-xs text-primary no-underline hover:underline" href={mapUrl(lat, lng)} target="_blank" rel="noreferrer" title={`${lat}, ${lng}`}><Icon name="pin" cls="size-3.5" />الموقع{acc != null && <span className="mut">±{acc}م</span>}</a> : <span className="tag text-[0.7rem]">من غير موقع</span>}</span>;
export const Avatar = ({ name, big }: { name: string; big?: boolean }) => <span className={`grid shrink-0 place-items-center rounded-full bg-gradient-to-br from-primary to-primary-dark font-bold text-white ${big ? 'size-16 text-2xl' : 'size-10'}`} aria-hidden>{name.trim()[0]}</span>;

function Leaves() {
  const q = useGet<{ pending: Leave[]; recent: Leave[] }>(['hr', 'leaves'], '/hr/leaves');
  return <Load q={q}>{(d) => <div className="grid gap-6"><section className="grid gap-2"><h2>مستنية موافقتك</h2>{d.pending.length ? d.pending.map((l) => <LeaveRow key={l.id} l={l} decide />) : <Empty text="مفيش طلبات أجازة مستنية" />}</section>
    <section className="grid gap-2"><h2>آخر الأجازات</h2>{d.recent.length ? d.recent.map((l) => <LeaveRow key={l.id} l={l} />) : <p className="mut text-sm">مفيش.</p>}</section></div>}</Load>;
}
function LeaveRow({ l, decide, cancel }: { l: Leave; decide?: boolean; cancel?: boolean }) {
  const yes = useDo(() => post(`/hr/leaves/${l.id}/approve`), [['hr']], 'اتوافق على الأجازة'), no = useDo(() => post(`/hr/leaves/${l.id}/reject`), [['hr']], 'اترفضت'), rm = useDo(() => del(`/hr/leaves/${l.id}`), [['hr']], 'الطلب اتلغى');
  return <div className="item"><div className="flex items-center gap-3">{l.name && <Avatar name={l.name} />}<div><b className="font-semibold">{l.name && `${l.name}، `}{LEAVE_TYPE[l.type]}</b><p className="mut text-sm">{leaveText(l)}{l.reason && `، ${l.reason}`}</p></div></div>
    <div className="flex items-center gap-2">{decide ? <><button className="btn btn-primary" disabled={yes.isPending} onClick={() => yes.mutate()}><Icon name="approve" />وافق</button><button className="btn btn-danger" disabled={no.isPending} onClick={() => no.mutate()}><Icon name="reject" />ارفض</button></> : <span className={`tag ${LTONE[l.status]}`}>{LEAVE_STATUS[l.status]}</span>}{cancel && l.status === 'pending' && <Sure cls="btn-link" label="الغي" onYes={() => rm.mutate()} />}</div></div>;
}

function Payroll() {
  const [m, setM] = useState(thisMonth()), q = useGet<Run>(['hr', 'payroll', m], `/hr/payroll/${m}`), emps = useGet<Emp[]>(['hr', 'employees'], '/hr/employees');
  const gen = useDo(() => post('/hr/payroll', { month: m }), [['hr']], 'المرتبات اتحسبت'), close = useDo(() => post(`/hr/payroll/${m}/close`), [['hr']], 'الشهر اتقفل'), can = useCan();
  return <div className="grid gap-5"><div className="row between"><label className="flex items-center gap-3 text-sm">الشهر<input type="month" className="field w-48" value={m} onChange={(e) => e.target.value && setM(e.target.value)} /></label>
    <Load q={q}>{(r) => <div className="row">{r.run?.status !== 'closed' && <FormButton label="مكافأة / خصم / سلفة" icon="add" fields={[{ name: 'employeeId', label: 'الموظف', type: 'select', options: (emps.data ?? []).filter((e) => e.active).map((e) => ({ id: e.id, name: e.name, sub: e.jobTitle ?? undefined })) }, { name: 'kind', label: 'النوع', type: 'select', options: SALARY_KIND, half: true }, { name: 'amount', label: 'المبلغ (ج.م)', type: 'number', half: true }, { name: 'note', label: 'السبب' }]} fixed={{ month: m }} init={{ kind: 'bonus' }} schema={SalaryItemIn} submit="ضيف" onSend={(v) => post('/hr/salary-items', v)} />}
      {r.run?.status !== 'closed' && <button className="btn btn-primary" disabled={gen.isPending} onClick={() => gen.mutate()}><Icon name="payroll" />{r.run ? 'احسب تاني' : 'احسب المرتبات'}</button>}
      {r.run?.status === 'draft' && <Sure cls="btn" label="اقفل الشهر" ask="بعد القفل مفيش تعديل. متأكد؟" onYes={() => close.mutate()} />}</div>}</Load></div>
    <Load q={q}>{(r) => <><Stats items={[{ icon: 'payroll', title: `مرتبات ${monthName(m)}`, value: egp(r.total), main: true, note: r.run ? (r.run.status === 'closed' ? 'الشهر مقفول' : 'لسه مسودة، تقدر تعدّل') : 'لسه متحسبتش' }, { icon: 'check', title: 'اتصرف', value: egp(r.paid) }, { icon: 'bill', title: 'باقي يتصرف', value: egp(r.total - r.paid), bad: r.total - r.paid > 0 }, { icon: 'users', title: 'موظفين', value: r.lines.length }]} />
      {r.lines.length ? <DataTable rows={r.lines} find="دوّر بالاسم" search={(x) => x.name ?? ''} cols={[
        { head: 'الموظف', cell: (x) => <Link className="font-semibold no-underline" to={`/hr/employees/${x.employeeId}`}>{x.name}<span className="mut block text-xs font-medium">{x.jobTitle}</span></Link> },
        { head: 'الأساسي + البدلات', num: true, cell: (x) => egp(x.base + x.allowances) }, { head: 'إضافي', num: true, cell: (x) => (x.bonus ? <span className="text-green-700">+{num(x.bonus)}</span> : '') },
        { head: 'خصومات', num: true, cell: (x) => { const d = x.deductions + x.advance + x.late + x.unpaid; return d ? <span className="red" title={`خصم ${x.deductions}، سلفة ${x.advance}، تأخير ${x.lateMin} د = ${x.late}، ${x.unpaidDays} يوم من غير مرتب = ${x.unpaid}`}>−{num(d)}</span> : ''; } },
        { head: 'الصافي', num: true, cell: (x) => <b className="text-slate-800">{egp(x.net)}</b> },
        { head: '', cell: (x) => <Paid x={x} closed={r.run?.status === 'closed'} can={can('payroll')} /> }]} /> : <Empty text="دوس «احسب المرتبات» عشان السيستم يحسب الشهر من الحضور والأجازات والمكافآت" />}
      {r.items.length > 0 && <section className="grid gap-2"><h2>إضافات وخصومات الشهر</h2>{r.items.map((i) => <ItemRow key={i.id} i={i} closed={r.run?.status === 'closed'} />)}</section>}</>}</Load></div>;
}
function Paid({ x, closed, can }: { x: Slip; closed: boolean; can: boolean }) {
  const m = useDo((paid: boolean) => post(`/hr/payroll-lines/${x.id}/paid`, { paid }), [['hr']]);
  if (x.paid) return <button className="tag ok" disabled={!can} onClick={() => m.mutate(false)} title="دوس عشان تلغي">اتصرف</button>;
  return closed && can ? <button className="btn" onClick={() => m.mutate(true)}><Icon name="send" />اتصرف</button> : <span className="mut text-xs">{closed ? '' : 'اقفل الشهر الأول'}</span>;
}
function ItemRow({ i, closed }: { i: Item; closed: boolean }) {
  const rm = useDo(() => del(`/hr/salary-items/${i.id}`), [['hr']], 'اتمسح');
  return <div className="item"><div><b className="font-semibold">{i.name && `${i.name}، `}{SALARY_KIND[i.kind]} {egp(i.amount)}</b><p className="mut text-sm">{monthName(i.month)}{i.note && `، ${i.note}`}</p></div>{!closed && <Sure cls="btn-link" label="امسح" onYes={() => rm.mutate()} />}</div>;
}

/** ملف الموظف: بياناته وورقه وحضوره وأجازاته ومرتباته */
export function EmployeePage() {
  const { id } = useParams(), q = useGet<EmpFull>(['hr', 'emp', +id!], `/hr/employees/${id}`), can = useCan(), users = useGet<User[]>(['users'], '/users', can('hr')), [tab, setTab] = useState('att');
  return <Load q={q}>{(e) => <div className="grid gap-6">
    <div className="box flex flex-wrap items-center gap-5"><Avatar name={e.name} big /><div className="grid flex-1 gap-1"><h1 className="flex items-center gap-3">{e.name}{!e.active && <span className="tag red">مش شغال</span>}</h1><p className="mut text-sm">{[e.jobTitle, e.department, CONTRACT[e.contract], e.hiredAt && `من ${day(e.hiredAt)}`].filter(Boolean).join('، ')}</p>
      <p className="flex flex-wrap gap-x-6 gap-y-1 text-sm">{e.phone && <a className="link" href={`tel:${e.phone}`} dir="ltr">{e.phone}</a>}<span>الميعاد <bdi className="num">{e.workStart} – {e.workEnd}</bdi></span>{e.username && <span>اليوزر <bdi>{e.username}</bdi></span>}{e.contractEnd && <span>العقد بيخلص {day(e.contractEnd)}</span>}</p></div>
      {(can('hr') || can('payroll')) && <FormButton label="عدّل" icon="edit" title="تعديل بيانات الموظف" fields={[...empFields(users.data ?? [], can('payroll')), ...(can('hr') ? [{ name: 'active', label: 'لسه شغال معانا', type: 'check' } as Field] : [])]} init={e} schema={EmployeePatch} submit="احفظ" onSend={(v) => patch(`/hr/employees/${e.id}`, v)} />}</div>
    <Stats items={[{ icon: 'leave', title: 'رصيد الأجازات', value: `${e.balance.left} يوم`, main: true, note: `من ${e.balance.total}، استخدم ${e.balance.used}` }, { icon: 'clock', title: 'دقايق تأخير الشهر ده', value: e.attendance.filter((a) => a.day.startsWith(thisMonth())).reduce((s, a) => s + a.lateMin, 0) }, { icon: 'fingerprint', title: 'أيام حضور الشهر ده', value: e.attendance.filter((a) => a.day.startsWith(thisMonth())).length }, e.baseSalary !== undefined && { icon: 'payroll', title: 'المرتب الشهري', value: egp(e.baseSalary + (e.allowances ?? 0)) }]} />
    <nav className="tabs w-fit">{([['att', 'fingerprint', 'الحضور'], ['leaves', 'leave', 'الأجازات'], ['docs', 'paper', 'الورق'], ...(e.baseSalary !== undefined ? [['pay', 'payroll', 'المرتبات']] : [])] as [string, 'paper', string][]).map(([k, i, n]) => <a key={k} href={`#${k}`} className={tab === k ? 'active' : ''} onClick={(x) => { x.preventDefault(); setTab(k); }}><Icon name={i} cls="size-4.5" />{n}</a>)}</nav>
    {tab === 'att' && <section className="grid gap-3"><div className="row between"><h2>آخر شهرين</h2>{can('hr') && <FormButton label="سجّل / صحّح يوم" icon="edit" fields={[{ name: 'day', label: 'اليوم (سنة-شهر-يوم)', hint: 'زي 2026-12-20' }, { name: 'inAt', label: 'الحضور', type: 'datetime', half: true }, { name: 'outAt', label: 'الانصراف', type: 'datetime', half: true }, { name: 'note', label: 'ملاحظة' }]} init={{ day: new Date().toISOString().slice(0, 10) }} schema={AttendanceIn} submit="احفظ" onSend={(v) => post(`/hr/employees/${e.id}/attendance`, v)} />}</div>
      <DataTable rows={e.attendance} empty="لسه مفيش حضور متسجل" cols={[{ head: 'اليوم', cell: (a) => day(a.day) }, { head: 'حضر', cell: (a) => (a.inAt ? <At at={a.inAt} lat={a.inLat} lng={a.inLng} acc={a.inAcc} /> : '') }, { head: 'انصرف', cell: (a) => (a.outAt ? <At at={a.outAt} lat={a.outLat} lng={a.outLng} acc={a.outAcc} /> : <span className="mut">لسه</span>) }, { head: 'تأخير', cell: (a) => (a.lateMin ? <span className="tag red">{a.lateMin} دقيقة</span> : <span className="tag ok">في الميعاد</span>) }, { head: 'ملاحظة', cell: (a) => a.note ?? '' }]} /></section>}
    {tab === 'leaves' && <section className="grid gap-3"><div className="row between"><h2>الأجازات والأذونات</h2>{can('hr') && <FormButton label="سجّل أجازة" icon="add" fields={leaveFields} init={{ type: 'annual' }} schema={LeaveIn} submit="سجّل" onSend={(v) => post(`/hr/employees/${e.id}/leaves`, v)} />}</div>{e.leaves.length ? e.leaves.map((l) => <LeaveRow key={l.id} l={l} decide={l.status === 'pending' && can('hr')} />) : <Empty text="مخدش أجازات" />}</section>}
    {tab === 'docs' && <section className="grid gap-2"><h2>العقد والبطاقة والورق</h2><Files entity="employee" id={e.id} kind="paper" label="ارفع ورقة" /></section>}
    {tab === 'pay' && <section className="grid gap-3"><h2>قسايم المرتب</h2>{e.slips.length ? <DataTable rows={e.slips} cols={[{ head: 'الشهر', cell: (s) => monthName(s.month!) }, { head: 'الأساسي + البدلات', num: true, cell: (s) => egp(s.base + s.allowances) }, { head: 'إضافي', num: true, cell: (s) => (s.bonus ? `+${num(s.bonus)}` : '') }, { head: 'خصومات', num: true, cell: (s) => { const d = s.deductions + s.advance + s.late + s.unpaid; return d ? `−${num(d)}` : ''; } }, { head: 'الصافي', num: true, cell: (s) => <b>{egp(s.net)}</b> }, { head: '', cell: (s) => <span className={`tag ${s.paid ? 'ok' : s.status === 'closed' ? 'blue' : ''}`}>{s.paid ? 'اتصرف' : s.status === 'closed' ? 'مستني الصرف' : 'مسودة'}</span> }]} /> : <Empty text="لسه مفيش مرتبات محسوبة" />}
      {e.items.length > 0 && <><h3 className="font-bold">إضافات وخصومات</h3>{e.items.map((i) => <ItemRow key={i.id} i={i} closed={false} />)}</>}</section>}
  </div>}</Load>;
}

/** كارت في الرئيسية: الحضور والانصراف ورصيد الأجازات وطلب أجازة وقسايم المرتب */
export function MyDay() {
  const q = useGet<MyHr>(['hr', 'me'], '/hr/me'), clock = useClock();
  const me = q.data;
  if (!me) return null;
  const t = me.today, done = !!t?.outAt, mine = me.leaves.slice(0, 3);
  return <section className="box relative grid gap-5 overflow-hidden lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
    <span className="pointer-events-none absolute -top-24 -start-24 size-64 rounded-full bg-primary/5" />
    <div className="relative flex flex-wrap items-center gap-5"><button className={`grid size-24 shrink-0 place-items-center rounded-full text-white transition active:scale-95 disabled:opacity-60 ${t?.inAt && !done ? 'bg-gradient-to-br from-amber-500 to-amber-600 shadow-[0_14px_30px_-12px_rgb(217_119_6/.8)]' : 'bg-gradient-to-br from-primary to-primary-dark shadow-[0_14px_30px_-12px_rgb(26_101_164/.9)]'}`} disabled={done || clock.busy} onClick={() => void clock.go()} aria-label={t?.inAt ? 'سجّل انصراف' : 'سجّل حضور'}><span className="grid justify-items-center gap-1 text-sm font-semibold"><Icon name="fingerprint" cls="size-9" />{clock.busy ? 'بيحدد موقعك…' : done ? 'خلصت' : t?.inAt ? 'انصراف' : 'حضور'}</span></button>
      <div className="grid gap-1"><h2>{done ? 'يومك خلص، شكرًا' : t?.inAt ? 'إنت في الشغل دلوقتي' : 'صباح الخير، سجّل حضورك'}</h2><p className="mut text-sm">ميعادك <bdi className="num">{me.workStart} – {me.workEnd}</bdi></p>
        {t?.inAt && <p className="text-sm">حضرت {time(t.inAt)}{t.outAt && `، انصرفت ${time(t.outAt)}`}{t.lateMin > 0 && <span className="tag red ms-2">متأخر {t.lateMin} دقيقة</span>}</p>}</div></div>
    <div className="relative grid content-start gap-3 border-slate-100 lg:border-s lg:ps-5"><div className="row between"><span className="text-sm">رصيد أجازاتك: <b className="num text-lg text-slate-800">{me.balance.left}</b> <span className="mut">من {me.balance.total} يوم</span></span><FormButton label="اطلب أجازة" icon="leave" cls="btn btn-primary" fields={leaveFields} init={{ type: 'annual' }} schema={LeaveIn} submit="ابعت الطلب" onSend={(v) => post('/hr/leaves', v)} /></div>
      <span className="prog"><i style={{ width: `${me.balance.total ? (me.balance.left / me.balance.total) * 100 : 0}%` }} /></span>
      {mine.map((l) => <LeaveRow key={l.id} l={l} cancel />)}
      {me.slips[0] && <p className="text-sm">آخر مرتب: <b>{egp(me.slips[0].net)}</b> <span className="mut">({monthName(me.slips[0].month)}{me.slips[0].paid ? '، اتصرف' : ''})</span></p>}</div>
  </section>;
}

/** الحضور والانصراف: بياخد مكان الموبايل الأول، والساعة بتتسجل من السيرفر عشان محدش يغيّرها */
export function useClock() {
  const qc = useQueryClient(), [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    try {
      const p = await getPos(), r = await post<{ action: 'in' | 'out'; lateMin: number; at: string; located: boolean }>('/hr/clock', 'error' in p ? {} : p);
      toast(`${r.action === 'in' ? 'اتسجل حضورك' : 'اتسجل انصرافك'} الساعة ${time(r.at)}${r.action === 'in' && r.lateMin ? `، متأخر ${r.lateMin} دقيقة` : ''}${r.located ? '، بموقعك' : ''}`);
      if ('error' in p) toast(p.error, true);
      void qc.invalidateQueries({ queryKey: ['hr'] });
      return true;
    } catch (e) { toast(e instanceof Error ? e.message : 'حصلت مشكلة', true); return false; } finally { setBusy(false); }
  };
  return { go, busy };
}

const FRIDAY = 5, PROMPT = 'mostiic-clock-asked';
/** أول ما الموظف يفتح السيستم ولسه ماسجّلش حضور النهارده، بيظهرله زرار الحضور على طول */
export function ClockPrompt() {
  const q = useGet<MyHr>(['hr', 'me'], '/hr/me'), clock = useClock(), today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date());
  const [asked, setAsked] = useState(() => { try { return sessionStorage.getItem(PROMPT) === today; } catch { return false; } });
  const me = q.data, close = () => { try { sessionStorage.setItem(PROMPT, today); } catch { /* مش مهم */ } setAsked(true); };
  const weekday = new Date(`${today}T12:00:00+02:00`).getUTCDay(), off = me?.leaves.some((l) => l.status === 'approved' && l.type !== 'permission' && l.fromDay <= today && l.toDay >= today);
  if (!me || asked || me.today?.inAt || weekday === FRIDAY || off) return null;
  return <Modal title="صباح الخير" onClose={close}><div className="grid justify-items-center gap-4 py-2 text-center">
    <button className="grid size-32 place-items-center rounded-full bg-gradient-to-br from-primary to-primary-dark text-white shadow-[0_18px_40px_-14px_rgb(26_101_164/.9)] transition active:scale-95 disabled:opacity-60" disabled={clock.busy} onClick={() => void clock.go().then((ok) => ok && close())}><span className="grid justify-items-center gap-1 font-semibold"><Icon name="fingerprint" cls="size-12" />{clock.busy ? 'بيحدد موقعك…' : 'سجّل حضوري'}</span></button>
    <p className="text-sm text-slate-600">ميعادك <bdi className="num">{me.workStart}</bdi>. السيستم هيسجّل الساعة دلوقتي ومكانك، فاسمح للمتصفح بالموقع لما يسألك.</p>
    <button className="btn-link text-sm" onClick={close}>بعدين</button></div></Modal>;
}
