import { LOCALE } from '../lib/lang';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useInfiniteQuery } from '@tanstack/react-query';
import { CONTRACT, EXPENSE_CAT, LEAVE_TYPE, PAY_METHOD, ROLE, SALARY_KIND, SECTION, STAGE, TASK_STATUS, type Finance } from '@mostiic/shared';
import { api } from '../lib/api';
import { day, egp, num, time, when } from '../lib/format';
import { useGet } from '../lib/live';
import type { User } from '../lib/types';
import { DataTable, Empty, Icon, Load, PageHead, Search, Stats, type IconName } from '../ui/kit';

const cairoMonth = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(d).slice(0, 7);
const monthName = (m: string) => new Intl.DateTimeFormat(LOCALE, { month: 'long', year: 'numeric' }).format(new Date(`${m}-15T12:00`));
const shift = (m: string, n: number) => { const [y, mo] = m.split('-').map(Number) as [number, number], d = new Date(Date.UTC(y, mo - 1 + n, 15)); return d.toISOString().slice(0, 7); };
function MonthPick({ m, set }: { m: string; set: (m: string) => void }) {
  return <div className="flex items-center gap-1 rounded-full border border-slate-200/70 bg-white p-1" style={{ boxShadow: 'var(--shadow-soft)' }}><button className="grid size-9 place-items-center rounded-full hover:bg-slate-100" onClick={() => set(shift(m, -1))} aria-label="الشهر اللي فات"><Icon name="left" cls="size-5" /></button><span className="min-w-32 text-center font-semibold">{monthName(m)}</span><button className="grid size-9 place-items-center rounded-full hover:bg-slate-100" onClick={() => set(shift(m, 1))} aria-label="الشهر الجاي"><Icon name="right" cls="size-5" /></button>{m !== cairoMonth() && <button className="btn-link px-3 text-sm" onClick={() => set(cairoMonth())}>النهارده</button>}</div>;
}

