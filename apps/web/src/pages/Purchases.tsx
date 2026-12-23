import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { DecideIn, InvoiceIn, PAY_METHOD, PO_STATUS, POIn, PR_STATUS, PurchasePayIn, PurchaseRequestIn, QuoteIn, SECTION } from '@mostiic/shared';
import { ApiError, del, post } from '../lib/api';
import { day, egp, isLate, num, when } from '../lib/format';
import { useCan, useDo, useGet } from '../lib/live';
import type { EvRow, Party } from '../lib/types';
import { DataTable, Empty, Files, FormButton, Icon, Load, Modal, PageHead, Stats, Sure } from '../ui/kit';
import { toast } from '../ui/toast';

type Line = { id: number; name: string; qty: number; unit: string | null; category: keyof typeof SECTION | null; estPrice: number | null };
type Req = { id: number; title: string; status: keyof typeof PR_STATUS; eventId: number | null; event: string | null; requester: string; neededBy: string | null; notes: string | null; createdAt: string; decisionNote: string | null; decidedAt: string | null; lines: number; quotes: number; est?: number };
type Pay = { id: number; amount: number; method: keyof typeof PAY_METHOD; paidAt: string; note: string | null };
type Inv = { id: number; no: string; amount: number; dueAt: string | null; paid: number; left: number; payments: Pay[] };
type PO = { id: number; no: string; status: keyof typeof PO_STATUS; party: string; phone: string | null; event: string | null; eventId: number | null; title: string; requestId: number; expectedAt: string | null; createdAt: string; lines: (Line & { received: number; stockItemId: number | null })[]; total?: number; billed?: number; paid?: number; left?: number; invoices?: Inv[] };
type Full = Omit<Req, 'lines' | 'quotes'> & { lines: Line[]; quotes: { id: number; partyId: number; party: string; phone: string | null; total: number; days: number | null; notes: string | null; chosen: boolean }[]; orders: PO[]; tasks: { id: number; title: string; status: string; eventId: number }[] };
type St = { pending: number; approved: number; ordered: number; open?: number; due?: number };

const TONE: Record<string, string> = { pending: 'blue', approved: 'ok', rejected: 'red', ordered: 'blue', done: 'ok', open: 'blue', partial: 'blue', received: 'ok', cancelled: 'red' };
export const Status = ({ s, map }: { s: string; map: Record<string, string> }) => <span className={`tag ${TONE[s] ?? ''}`}>{map[s]}</span>;

