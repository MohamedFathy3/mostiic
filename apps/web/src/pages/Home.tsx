import { LOCALE } from '../lib/lang';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { EXPENSE_CAT, ExpenseIn, STAGE, TASK_STATUS } from '@mostiic/shared';
import { post } from '../lib/api';
import { ago, day, egp, isLate } from '../lib/format';
import { useCan, useGet, useMe } from '../lib/live';
import type { EvRow, Task } from '../lib/types';
import { DataTable, Empty, FormButton, Icon, Load, Stats } from '../ui/kit';
import { AreaChart, GroupedBars, Ring, SplitBar } from '../ui/charts';
import { MyDay } from './Hr';
import { TaskRow } from '../ui/tasks';

type Wait = { id: number; title: string; eventId: number; event: string; party: string; at: string };
type Dash = { mine: { open: number; late: number; blocked: number; doneWeek: number }; trend: { day: string; done: number }[]; scope: 'all' | 'mine'; mix: { status: keyof typeof TASK_STATUS; n: number }[]; review: number;
  money: { months: { month: string; revenue: number; cost: number; profit: number }[]; cashIn: number; cashOut: number; receivable: number; owed: number; profitYear: number } | null };

const STATUS_COLOR: Record<keyof typeof TASK_STATUS, string> = { todo: '#cbd5e1', doing: '#257de0', review: '#f2a600', blocked: '#dc2626', done: '#16a34a' };
const dayLabel = (d: string) => new Intl.DateTimeFormat(LOCALE, { day: 'numeric', month: 'short' }).format(new Date(`${d}T12:00`));
const monthLabel = (m: string) => new Intl.DateTimeFormat(LOCALE, { month: 'short' }).format(new Date(`${m}-15T12:00`));
const greet = () => { const h = +new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hour12: false, timeZone: 'Africa/Cairo' }).format(new Date()); return h < 12 ? 'صباح الخير' : h < 18 ? 'مساء النور' : 'مساء الخير'; };

/** عدّاد للإيفنت الجاي بيتحدّث كل دقيقة */
function Until({ at }: { at: string }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 60_000); return () => clearInterval(t); }, []);
  const ms = Math.max(0, +new Date(at) - now), d = Math.floor(ms / 864e5), h = Math.floor((ms % 864e5) / 36e5);
  return <span className="num">{ms ? (d ? `${d} يوم و${h} ساعة` : `${h} ساعة`) : 'النهارده'}</span>;
}