/* ---------- تقرير الشهر ---------- */
type Rep = { month: string; events: (Finance & { id: number; title: string; startsAt: string })[]; revenue: number; cost: number; profit: number; payroll: number; cash: { in: number; parties: number; expenses: number; purchases: number; payroll: number; out: number; net: number }; expenses: { category: keyof typeof EXPENSE_CAT; amount: number }[]; topParties: { id: number; name: string; paid: number }[]; lateParties: { id: number; name: string; jobs: number; late: number; days: number }[] };
function Bar({ label, value, max, tone = 'bg-primary', icon }: { label: string; value: number; max: number; tone?: string; icon?: IconName }) {
  return <div className="grid gap-1.5"><div className="flex items-center justify-between gap-3 text-sm"><span className="flex items-center gap-2">{icon && <Icon name={icon} cls="size-4.5 text-slate-400" />}{label}</span><b className="num text-slate-800">{egp(value)}</b></div><span className="block h-2.5 overflow-hidden rounded-full bg-slate-100"><i className={`block h-full rounded-full ${tone}`} style={{ width: `${max ? Math.max(2, (value / max) * 100) : 0}%` }} /></span></div>;
}
export function Reports() {
  const [m, setM] = useState(cairoMonth()), q = useGet<Rep>(['finance', 'report', m], `/reports/${m}`);
  return <div className="grid gap-6"><PageHead icon="chart" title="تقرير الشهر" note="الإيفنتات والمكسب والكاش اللي دخل وخرج، والموردين والورش"><MonthPick m={m} set={setM} /><button className="btn noprint" onClick={() => window.print()}><Icon name="print" />اطبع</button></PageHead>
    <Load q={q}>{(r) => { const flow = [['ورش وموردين', r.cash.parties, 'parties'], ['مصاريف الإيفنتات', r.cash.expenses, 'hand'], ['مشتريات', r.cash.purchases, 'buy'], ['مرتبات', r.cash.payroll, 'payroll']] as const, max = Math.max(r.cash.in, ...flow.map((f) => f[1]));
      return <>
        <Stats items={[{ icon: 'chart', title: 'مكسب إيفنتات الشهر', value: egp(r.profit), main: true, note: `${r.events.length} إيفنت` }, { icon: 'bag', title: 'إيراد الإيفنتات', value: egp(r.revenue) }, { icon: 'bill', title: 'تكلفة الإيفنتات', value: egp(r.cost) }, { icon: 'payroll', title: 'مرتبات الشهر', value: egp(r.payroll), note: 'من شؤون العاملين' }]} />
        <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
          <section className="box grid gap-4"><div className="row between"><h2>الكاش في الشهر</h2><span className={`tag ${r.cash.net < 0 ? 'red' : 'ok'}`}>الصافي {egp(r.cash.net)}</span></div>
            <Bar label="دخل من العملاء" value={r.cash.in} max={max} tone="bg-green-600" icon="bag" />
            {flow.map(([l, v, i]) => <Bar key={l} label={l} value={v} max={max} tone="bg-primary" icon={i} />)}
            <p className="mut border-t border-slate-100 pt-3 text-xs">الكاش بيتحسب بتاريخ الدفع نفسه، مش بتاريخ الإيفنت.</p></section>
          <section className="box grid gap-4"><h2>مصاريف الإيفنتات حسب النوع</h2>{r.expenses.length ? r.expenses.map((x) => <Bar key={x.category} label={EXPENSE_CAT[x.category]} value={x.amount} max={r.expenses[0]!.amount} tone="bg-amber-500" />) : <p className="mut text-sm">مفيش مصاريف الشهر ده.</p>}</section>
        </div>
        <section className="grid gap-2"><h2>إيفنتات الشهر</h2>{r.events.length ? <DataTable rows={r.events} cols={[{ head: 'الإيفنت', cell: (e) => <Link className="font-semibold no-underline hover:text-primary" to={`/events/${e.id}/money`}>{e.title}</Link> }, { head: 'التاريخ', cell: (e) => day(e.startsAt) }, { head: 'الإيراد', num: true, cell: (e) => egp(e.revenue) }, { head: 'التكلفة', num: true, cell: (e) => egp(e.cost) }, { head: 'المكسب', num: true, cell: (e) => <b className={e.profit < 0 ? 'red' : 'text-green-700'}>{egp(e.profit)}</b> }, { head: 'الهامش', num: true, cell: (e) => (e.revenue ? `${Math.round((e.profit / e.revenue) * 100)}%` : '') }, { head: 'العميل باقي عليه', num: true, cell: (e) => <span className={e.clientLeft > 0 ? 'red' : ''}>{egp(e.clientLeft)}</span> }]} /> : <Empty text="مفيش إيفنتات بتبدأ في الشهر ده" />}</section>
        <div className="grid items-start gap-5 lg:grid-cols-2">
          <section className="box grid gap-3"><h2>أكتر اللي اتدفعلهم</h2>{r.topParties.length ? r.topParties.map((p, i) => <div key={p.id} className="flex items-center justify-between gap-3 text-sm"><span className="flex items-center gap-3"><span className="grid size-8 place-items-center rounded-full bg-primary/10 font-bold text-primary">{i + 1}</span>{p.name}</span><b className="num">{egp(p.paid)}</b></div>) : <p className="mut text-sm">مفيش دفعات للورش والموردين الشهر ده.</p>}</section>
          <section className="box grid gap-3"><h2>أكتر الورش اللي بتتأخر</h2><p className="mut -mt-2 text-xs">آخر 3 شهور لحد آخر الشهر ده</p>{r.lateParties.length ? r.lateParties.map((p) => <div key={p.id} className="flex items-center justify-between gap-3 text-sm"><span>{p.name}</span><span className="flex items-center gap-2"><span className="tag red">اتأخرت في {p.late} من {p.jobs}</span><span className="mut">{p.days} يوم تأخير</span></span></div>) : <p className="flex items-center gap-2 text-sm text-green-700"><Icon name="check" />كل الورش سلّمت في ميعادها</p>}</section>
        </div></>; }}</Load></div>;
}