export default function Purchases() {
  const can = useCan(), [tab, setTab] = useState<'req' | 'po'>('req'), st = useGet<St>(['purchases', 'stats'], '/purchases/stats'), rq = useGet<Req[]>(['purchases', 'list'], '/purchases'), seeOrders = can('buy') || can('receive') || can('approve'), po = useGet<PO[]>(['purchases', 'orders'], '/orders', seeOrders);
  const s = st.data;
  return <div className="grid gap-6"><PageHead icon="buy" title="المشتريات" note="من الطلب للموافقة لعروض الأسعار لأمر الشراء والاستلام والدفع"><NewRequest /></PageHead>
    {s && <Stats items={[{ icon: 'approve', title: 'مستني موافقة', value: s.pending, main: true }, { icon: 'quote', title: 'مستني عروض أسعار', value: s.approved }, { icon: 'delivery', title: 'مستني التوريد', value: s.ordered }, s.due !== undefined && { icon: 'invoice', title: 'فواتير مستحقة', value: egp(s.due), bad: s.due > 0, note: `أوامر لسه مدفوعتش ${egp(s.open)}` }]} />}
    {seeOrders && <nav className="tabs w-fit"><a href="#req" className={tab === 'req' ? 'active' : ''} onClick={(e) => { e.preventDefault(); setTab('req'); }}><Icon name="order" cls="size-4.5" />طلبات الشراء</a><a href="#po" className={tab === 'po' ? 'active' : ''} onClick={(e) => { e.preventDefault(); setTab('po'); }}><Icon name="delivery" cls="size-4.5" />أوامر الشراء</a></nav>}
    {tab === 'req' ? <Load q={rq}>{(l) => <DataTable rows={l} find="دوّر بالطلب أو الإيفنت أو اللي طلب" search={(r) => `${r.title} ${r.event ?? ''} ${r.requester}`} empty="لسه مفيش طلبات شراء" late={(r) => r.status === 'pending' && isLate(r.neededBy)} cols={[
      { head: 'الطلب', cell: (r) => <Link className="font-semibold text-slate-800 no-underline hover:text-primary" to={`/purchases/${r.id}`}>{r.title}<span className="mut block text-xs font-medium">{r.lines} صنف{r.event && `، ${r.event}`}</span></Link> },
      { head: 'طلبه', cell: (r) => r.requester }, { head: 'محتاجه', cell: (r) => r.neededBy ? day(r.neededBy) : '' },
      ...(s?.due !== undefined || can('approve') ? [{ head: 'تقديري', num: true, cell: (r: Req) => (r.est ? egp(r.est) : '') }] : []),
      { head: 'عروض', num: true, cell: (r) => r.quotes || '' }, { head: 'الحالة', cell: (r) => <Status s={r.status} map={PR_STATUS} /> },
      { head: '', cell: (r) => <Link className="btn" to={`/purchases/${r.id}`}>افتح</Link> }]} />}</Load>
      : <Load q={po}>{(l) => <DataTable rows={l} find="دوّر بالرقم أو المورد" search={(o) => `${o.no} ${o.party} ${o.title}`} empty="لسه مفيش أوامر شراء" late={(o) => o.status !== 'received' && o.status !== 'cancelled' && isLate(o.expectedAt)} cols={[
        { head: 'الرقم', cell: (o) => <Link className="font-semibold no-underline hover:text-primary" to={`/purchases/${o.requestId}`} dir="ltr">{o.no}</Link> }, { head: 'المورد', cell: (o) => o.party }, { head: 'الطلب', cell: (o) => o.title },
        { head: 'التوريد', cell: (o) => o.expectedAt ? day(o.expectedAt) : '' }, ...(l[0]?.total !== undefined ? [{ head: 'القيمة', num: true, cell: (o: PO) => egp(o.total) }, { head: 'الباقي', num: true, cell: (o: PO) => <span className={o.left ? 'red' : ''}>{egp(o.left)}</span> }] : []),
        { head: 'الحالة', cell: (o) => <Status s={o.status} map={PO_STATUS} /> }]} />}</Load>}
  </div>;
}