export default function Home() {
  const can = useCan(), { data: me } = useMe(), q = useGet<Task[]>(['mine', 'tasks'], '/tasks/mine'), w = useGet<Wait[]>(['review'], '/jobs/waiting', can('manage')), c = useGet<{ given: number; spent: number; left: number }>(['custody'], '/custody'), evs = useGet<EvRow[]>(['events', 0], '/events');
  const pr = useGet<{ pending: number }>(['purchases', 'stats'], '/purchases/stats', can('approve')), d = useGet<Dash>(['dash'], '/dashboard');
  const upcoming = (evs.data ?? []).filter((e) => !isLate(e.endsAt)).sort((a, b) => +new Date(a.startsAt) - +new Date(b.startsAt)), next = upcoming[0];
  const x = d.data, week = x ? x.trend.slice(-7).reduce((a, t) => a + t.done, 0) : 0, lastWeek = x ? x.trend.slice(0, 7).reduce((a, t) => a + t.done, 0) : 0;
  return <div className="grid gap-7">
    <section className="relative overflow-hidden rounded-[1.5rem] p-6 text-white sm:p-8" style={{ background: 'radial-gradient(700px 300px at 100% 0, rgb(255 255 255 / .18), transparent 60%), linear-gradient(135deg, var(--color-primary), var(--color-primary-dark))', boxShadow: 'var(--shadow-lift)' }}>
      <span className="pointer-events-none absolute -bottom-24 -start-16 size-72 rounded-full bg-white/8" /><span className="pointer-events-none absolute -top-10 end-1/3 size-32 rounded-full bg-white/6" />
      <div className="relative flex flex-wrap items-end justify-between gap-6"><div className="grid gap-1"><p className="text-sm text-white/75">{new Intl.DateTimeFormat(LOCALE, { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date())}</p><h1 className="text-3xl text-white sm:text-4xl">{greet()}، {me?.name}</h1>
        <p className="text-white/85">{x ? (x.mine.open ? <>عليك <b>{x.mine.open}</b> مهمة{x.mine.late ? <>، منهم <b>{x.mine.late}</b> متأخرة</> : '، ومفيش حاجة متأخرة'}</> : 'مفيش مهام عليك، يومك رايق') : ' '}</p></div>
        {next && <Link to={`/events/${next.id}`} className="grid min-w-56 gap-1 rounded-2xl bg-white/12 px-5 py-4 text-white no-underline ring-1 ring-white/20 backdrop-blur transition hover:bg-white/18"><span className="text-xs text-white/70">الإيفنت الجاي بعد</span><b className="text-2xl"><Until at={next.startsAt} /></b><span className="text-sm text-white/85">{next.title}</span></Link>}</div></section>
    <MyDay />
    {pr.data && (pr.data.pending > 0 && can('approve')) && <Link to="/purchases" className="box flex items-center justify-between gap-4 border-primary/30 no-underline"><span className="flex items-center gap-3"><span className="grid size-10 place-items-center rounded-xl bg-primary/10 text-primary"><Icon name="buy" /></span><span><b className="text-slate-800">{pr.data.pending} طلب شراء مستني موافقتك</b><span className="mut block text-sm">افتح المشتريات وراجعهم</span></span></span><Icon name="prev" /></Link>}
    {x && <Stats items={[{ icon: 'tasks', title: 'مهام عليك', value: x.mine.open, main: true, note: x.mine.blocked ? `${x.mine.blocked} فيها مشكلة` : undefined }, { icon: 'clock', title: 'متأخر', value: x.mine.late, bad: x.mine.late > 0 }, { icon: 'check', title: 'خلّصتها الأسبوع ده', value: x.mine.doneWeek }, can('manage') ? { icon: 'approve', title: 'مستني موافقتك', value: x.review + (w.data?.length ?? 0), note: `${x.review} مهمة، ${w.data?.length ?? 0} شغل ورش`, bad: x.review + (w.data?.length ?? 0) > 0 } : !!c.data?.given && { icon: 'hand', title: 'العهدة اللي معاك', value: egp(c.data.left), note: `صرفت ${egp(c.data.spent)}` }]} />}

    {x && <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
      <section className="box grid gap-3"><div className="flex flex-wrap items-start justify-between gap-3"><div><h2>{x.scope === 'all' ? 'الشغل اللي خلص' : 'اللي خلّصته'}</h2><p className="mut text-sm">مهام اتقفلت كل يوم، آخر 14 يوم</p></div>
        <div className="text-end"><b className="num text-2xl text-slate-800">{week}</b><span className="mut text-sm"> الأسبوع ده</span>{lastWeek > 0 && <p className={`text-xs ${week >= lastWeek ? 'text-green-700' : 'text-danger'}`}>{week >= lastWeek ? '▲' : '▼'} {Math.abs(Math.round(((week - lastWeek) / lastWeek) * 100))}% عن اللي قبله</p>}</div></div>
        <AreaChart data={x.trend.map((t) => ({ x: t.day, y: t.done }))} label={dayLabel} unit="مهمة" /></section>
      {x.mix.length > 0 ? <section className="box grid gap-4"><div><h2>المهام في الإيفنتات الشغالة</h2><p className="mut text-sm">{x.mix.reduce((a, m) => a + m.n, 0)} مهمة</p></div>
        <SplitBar parts={(['done', 'doing', 'review', 'blocked', 'todo'] as const).map((s) => ({ name: TASK_STATUS[s], n: x.mix.find((m) => m.status === s)?.n ?? 0, color: STATUS_COLOR[s] }))} /></section>
        : <section className="box grid gap-3"><h2>أسبوعك</h2><div className="flex items-center gap-4"><Ring value={x.mine.doneWeek} of={x.mine.doneWeek + x.mine.open} size={84} /><p className="text-sm text-slate-600">خلّصت <b>{x.mine.doneWeek}</b> مهمة الأسبوع ده، وفاضلك <b>{x.mine.open}</b>.</p></div></section>}
    </div>}

    {x?.money && <section className="grid gap-4"><div className="flex items-end justify-between"><h2>الفلوس</h2><Link className="link text-sm" to="/reports">تقرير الشهر</Link></div>
      <Stats items={[{ icon: 'bag', title: 'دخل الشهر ده', value: egp(x.money.cashIn), note: `اتدفع ${egp(x.money.cashOut)} لورش وموردين` }, { icon: 'bill', title: 'باقي على العملاء', value: egp(x.money.receivable) }, { icon: 'parties', title: 'مستحق للورش والموردين', value: egp(x.money.owed), bad: x.money.owed > 0 }, { icon: 'chart', title: `مكسب ${new Date().getFullYear()}`, value: egp(x.money.profitYear), main: true }]} />
      <div className="box grid gap-2"><div><h3 className="font-bold">إيراد وتكلفة ومكسب الإيفنتات</h3><p className="mut text-sm">آخر 6 شهور، حسب شهر الإيفنت</p></div>
        <GroupedBars data={x.money.months.map((m) => ({ x: m.month, revenue: m.revenue, cost: m.cost, profit: m.profit }))} series={[{ key: 'revenue', name: 'الإيراد', color: '#257de0' }, { key: 'cost', name: 'التكلفة', color: '#f47230' }, { key: 'profit', name: 'المكسب', color: '#00b894' }]} label={monthLabel} fmt={egp} /></div></section>}

    {upcoming.length > 0 && <section className="grid gap-3"><div className="flex items-end justify-between"><h2>الإيفنتات الجاية</h2><Link className="link text-sm" to="/calendar">التقويم</Link></div>
      <div className="grid gap-4 [grid-template-columns:repeat(auto-fill,minmax(15rem,1fr))]">{upcoming.slice(0, 4).map((e) => { const p = e.total ? e.done / e.total : 0; return <Link key={e.id} to={`/events/${e.id}`} className="card no-underline"><div className="flex items-start justify-between gap-3"><div className="min-w-0"><span className="tag blue">{STAGE[e.stage]}</span><h3 className="mt-2 truncate font-bold text-slate-800">{e.title}</h3><p className="mut text-sm">{day(e.startsAt)}</p></div><Ring value={e.done} of={e.total} size={58} color={e.late ? '#dc2626' : 'var(--color-primary)'} /></div>
        <p className="text-xs text-slate-500">{e.total ? `${e.done} من ${e.total} مهمة` : 'لسه مفيش مهام'}{e.late > 0 && <span className="text-danger">، {e.late} متأخرة</span>}{p === 1 && e.total > 0 && <span className="text-green-700">، كله جاهز</span>}</p></Link>; })}</div></section>}

    {!!w.data?.length && <section className="grid gap-2"><h2>شغل ورش مستني موافقتك</h2><DataTable rows={w.data} cols={[{ head: 'الشغلانة', cell: (r) => r.title }, { head: 'الورشة', cell: (r) => r.party }, { head: 'الإيفنت', cell: (r) => r.event }, { head: 'اتبعت', cell: (r) => ago(r.at) }, { head: '', cell: (r) => <Link className="btn btn-primary" to={`/events/${r.eventId}/jobs`}>قارن بالتصميم</Link> }]} /></section>}
    <section className="grid gap-3"><div className="row between"><h2>مهامي</h2>{!!c.data?.given && <Spend evs={evs.data ?? []} />}</div><Load q={q}>{(l) => l.length ? <ul className="grid gap-2.5">{l.map((t) => <TaskRow key={t.id} t={t} all={l} showEvent />)}</ul> : <Empty text="مفيش مهام عليك دلوقتي"><Link className="btn" to="/events">شوف الإيفنتات</Link></Empty>}</Load></section>
  </div>;
}
const Spend = ({ evs }: { evs: EvRow[] }) => <FormButton label="سجّل مصروف" icon="bill" cls="btn btn-primary" fields={[{ name: 'eventId', label: 'الإيفنت', type: 'select', options: evs.map((e) => [e.id, e.title]) }, { name: 'title', label: 'اتصرف في إيه' }, { name: 'amount', label: 'المبلغ', type: 'number', half: true }, { name: 'category', label: 'النوع', type: 'select', options: EXPENSE_CAT, half: true }, { name: 'spentAt', label: 'التاريخ', type: 'date' }]} init={{ spentAt: new Date().toISOString() }} schema={ExpenseIn} submit="سجّل" onSend={({ eventId, ...v }) => post(`/events/${eventId}/expenses`, v)} />;
