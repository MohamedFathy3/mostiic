import { LOCALE } from '../lib/lang';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { NewEventIn, STAGE } from '@mostiic/shared';
import { api, post } from '../lib/api';
import { day, num } from '../lib/format';
import { client, useCan, useGet } from '../lib/live';
import type { EvRow, User } from '../lib/types';
import { Empty, FormButton, Icon, Load, PageHead, Prog, type Field } from '../ui/kit';
import { toast } from '../ui/toast';
import type { Tpl } from './Templates';

export const eventFields = (users: User[], money: boolean): Field[] => [
  { name: 'title', label: 'اسم الإيفنت' }, { name: 'clientName', label: 'العميل', half: true }, { name: 'clientPhone', label: 'تليفون العميل', half: true }, { name: 'startsAt', label: 'البداية', type: 'datetime', half: true }, { name: 'endsAt', label: 'النهاية', type: 'datetime', half: true },
  { name: 'venue', label: 'المكان', half: true }, { name: 'venueContact', label: 'المسؤول في المكان', half: true }, { name: 'venueNotes', label: 'المقاسات ومواعيد الدخول والخروج', type: 'area' }, { name: 'managerId', label: 'مدير الفعالية', type: 'select', none: 'لسه محدش', options: users.filter((u) => u.active && ['admin', 'manager'].includes(u.role)).map((u) => [u.id, u.name]) },
  ...(money ? [{ name: 'contractValue', label: 'الاتفاق مع العميل (ج.م)', type: 'number', half: true }, { name: 'budget', label: 'ميزانية التنفيذ (ج.م)', type: 'number', half: true }] as Field[] : []), { name: 'notes', label: 'ملاحظات', type: 'area' },
];
/** أول ما الإيد تقرّب من الكارت بنجيب بياناته، فيفتح على طول */
const warm = (id: number) => { for (const [k, p] of [[['ev', id], ''], [['ev', id, 'board'], '/board'], [['ev', id, 'tasks'], '/tasks']] as const) void client.prefetchQuery({ queryKey: k, queryFn: () => api(`/events/${id}${p}`) }); };
export default function Events() {
  const tpl = useGet<Tpl[]>(['templates'], '/templates'), [old, setOld] = useState(false), [cal, setCal] = useState(false), can = useCan(), nav = useNavigate(), q = useGet<EvRow[]>(['events', +old], `/events${old ? '?archived=1' : ''}`), u = useGet<User[]>(['users'], '/users');
  return <div className="grid gap-6"><PageHead icon="events" title={old ? 'الأرشيف' : 'الإيفنتات'}><button className="btn" aria-pressed={cal} onClick={() => setCal(!cal)}><Icon name={cal ? 'home' : 'events'} />{cal ? 'قايمة' : 'تقويم'}</button><button className="btn" onClick={() => setOld(!old)}><Icon name="archive" />{old ? 'الشغالة' : 'الأرشيف'}</button>{can('manage') && <FormButton label="إيفنت جديد" icon="add" cls="btn btn-primary" fields={[{ name: 'templateId', label: 'ابدأ من قالب', type: 'select', none: 'من غير قالب، هبدأ من الصفر', options: (tpl.data ?? []).map((t) => ({ id: t.id, name: t.name, sub: `${t.tasks} مهمة، ${t.items} بند في العرض` })), hint: 'المهام وجدول اليوم وبنود العرض بتنزل لوحدها بمواعيد محسوبة من يوم الإيفنت' }, ...eventFields(u.data ?? [], can('money'))]} schema={NewEventIn} submit="اعمل الإيفنت" onSend={(v) => (v.templateId ? post<{ id: number; short: string[] }>('/events/from-template', v) : post('/events', v))} onDone={(r) => { if (r.short?.length) toast(`مش كل حاجات المخزن اتحجزت: ${r.short.join('، ')}`, true); nav(`/events/${r.id}`); }} />}</PageHead>
    <Load q={q}>{(es) => cal ? <Calendar es={es} /> : es.length ? <div className="cards">{es.map((e) => <Link key={e.id} to={`/events/${e.id}`} className="card" onPointerEnter={() => warm(e.id)} onFocus={() => warm(e.id)}><div className="row between"><span className="tag blue">{STAGE[e.stage]}</span><span className="mut">{day(e.startsAt)}</span></div><h2>{e.title}</h2><p className="mut">{e.clientName}{e.venue && `، ${e.venue}`}</p><Prog n={e.done} of={e.total} /><div className="row small"><span>{e.total ? `${num(e.done)} من ${num(e.total)} مهمة` : 'لسه مفيش مهام'}</span>{e.late > 0 && !old && <span className="tag red">{e.late} متأخر</span>}</div></Link>)}</div> : <Empty text={old ? 'الأرشيف فاضي' : 'لسه مفيش إيفنتات'} />}</Load></div>;
}
function Calendar({ es }: { es: EvRow[] }) {
  const [m, setM] = useState(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1); }), first = (m.getDay() + 1) % 7, n = new Date(m.getFullYear(), m.getMonth() + 1, 0).getDate(), go = (k: number) => setM(new Date(m.getFullYear(), m.getMonth() + k, 1));
  return <div className="stack"><div className="row"><button className="btn" onClick={() => go(-1)}>اللي قبله</button><h2>{m.toLocaleDateString(LOCALE, { month: 'long', year: 'numeric' })}</h2><button className="btn" onClick={() => go(1)}>اللي بعده</button></div>
    <div className="cal">{['سبت', 'حد', 'اتنين', 'تلات', 'أربع', 'خميس', 'جمعة'].map((d) => <b key={d}>{d}</b>)}{Array.from({ length: first }, (_, i) => <span key={'x' + i} />)}{Array.from({ length: n }, (_, i) => { const a = new Date(m.getFullYear(), m.getMonth(), i + 1), b = new Date(m.getFullYear(), m.getMonth(), i + 2); return <div key={i} className={a.toDateString() === new Date().toDateString() ? 'now' : ''}>{i + 1}{es.filter((e) => new Date(e.startsAt) < b && new Date(e.endsAt) > a).map((e) => <Link key={e.id} to={`/events/${e.id}`} title={e.title}>{e.title}</Link>)}</div>; })}</div></div>;
}