/** فورم الطلب: بيانات الطلب وتحتها جدول أصناف تزوّد فيه وتشيل */
export function NewRequest({ eventId, label = 'طلب شراء جديد' }: { eventId?: number; label?: string }) {
  const [open, set] = useState(false), nav = useNavigate(), evs = useGet<EvRow[]>(['events', 0], '/events', open);
  const blank = () => ({ k: Math.random(), name: '', qty: '1', unit: '', category: '', estPrice: '' });
  const [rows, setRows] = useState([blank()]), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  const put = (k: number, f: string, v: string) => setRows(rows.map((r) => (r.k === k ? { ...r, [f]: v } : r)));
  const go = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault(); const d = new FormData(e.currentTarget), nb = String(d.get('neededBy') ?? '');
    const v = { title: d.get('title'), eventId: eventId ?? d.get('eventId'), neededBy: nb ? new Date(`${nb}T12:00`).toISOString() : null, notes: d.get('notes'), lines: rows.filter((r) => r.name.trim()).map(({ k: _k, estPrice, ...r }) => ({ ...r, ...(estPrice ? { estPrice } : {}) })) };
    const p = PurchaseRequestIn.safeParse(v);
    if (!p.success) { setErr(p.error.issues[0]?.message.replace(/^Invalid.*/, 'راجع الأصناف: الاسم والكمية مطلوبين') ?? ''); return; }
    setBusy(true); setErr('');
    try { const r = await post('/purchases', v); toast('الطلب اتبعت للموافقة'); set(false); setRows([blank()]); nav(`/purchases/${r.id}`); } catch (x) { setErr(x instanceof ApiError ? x.message : 'حصلت مشكلة'); } finally { setBusy(false); }
  };
  return <><button className="btn btn-primary" onClick={() => set(true)}><Icon name="add" />{label}</button>{open && <Modal wide title="طلب شراء" onClose={() => set(false)}><form className="grid gap-4" onSubmit={go} noValidate>
    <div className="grid gap-4 sm:grid-cols-3"><label className="text-sm sm:col-span-3">عايز تشتري إيه؟<input className="field mt-1.5" name="title" placeholder="مثلًا: خامات المسرح" autoFocus /></label>
      {!eventId && <label className="text-sm sm:col-span-2">لأنهي إيفنت<select className="field mt-1.5" name="eventId" defaultValue=""><option value="">مش لإيفنت معين</option>{evs.data?.map((x) => <option key={x.id} value={x.id}>{x.title}</option>)}</select></label>}
      <label className="text-sm">محتاجه إمتى<input className="field mt-1.5" type="date" name="neededBy" /></label></div>
    <div className="grid gap-2"><span className="text-sm">الأصناف</span>{rows.map((r, i) => <div key={r.k} className="grid grid-cols-2 gap-2 rounded-2xl bg-slate-50 p-3 sm:grid-cols-[minmax(0,2.2fr)_5rem_6rem_minmax(0,1.3fr)_7rem_auto] sm:items-center sm:p-2">
      <input className="field col-span-2 sm:col-span-1" aria-label={`اسم الصنف ${i + 1}`} placeholder="الصنف" value={r.name} onChange={(e) => put(r.k, 'name', e.target.value)} />
      <input className="field" aria-label="الكمية" inputMode="numeric" placeholder="العدد" value={r.qty} onChange={(e) => put(r.k, 'qty', e.target.value)} />
      <input className="field" aria-label="الوحدة" placeholder="متر، قطعة" value={r.unit} onChange={(e) => put(r.k, 'unit', e.target.value)} />
      <select className="field" aria-label="القسم" value={r.category} onChange={(e) => put(r.k, 'category', e.target.value)}><option value="">القسم</option>{Object.entries(SECTION).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select>
      <input className="field" aria-label="السعر التقديري للوحدة" inputMode="decimal" placeholder="سعر تقريبي" value={r.estPrice} onChange={(e) => put(r.k, 'estPrice', e.target.value)} />
      <button type="button" className="btn-link justify-center text-danger" disabled={rows.length === 1} onClick={() => setRows(rows.filter((x) => x.k !== r.k))} aria-label="شيل الصنف"><Icon name="trash" /></button></div>)}
      <button type="button" className="btn w-fit" onClick={() => setRows([...rows, blank()])}><Icon name="add" />صنف كمان</button></div>
    <label className="text-sm">ملاحظات<textarea className="field mt-1.5" name="notes" /></label>
    {err && <p className="text-sm text-danger" role="alert">{err}</p>}
    <footer className="flex justify-end gap-3 border-t border-slate-100 pt-4"><button type="button" className="btn" onClick={() => set(false)}>إلغاء</button><button className="btn btn-primary" disabled={busy}>{busy ? 'بيتبعت…' : 'ابعت للموافقة'}</button></footer></form></Modal>}</>;
}