/* ---------- التقويم ---------- */
type Cal = { month: string; events: { id: number; title: string; stage: keyof typeof STAGE; startsAt: string; endsAt: string; venue: string | null }[]; leaves: { id: number; name: string; type: keyof typeof LEAVE_TYPE; fromDay: string; toDay: string }[]; orders: { id: number; requestId: number; no: string; party: string; at: string }[]; tasks: { id: number; title: string; eventId: number; dueAt: string }[] };
type Chip = { key: string; text: string; to: string; tone: string; at?: string };
const cairoDay = (d: string | Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date(d));
export function Calendar() {
  const [m, setM] = useState(cairoMonth()), q = useGet<Cal>(['calendar', m], `/calendar/${m}`), today = cairoDay(new Date());
  return <div className="grid gap-6"><PageHead icon="calendar" title="التقويم" note="الإيفنتات وتوريد المشتريات والأجازات ومهامك في شهر واحد"><MonthPick m={m} set={setM} /></PageHead>
    <div className="flex flex-wrap gap-4 text-xs text-slate-600">{[['bg-primary', 'إيفنت'], ['bg-amber-500', 'توريد مشتريات'], ['bg-violet-500', 'أجازة'], ['bg-emerald-500', 'مهمة عليك']].map(([c, n]) => <span key={n} className="flex items-center gap-1.5"><i className={`size-2.5 rounded-full ${c}`} />{n}</span>)}</div>
    <Load q={q}>{(c) => {
      const [y, mo] = m.split('-').map(Number) as [number, number], days = new Date(Date.UTC(y, mo, 0)).getUTCDate(), first = new Date(Date.UTC(y, mo - 1, 1)).getUTCDay(), lead = (first + 1) % 7; // الأسبوع بيبدأ السبت
      const map = new Map<string, Chip[]>(), put = (d: string, x: Chip) => { const l = map.get(d) ?? []; l.push(x); map.set(d, l); };
      for (let i = 1; i <= days; i++) {
        const d = `${m}-${String(i).padStart(2, '0')}`;
        for (const e of c.events) if (cairoDay(e.startsAt) <= d && cairoDay(e.endsAt) >= d) put(d, { key: `e${e.id}`, text: e.title, to: `/events/${e.id}`, tone: 'bg-primary text-white', at: cairoDay(e.startsAt) === d ? time(e.startsAt) : undefined });
        for (const l of c.leaves) if (l.fromDay <= d && l.toDay >= d) put(d, { key: `l${l.id}`, text: `${l.name}: ${LEAVE_TYPE[l.type]}`, to: '/hr/leaves', tone: 'bg-violet-100 text-violet-800' });
      }
      for (const o of c.orders) put(cairoDay(o.at), { key: `o${o.id}`, text: `${o.no} من ${o.party}`, to: `/purchases/${o.requestId}`, tone: 'bg-amber-100 text-amber-900' });
      for (const t of c.tasks) put(cairoDay(t.dueAt), { key: `t${t.id}`, text: t.title, to: `/events/${t.eventId}/tasks`, tone: 'bg-emerald-100 text-emerald-900', at: time(t.dueAt) });
      const cells = [...Array(lead).fill(null), ...Array.from({ length: days }, (_, i) => `${m}-${String(i + 1).padStart(2, '0')}`)];
      const agenda = [...map.entries()].sort(([a], [b]) => a.localeCompare(b));
      return <>
        <div className="box hidden p-3 md:block"><div className="grid grid-cols-7 gap-1.5 text-center text-xs font-semibold text-slate-500">{['السبت', 'الأحد', 'الاتنين', 'التلات', 'الأربع', 'الخميس', 'الجمعة'].map((n) => <span key={n} className="py-2">{n}</span>)}</div>
          <div className="grid grid-cols-7 gap-1.5">{cells.map((d, i) => d ? <div key={d} className={`grid min-h-28 content-start gap-1 rounded-xl p-1.5 ${d === today ? 'bg-primary/5 ring-2 ring-primary' : i % 7 === 6 ? 'bg-slate-50' : 'bg-white ring-1 ring-slate-100'}`}><span className={`num px-1 text-xs ${d === today ? 'font-bold text-primary' : 'text-slate-400'}`}>{+d.slice(8)}</span>
            {(map.get(d) ?? []).slice(0, 4).map((x) => <Link key={x.key} to={x.to} title={x.text} className={`truncate rounded-md px-1.5 py-0.5 text-[0.7rem] leading-5 no-underline hover:opacity-85 ${x.tone}`}>{x.at && <span className="num opacity-80">{x.at} </span>}{x.text}</Link>)}
            {(map.get(d)?.length ?? 0) > 4 && <span className="px-1 text-[0.7rem] text-slate-500">+{map.get(d)!.length - 4} كمان</span>}</div> : <span key={`x${i}`} />)}</div></div>
        <div className="grid gap-3 md:hidden">{agenda.length ? agenda.map(([d, l]) => <section key={d} className="box grid gap-2 p-4"><h3 className={`font-bold ${d === today ? 'text-primary' : ''}`}>{day(`${d}T12:00`)}</h3>{l.map((x) => <Link key={x.key} to={x.to} className={`rounded-lg px-3 py-1.5 text-sm no-underline ${x.tone}`}>{x.at && <span className="num">{x.at} </span>}{x.text}</Link>)}</section>) : <Empty text="الشهر ده فاضي" />}</div>
        {c.events.length > 0 && <section className="grid gap-2"><h2>إيفنتات الشهر</h2>{c.events.map((e) => <Link key={e.id} to={`/events/${e.id}`} className="item no-underline"><div><b className="font-semibold text-slate-800">{e.title}</b><p className="mut text-sm">{when(e.startsAt)}{e.venue && `، ${e.venue}`}</p></div><span className="tag blue">{STAGE[e.stage]}</span></Link>)}</section>}
      </>; }}</Load></div>;
}