/** الطلب وكل اللي حصل عليه: الموافقة والعروض وأوامر الشراء */
export function RequestPage() {
  const { id } = useParams(), q = useGet<Full>(['purchases', 'req', +id!], `/purchases/${id}`), can = useCan(), ps = useGet<Party[]>(['parties'], '/parties', can('buy'));
  return <Load q={q}>{(r) => { const cheap = r.quotes[0]?.total, prices = can('buy') || can('approve'), est = r.lines.reduce((a, l) => a + (l.estPrice ?? 0) * l.qty, 0);
    return <div className="grid gap-6"><PageHead icon="buy" title={r.title} note={<>طلبه {r.requester}، {day(r.createdAt)}{r.event && <>، لإيفنت <Link className="link" to={`/events/${r.eventId}`}>{r.event}</Link></>}{r.neededBy && `، محتاجه ${day(r.neededBy)}`}</>}><Status s={r.status} map={PR_STATUS} /></PageHead>
      <Steps s={r.status} />
      {r.tasks.length > 0 && <div className="box flex flex-wrap items-center gap-3 text-sm"><Icon name="tasks" cls="size-5 text-primary" />{r.status === 'done' ? 'المهام دي اتفتحت لما الحاجة وصلت:' : 'مهام مستنية الطلب ده يوصل:'}{r.tasks.map((t) => <Link key={t.id} className={`tag ${t.status === 'done' ? 'ok' : r.status === 'done' ? 'blue' : ''}`} to={`/events/${t.eventId}/tasks`}>{t.title}</Link>)}</div>}
      {r.status === 'pending' && can('approve') && <div className="box flex flex-wrap items-center justify-between gap-4 border-primary/30 bg-primary/5"><p className="flex items-center gap-2"><Icon name="approve" cls="size-6 text-primary" />الطلب مستني موافقتك{prices && est > 0 && <>، التقدير <b>{egp(est)}</b></>}</p><div className="flex gap-3"><Decide id={r.id} ok /><Decide id={r.id} /></div></div>}
      {r.decisionNote && <p className={`box ${r.status === 'rejected' ? 'border-red-200 bg-red-50 text-red-800' : ''}`}>ملاحظة القرار: {r.decisionNote}</p>}
      <section className="grid gap-2"><h2>الأصناف</h2><DataTable rows={r.lines} cols={[{ head: 'الصنف', cell: (l) => <b className="font-semibold">{l.name}</b> }, { head: 'العدد', num: true, cell: (l) => `${num(l.qty)} ${l.unit ?? ''}` }, { head: 'القسم', cell: (l) => (l.category ? SECTION[l.category] : '') }, ...(prices ? [{ head: 'تقدير الوحدة', num: true, cell: (l: Line) => (l.estPrice ? egp(l.estPrice) : '') }] : [])]} />{r.notes && <p className="mut text-sm">{r.notes}</p>}</section>
      {prices && (r.status !== 'pending' && r.status !== 'rejected') && <section className="grid gap-3"><div className="row between"><h2>عروض الأسعار</h2>{r.status === 'approved' && can('buy') && <FormButton label="ضيف عرض سعر" icon="add" cls="btn btn-primary" fields={[{ name: 'partyId', label: 'المورد', type: 'select', options: (ps.data ?? []).map((p) => ({ id: p.id, name: p.name, sub: p.specialty ?? undefined })) }, { name: 'total', label: 'الإجمالي (ج.م)', type: 'number', half: true }, { name: 'days', label: 'يورّد خلال كام يوم', type: 'number', half: true }, { name: 'notes', label: 'ملاحظات', type: 'area' }]} schema={QuoteIn} submit="ضيف" onSend={(v) => post(`/purchases/${r.id}/quotes`, v)} />}</div>
        {r.quotes.length ? <div className="cards">{r.quotes.map((x) => <article key={x.id} className={`card ${x.chosen ? 'ring-2 ring-primary' : ''}`}><div className="row between"><h3 className="font-bold">{x.party}</h3>{x.chosen ? <span className="tag blue">اتعمل بيه أمر شراء</span> : x.total === cheap && r.quotes.length > 1 && <span className="tag ok">الأرخص</span>}</div><p className="num text-2xl font-bold text-slate-800">{egp(x.total)}</p><p className="mut text-sm">{x.days !== null ? `التوريد خلال ${x.days} يوم` : 'من غير ميعاد توريد'}{x.phone && <>، <a className="link" href={`tel:${x.phone}`} dir="ltr">{x.phone}</a></>}</p>{x.notes && <p className="text-sm">{x.notes}</p>}
          <Files entity="quote" id={x.id} kind="quote" label="ارفع ورقة العرض" />
          {r.status === 'approved' && can('buy') && <div className="row border-t border-slate-100 pt-3"><FormButton label="اختار واعمل أمر شراء" icon="order" cls="btn btn-primary" title={`أمر شراء لـ${x.party}`} fields={[{ name: 'expectedAt', label: 'ميعاد التوريد المتوقع', type: 'date' }]} fixed={{ quoteId: x.id }} schema={POIn} submit="اعمل أمر الشراء" onSend={(v) => post(`/purchases/${r.id}/order`, v)} /><RemoveQuote id={x.id} /></div>}</article>)}</div>
          : <Empty text={r.status === 'approved' ? 'اطلب عروض أسعار من الموردين وسجّلها هنا' : 'مفيش عروض'} />}</section>}
      {r.orders.map((o) => <Order key={o.id} o={o} />)}
      <section className="grid gap-2"><h2>ملفات الطلب</h2><Files entity="request" id={r.id} kind="photo" label="ارفع صور أو مواصفات" /></section>
    </div>; }}</Load>;
}
const STEPS = ['pending', 'approved', 'ordered', 'done'] as const, STEP_NAME = ['الموافقة', 'عروض الأسعار', 'التوريد', 'وصل'];
function Steps({ s }: { s: keyof typeof PR_STATUS }) {
  if (s === 'rejected') return null;
  const at = STEPS.indexOf(s as (typeof STEPS)[number]);
  return <ol className="box flex items-center gap-2 overflow-x-auto p-4">{STEP_NAME.map((n, i) => <li key={n} className="flex flex-1 items-center gap-2 text-sm whitespace-nowrap"><span className={`grid size-8 shrink-0 place-items-center rounded-full font-bold ${i < at || s === 'done' ? 'bg-primary text-white' : i === at ? 'bg-primary/10 text-primary ring-2 ring-primary' : 'bg-slate-100 text-slate-400'}`}>{i < at || s === 'done' ? <Icon name="approve" cls="size-4" /> : i + 1}</span><span className={i <= at ? 'font-semibold text-slate-800' : 'text-slate-400'}>{n}</span>{i < 3 && <span className={`h-0.5 min-w-6 flex-1 rounded ${i < at ? 'bg-primary' : 'bg-slate-200'}`} />}</li>)}</ol>;
}
const Decide = ({ id, ok }: { id: number; ok?: boolean }) => <FormButton label={ok ? 'وافق' : 'ارفض'} icon={ok ? 'approve' : 'reject'} cls={ok ? 'btn btn-primary' : 'btn btn-danger'} title={ok ? 'الموافقة على الطلب' : 'رفض الطلب'} fields={[{ name: 'note', label: ok ? 'ملاحظة (اختياري)' : 'سبب الرفض', type: 'area' }]} fixed={{ approved: !!ok }} schema={DecideIn} submit={ok ? 'وافق' : 'ارفض'} onSend={(v) => post(`/purchases/${id}/decision`, v)} />;
function RemoveQuote({ id }: { id: number }) { const m = useDo(() => del(`/quotes/${id}`), [['purchases']], 'اتمسح'); return <Sure cls="btn-link" label="امسح" onYes={() => m.mutate()} />; }

function Order({ o }: { o: PO }) {
  const can = useCan(), cancel = useDo(() => post(`/orders/${o.id}/cancel`), [['purchases']], 'أمر الشراء اتلغى'), live = o.status === 'open' || o.status === 'partial';
  return <section className="grid gap-3"><div className="row between"><h2 className="flex items-center gap-3">أمر الشراء <bdi dir="ltr">{o.no}</bdi><Status s={o.status} map={PO_STATUS} /></h2><div className="row">{live && can('receive') && <Receive o={o} />}{o.status === 'open' && can('buy') && <Sure label="الغي الأمر" onYes={() => cancel.mutate()} />}</div></div>
    <div className="box grid gap-4"><div className="flex flex-wrap gap-x-8 gap-y-2 text-sm"><span>المورد: <b>{o.party}</b>{o.phone && <> <a className="link" href={`tel:${o.phone}`} dir="ltr">{o.phone}</a></>}</span>{o.expectedAt && <span className={live && isLate(o.expectedAt) ? 'red' : ''}>التوريد: <b>{day(o.expectedAt)}</b></span>}{o.total !== undefined && <><span>القيمة: <b className="num">{egp(o.total)}</b></span><span>اتفوتر: <b className="num">{egp(o.billed)}</b></span><span>اتدفع: <b className="num">{egp(o.paid)}</b></span></>}</div>
      <ul className="grid gap-2">{o.lines.map((l) => <li key={l.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-slate-50 px-4 py-2.5 text-sm"><span className="font-semibold">{l.name}</span><span className="flex items-center gap-3"><span className="num">وصل {num(l.received)} من {num(l.qty)} {l.unit ?? ''}</span><span className="prog w-24"><i style={{ width: `${(l.received / l.qty) * 100}%` }} /></span>{l.stockItemId && <Link className="link" to={`/stock/${l.stockItemId}`}>في المخزن</Link>}</span></li>)}</ul></div>
    {o.invoices && <div className="grid gap-2"><div className="row between"><h3 className="font-bold">الفواتير</h3>{o.status !== 'cancelled' && can('buy') && <FormButton label="ضيف فاتورة" icon="invoice" fields={[{ name: 'no', label: 'رقم الفاتورة', half: true }, { name: 'amount', label: 'المبلغ (ج.م)', type: 'number', half: true }, { name: 'dueAt', label: 'ميعاد الدفع', type: 'date' }]} schema={InvoiceIn} submit="ضيف" onSend={(v) => post(`/orders/${o.id}/invoices`, v)} />}</div>
      {o.invoices.length ? o.invoices.map((i) => <div key={i.id} className="item"><div><b className="font-semibold">فاتورة <bdi>{i.no}</bdi></b><p className="mut text-sm">{egp(i.amount)}، اتدفع {egp(i.paid)}{i.dueAt && `، تتدفع ${day(i.dueAt)}`}</p>{i.payments.map((p) => <p key={p.id} className="text-xs text-slate-500">{egp(p.amount)} {PAY_METHOD[p.method]}، {day(p.paidAt)}{p.note && `، ${p.note}`}</p>)}<div className="mt-2"><Files entity="invoice" id={i.id} kind="invoice" label="ارفع صورة الفاتورة" /></div></div>
        <div className="grid justify-items-end gap-2">{i.left > 0 ? <span className={`tag ${i.dueAt && isLate(i.dueAt) ? 'red' : 'blue'}`}>باقي {egp(i.left)}</span> : <span className="tag ok">اتدفعت</span>}{i.left > 0 && can('money') && <FormButton label="سجّل دفع" icon="send" cls="btn btn-primary" fields={[{ name: 'amount', label: 'المبلغ (ج.م)', type: 'number', half: true }, { name: 'method', label: 'الطريقة', type: 'select', options: PAY_METHOD, half: true }, { name: 'paidAt', label: 'التاريخ', type: 'date' }, { name: 'note', label: 'ملاحظة' }]} init={{ amount: i.left, paidAt: new Date().toISOString() }} schema={PurchasePayIn} submit="سجّل" onSend={(v) => post(`/invoices/${i.id}/payments`, v)} />}</div></div>) : <p className="mut text-sm">لسه مفيش فواتير.</p>}</div>}
  </section>;
}
function Receive({ o }: { o: PO }) {
  const [open, set] = useState(false), left = o.lines.filter((l) => l.received < l.qty), [q, setQ] = useState<Record<number, string>>({}), [toStock, setTo] = useState(true), [note, setNote] = useState('');
  const m = useDo(() => post<{ status: string }>(`/orders/${o.id}/receive`, { toStock, note, lines: left.map((l) => ({ lineId: l.id, qty: Number(q[l.id] ?? l.qty - l.received) || 0 })) }), [['purchases'], ['stock']], 'اتسجل الاستلام');
  return <><button className="btn btn-primary" onClick={() => set(true)}><Icon name="receive" />استلام</button>{open && <Modal title={`استلام ${o.no}`} onClose={() => set(false)}>
    <ul className="grid gap-2">{left.map((l) => <li key={l.id} className="grid grid-cols-[minmax(0,1fr)_6rem] items-center gap-3"><label htmlFor={`r${l.id}`}><b className="font-semibold">{l.name}</b><span className="mut block text-xs">باقي {l.qty - l.received} {l.unit ?? ''}</span></label><input id={`r${l.id}`} className="field" inputMode="numeric" value={q[l.id] ?? String(l.qty - l.received)} onChange={(e) => setQ({ ...q, [l.id]: e.target.value })} /></li>)}</ul>
    <label className="flex items-center gap-3 text-sm"><input type="checkbox" className="switch" checked={toStock} onChange={(e) => setTo(e.target.checked)} />دخّلها المخزن{o.event && ` باسم ${o.event}`}</label>
    <input className="field" placeholder="ملاحظة (مثلًا: كرتونة واحدة مكسورة)" value={note} onChange={(e) => setNote(e.target.value)} />
    <footer className="flex justify-end gap-3 border-t border-slate-100 pt-4"><button className="btn" onClick={() => set(false)}>إلغاء</button><button className="btn btn-primary" disabled={m.isPending} onClick={() => m.mutate(undefined, { onSuccess: () => set(false) })}>سجّل الاستلام</button></footer></Modal>}</>;
}
export { when };