/* ---------- سجل مين عمل إيه ---------- */
type Log = { id: number; userId: number | null; user: string | null; action: string; entity: string | null; entityId: number | null; eventId: number | null; event: string | null; detail: string | null; ip: string | null; at: string };
const LINK: Record<string, (id: number) => string> = { events: (id) => `/events/${id}`, purchases: (id) => `/purchases/${id}`, stock: (id) => `/stock/${id}`, hr: () => '/hr' };
const KEY: Record<string, string> = { title: 'العنوان', name: 'الاسم', amount: 'المبلغ', total: 'الإجمالي', price: 'السعر', unitPrice: 'سعر الوحدة', qty: 'العدد', status: 'الحالة', stage: 'المرحلة', note: 'ملاحظة', notes: 'ملاحظات', reason: 'السبب', method: 'الطريقة', kind: 'النوع', type: 'النوع', category: 'القسم', section: 'القسم', approved: 'موافقة', paid: 'اتصرف', month: 'الشهر', username: 'اليوزر', role: 'الدور', contractValue: 'قيمة الاتفاق', budget: 'الميزانية', baseSalary: 'المرتب', details: 'التفاصيل', no: 'الرقم', clientName: 'العميل', venue: 'المكان' };
const WORD: Record<string, string> = { ...TASK_STATUS, ...STAGE, ...ROLE, ...CONTRACT, ...EXPENSE_CAT, ...SECTION, ...SALARY_KIND, ...PAY_METHOD, ...LEAVE_TYPE };
const val = (v: unknown) => (typeof v === 'string' && WORD[v] ? WORD[v] : v === true ? 'أيوه' : v === false ? 'لا' : typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(v) ? when(v) : String(v));
function Detail({ d }: { d: string }) {
  try { const o = JSON.parse(d) as Record<string, unknown>; return <span className="flex flex-wrap gap-1">{Object.entries(o).filter(([k, v]) => KEY[k] && v !== null && v !== '' && typeof v !== 'object').slice(0, 6).map(([k, v]) => <span key={k} className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[0.7rem] text-slate-600" dir="auto">{KEY[k]}: {val(v)}</span>)}</span>; } catch { return null; }
}
export function Audit() {
  const [userId, setUser] = useState(''), [text, setText] = useState(''), us = useGet<User[]>(['users'], '/users');
  const q = useInfiniteQuery({ queryKey: ['audit', userId, text], initialPageParam: 0, queryFn: ({ pageParam }) => api<Log[]>(`/audit?${new URLSearchParams({ ...(userId ? { userId } : {}), ...(text ? { q: text } : {}), ...(pageParam ? { before: String(pageParam) } : {}) })}`), getNextPageParam: (l) => (l.length === 100 ? l.at(-1)!.id : undefined) });
  const rows = q.data?.pages.flat() ?? [];
  return <div className="grid gap-6"><PageHead icon="audit" title="سجل التعديلات" note="كل حاجة اتضافت أو اتعدلت أو اتمسحت: مين، وإمتى، وإيه بالظبط. الباسوردات مابتتسجلش" />
    <div className="box flex flex-wrap items-center gap-3 p-3"><Search value={text} onChange={setText} label="دوّر في السجل (مثلًا: دفعة، مسح، سعر)" /><select className="field w-56" aria-label="الشخص" value={userId} onChange={(e) => setUser(e.target.value)}><option value="">كل الناس</option>{us.data?.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></div>
    {q.isLoading ? <p className="mut">بيحمّل…</p> : rows.length ? <ol className="relative grid gap-2 border-s-2 border-slate-200 ps-5">{rows.map((r) => { const to = r.entity && r.entityId && LINK[r.entity]?.(r.entityId);
      return <li key={r.id} className="item relative"><span className={`absolute -start-[1.72rem] top-5 size-3 rounded-full ring-4 ring-slate-50 ${/مسح|لغى|رفض/.test(r.action) ? 'bg-danger' : /دفع|صرف|سعر|فلوس|عهدة|مرتب/.test(r.action) ? 'bg-amber-500' : 'bg-primary'}`} />
        <div className="grid gap-1"><p><b className="font-semibold text-slate-800">{r.user ?? 'حد'}</b> {r.action}{r.event && <> في <Link className="link" to={`/events/${r.eventId}`}>{r.event}</Link></>}{!r.event && to && <> <Link className="link" to={to}>افتح</Link></>}</p>{r.detail && <Detail d={r.detail} />}</div>
        <span className="mut text-xs whitespace-nowrap">{when(r.at)}</span></li>; })}</ol> : <Empty text="مفيش حاجة في السجل" />}
    {q.hasNextPage && <button className="btn w-fit justify-self-center" disabled={q.isFetchingNextPage} onClick={() => void q.fetchNextPage()}>اعرض أقدم</button>}
  </div>;
}
export { num };
