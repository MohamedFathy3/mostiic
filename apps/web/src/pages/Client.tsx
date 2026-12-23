import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { PAY_METHOD, STAGE } from '@mostiic/shared';
import { ApiError, api, post } from '../lib/api';
import { day, egp, fullDay, num, time } from '../lib/format';
import { Icon, type IconName } from '../ui/kit';
import { PlanSvg, type PlanData } from '../ui/plan';
import { toast } from '../ui/toast';
import { LangSwitch } from '../ui/lang';

type CItem = { id: number; title: string; details: string | null; qty: number; unitPrice: number; optional: boolean; chosen: boolean };
type View = {
  event: { title: string; clientName: string; venue: string | null; startsAt: string; endsAt: string; stage: keyof typeof STAGE; step: number; proposalNote: string | null; acceptedAt: string | null; acceptedBy: string | null; ended: boolean };
  proposal: { items: CItem[]; total: number; itemsTotal: number; extras: { id: number; title: string; amount: number; approvedAt: string }[]; portfolio: { fileId: number; title: string }[]; testimonials: { name: string; rating: number; comment: string; event: string }[] };
  designs: { id: number; title: string; versionId: number; no: number; status: 'pending' | 'approved' | 'rejected'; notes: string | null; file: number; mime: string; clientName: string | null; decisionNote: string | null; decidedAt: string | null }[];
  photos: { id: number; mime: string; name: string; at: string }[];
  plan: (PlanData & { seats: { seats: number; tables: number } }) | null;
  money: { total: number; received: number; left: number; payments: { amount: number; method: keyof typeof PAY_METHOD; paidAt: string }[] };
  feedback: { rating: number; comment: string | null; name: string; allowPublish: boolean } | null; share: string;
};
const NAME = 'mostiic-client-name';
const savedName = () => { try { return localStorage.getItem(NAME) ?? ''; } catch { return ''; } };
const keepName = (n: string) => { try { localStorage.setItem(NAME, n); } catch { /* مش مهم */ } };
const msg = (e: unknown) => (e instanceof ApiError ? e.message : 'حصلت مشكلة. جرّب تاني');

function Countdown({ to }: { to: string }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(t); }, []);
  const ms = Math.max(0, +new Date(to) - now), d = Math.floor(ms / 864e5), h = Math.floor((ms % 864e5) / 36e5), m = Math.floor((ms % 36e5) / 6e4);
  if (!ms) return <p className="text-lg font-semibold">النهارده يومك ✨</p>;
  return <div className="flex gap-3" dir="ltr">{([[d, 'يوم'], [h, 'ساعة'], [m, 'دقيقة']] as const).map(([v, l]) => <div key={l} className="grid min-w-20 place-items-center rounded-2xl bg-white/12 px-4 py-3 ring-1 ring-white/20 backdrop-blur"><span className="num text-3xl font-bold sm:text-4xl">{String(v).padStart(2, '0')}</span><span className="text-xs text-white/75">{l}</span></div>)}</div>;
}
const Section = ({ id, icon, title, note, children }: { id: string; icon: IconName; title: string; note?: ReactNode; children: ReactNode }) =>
  <section id={id} className="grid scroll-mt-24 gap-4"><div className="flex items-center gap-3"><span className="grid size-11 place-items-center rounded-2xl bg-white text-primary ring-1 ring-slate-200" style={{ boxShadow: 'var(--shadow-soft)' }}><Icon name={icon} cls="size-6" /></span><div><h2 className="text-xl">{title}</h2>{note && <p className="mut text-sm">{note}</p>}</div></div>{children}</section>;

/** صفحة العميل: لينك واحد من أول العرض لحد التقييم */
export default function ClientPage() {
  const { t = '' } = useParams(), qc = useQueryClient(), q = useQuery({ queryKey: ['c', t], queryFn: () => api<View>(`/c/${t}`), retry: false, refetchInterval: 60_000 });
  const done = () => void qc.invalidateQueries({ queryKey: ['c', t] }), src = (id: number) => `/api/c/${t}/files/${id}`;
  useEffect(() => { document.title = q.data ? `${q.data.event.title} · MOSTIIC` : 'MOSTIIC'; }, [q.data]);
  if (q.isLoading) return <div className="grid min-h-dvh place-items-center text-white"><span className="logo text-4xl">MOSTIIC</span></div>;
  if (!q.data) return <div className="grid min-h-dvh place-items-center p-6 text-center text-white"><div className="grid gap-3"><span className="logo text-4xl">MOSTIIC</span><p>{q.error instanceof ApiError && q.error.status === 404 ? 'اللينك ده مش شغال. اطلب لينك جديد من MOSTIIC.' : msg(q.error)}</p></div></div>;
  const v = q.data, e = v.event, pending = v.designs.filter((d) => d.status === 'pending').length;
  const nav = [['proposal', 'العرض', 'bill'], v.designs.length && ['designs', 'التصميمات', 'design'], v.plan && ['plan', 'المخطط', 'plan'], v.photos.length && ['photos', 'الصور', 'image'], ['money', 'الحساب', 'money'], e.ended && ['review', 'رأيك', 'heart']].filter(Boolean) as [string, string, IconName][];
  return <div className="client min-h-dvh">
    <header className="relative overflow-hidden px-5 pt-6 pb-16 text-white sm:px-10">
      <span className="pointer-events-none absolute -top-40 -end-40 size-[30rem] rounded-full bg-white/8" /><span className="pointer-events-none absolute -bottom-52 -start-20 size-[26rem] rounded-full bg-black/10" />
      <div className="relative mx-auto grid max-w-5xl gap-8"><div className="flex items-center justify-between"><span className="logo text-3xl" dir="ltr">MOSTIIC</span><span className="flex items-center gap-2"><span className="rounded-full bg-white/12 px-3 py-1 text-xs ring-1 ring-white/20">صفحتك الخاصة</span><LangSwitch cls="text-white hover:bg-white/10" /></span></div>
        <div className="grid gap-6 md:grid-cols-[minmax(0,1fr)_auto] md:items-end"><div className="grid gap-2"><p className="text-white/80">أهلًا {e.clientName}</p><h1 className="text-3xl leading-tight font-bold text-white sm:text-5xl">{e.title}</h1><p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-white/85"><span className="flex items-center gap-1.5"><Icon name="calendar" cls="size-5" />{fullDay(e.startsAt)}، {time(e.startsAt)}</span>{e.venue && <span className="flex items-center gap-1.5"><Icon name="building" cls="size-5" />{e.venue}</span>}</p></div>
          {e.ended ? <p className="rounded-2xl bg-white/12 px-5 py-4 text-lg ring-1 ring-white/20">شكرًا إنك اخترت MOSTIIC 🤍</p> : <Countdown to={e.startsAt} />}</div></div></header>
    <main className="relative mx-auto -mt-10 grid max-w-5xl gap-10 px-4 pb-20 sm:px-6">
      <div className="rounded-[1.5rem] bg-white p-5 sm:p-6" style={{ boxShadow: 'var(--shadow-lift)' }}><p className="mb-4 text-sm font-semibold text-slate-500">إحنا فين دلوقتي</p>
        <ol className="flex items-start gap-1 overflow-x-auto pb-1">{Object.values(STAGE).map((n, i) => <li key={n} className="flex min-w-20 flex-1 flex-col items-center gap-2 text-center"><span className="flex w-full items-center"><i className={`h-0.5 flex-1 ${i === 0 ? 'opacity-0' : i <= e.step ? 'bg-primary' : 'bg-slate-200'}`} /><span className={`grid size-8 shrink-0 place-items-center rounded-full text-xs font-bold ${i < e.step ? 'bg-primary text-white' : i === e.step ? 'bg-white text-primary ring-4 ring-primary/25' : 'bg-slate-100 text-slate-400'}`}>{i < e.step ? <Icon name="check" cls="size-4" /> : i + 1}</span><i className={`h-0.5 flex-1 ${i === Object.keys(STAGE).length - 1 ? 'opacity-0' : i < e.step ? 'bg-primary' : 'bg-slate-200'}`} /></span><span className={`text-xs leading-5 ${i === e.step ? 'font-bold text-primary' : i < e.step ? 'text-slate-700' : 'text-slate-400'}`}>{n}</span></li>)}</ol>
        {(pending > 0 || (v.plan && !v.plan.approvedAt) || (!e.acceptedAt && v.proposal.items.length > 0)) && <div className="mt-5 flex flex-wrap gap-2 border-t border-slate-100 pt-4 text-sm">{!e.acceptedAt && v.proposal.items.length > 0 && <a href="#proposal" className="tag blue no-underline">العرض مستني موافقتك</a>}{pending > 0 && <a href="#designs" className="tag blue no-underline">{pending} تصميم مستني رأيك</a>}{v.plan && !v.plan.approvedAt && <a href="#plan" className="tag blue no-underline">المخطط مستني موافقتك</a>}</div>}</div>
      <nav className="sticky top-3 z-20 mx-auto flex max-w-full gap-1 overflow-x-auto rounded-full border border-slate-200/70 bg-white/90 p-1.5 backdrop-blur" style={{ boxShadow: 'var(--shadow-soft)', scrollbarWidth: 'none' }}>{nav.map(([id, n, i]) => <a key={id} href={`#${id}`} className="flex shrink-0 items-center gap-1.5 rounded-full px-4 py-2 text-sm text-slate-600 no-underline hover:bg-primary/10 hover:text-primary"><Icon name={i} cls="size-4.5" />{n}</a>)}</nav>
      <Proposal v={v} t={t} done={done} src={src} />
      {v.designs.length > 0 && <Section id="designs" icon="design" title="التصميمات" note="شوف كل تصميم وقولنا رأيك">{<div className="grid gap-5 md:grid-cols-2">{v.designs.map((d) => <DesignCard key={d.id} d={d} t={t} done={done} src={src(d.file)} />)}</div>}</Section>}
      {v.plan && <Section id="plan" icon="plan" title="مخطط المكان" note={`${v.plan.seats.tables} ترابيزة، ${v.plan.seats.seats} كرسي، على مساحة ${v.plan.width}×${v.plan.height} متر`}><div className="card p-3"><PlanSvg p={v.plan} /></div>{v.plan.approvedAt ? <p className="flex items-center gap-2 text-sm text-green-700"><Icon name="approve" />وافقت على المخطط ({v.plan.approvedBy}، {day(v.plan.approvedAt)})</p> : <Sign label="موافق على المخطط" t={t} path="plan/approve" done={done} />}</Section>}
      {v.photos.length > 0 && <Section id="photos" icon="image" title="الصور" note="من التجهيز والتركيب ويوم الإيفنت"><Gallery photos={v.photos} src={src} /></Section>}
      <Section id="money" icon="money" title="الحساب"><div className="grid gap-4 sm:grid-cols-3">{([['الإجمالي', v.money.total, ''], ['دفعت', v.money.received, 'text-green-700'], ['الباقي', v.money.left, v.money.left > 0 ? 'text-primary-dark' : 'text-green-700']] as const).map(([l, n, c]) => <div key={l} className="card"><span className="mut text-sm">{l}</span><b className={`num text-2xl ${c}`}>{egp(n)}</b></div>)}</div>
        {v.money.payments.length > 0 && <div className="card gap-0 p-0">{v.money.payments.map((p, i) => <div key={i} className="flex items-center justify-between border-b border-slate-100 px-5 py-3 text-sm last:border-0"><span>{day(p.paidAt)}، {PAY_METHOD[p.method]}</span><b className="num">{egp(p.amount)}</b></div>)}</div>}</Section>
      {e.ended && <Review v={v} t={t} done={done} />}
      <footer className="grid justify-items-center gap-1 pt-6 text-center text-sm text-slate-500"><span className="logo text-2xl text-primary-dark" dir="ltr">MOSTIIC</span><a className="link" href="https://mostiic.com" target="_blank" rel="noreferrer">mostiic.com</a></footer>
    </main></div>;
}

function Proposal({ v, t, done, src }: { v: View; t: string; done: () => void; src: (id: number) => string }) {
  const e = v.event, items = v.proposal.items, [pick, setPick] = useState<Set<number>>(() => new Set(items.filter((i) => i.optional && i.chosen).map((i) => i.id))), [name, setName] = useState(savedName()), [agree, setAgree] = useState(false);
  const accepted = !!e.acceptedAt, live = items.filter((i) => !i.optional || (accepted ? i.chosen : pick.has(i.id))), sum = Math.round((live.reduce((a, i) => a + i.qty * i.unitPrice, 0) + v.proposal.extras.reduce((a, x) => a + x.amount, 0)) * 100) / 100;
  const go = useMutation({ mutationFn: () => post(`/c/${t}/accept`, { name, chosen: [...pick], agree }), onSuccess: () => { keepName(name); toast('شكرًا! وصلنا موافقتك، وهنبدأ على طول'); done(); }, onError: (x) => toast(msg(x), true) });
  if (!items.length) return <Section id="proposal" icon="bill" title="العرض"><p className="card text-slate-600">العرض بيتجهز، وأول ما يخلص هيظهر هنا.</p></Section>;
  return <Section id="proposal" icon="bill" title="العرض" note={accepted ? `وافقت عليه يوم ${day(e.acceptedAt)}` : 'اختار الإضافات اللي تحبها، وشوف الإجمالي على طول'}>
    {e.proposalNote && <div className="card border-s-4 border-s-primary"><p className="text-xs font-semibold text-primary">الفكرة</p><p className="whitespace-pre-wrap leading-8 text-slate-700">{e.proposalNote}</p></div>}
    <div className="card gap-0 p-0">{items.map((i) => { const on = !i.optional || (accepted ? i.chosen : pick.has(i.id)); return <label key={i.id} className={`flex items-center gap-4 border-b border-slate-100 px-5 py-4 last:border-0 ${i.optional && !accepted ? 'cursor-pointer hover:bg-slate-50' : ''} ${on ? '' : 'opacity-60'}`}>
      {i.optional ? <input type="checkbox" className="switch" checked={on} disabled={accepted} onChange={(x) => { const n = new Set(pick); if (x.target.checked) n.add(i.id); else n.delete(i.id); setPick(n); }} /> : <span className="grid size-6 shrink-0 place-items-center rounded-full bg-primary/10 text-primary"><Icon name="check" cls="size-4" /></span>}
      <span className="flex-1"><b className="font-semibold text-slate-800">{i.title}</b>{i.optional && <span className="tag ms-2">اختياري</span>}{i.details && <span className="mut block text-sm">{i.details}</span>}{i.qty > 1 && <span className="mut block text-xs">{num(i.qty)} × {egp(i.unitPrice)}</span>}</span><b className="num whitespace-nowrap text-slate-800">{egp(Math.round(i.qty * i.unitPrice * 100) / 100)}</b></label>; })}
      {v.proposal.extras.map((x) => <div key={`x${x.id}`} className="flex items-center gap-4 border-b border-slate-100 px-5 py-4"><span className="grid size-6 place-items-center rounded-full bg-amber-100 text-amber-700"><Icon name="add" cls="size-4" /></span><span className="flex-1"><b className="font-semibold">{x.title}</b><span className="mut block text-xs">إضافة يوم {day(x.approvedAt)}</span></span><b className="num">{egp(x.amount)}</b></div>)}
      <div className="flex items-center justify-between rounded-b-[1.25rem] bg-slate-50 px-5 py-4"><span className="font-semibold">الإجمالي</span><b className="num text-2xl text-primary-dark">{egp(sum)}</b></div></div>
    {accepted ? <p className="flex items-center gap-2 rounded-2xl bg-green-50 px-5 py-4 text-green-800 ring-1 ring-green-100"><Icon name="approve" cls="size-6" />وافقت على العرض باسم {e.acceptedBy}. متشكرين لثقتك!</p>
      : <form className="card gap-4 ring-2 ring-primary/20" onSubmit={(x: FormEvent) => { x.preventDefault(); go.mutate(); }}><h3 className="text-lg font-bold">موافق على العرض؟</h3><label className="text-sm">اسمك<input className="field mt-1.5" value={name} onChange={(x) => setName(x.target.value)} required maxLength={120} /></label><label className="flex items-start gap-3 text-sm"><input type="checkbox" className="mt-1 size-5 accent-[var(--color-primary)]" checked={agree} onChange={(x) => setAgree(x.target.checked)} />قريت العرض وموافق على البنود والإجمالي ({egp(sum)})، والدفع حسب الاتفاق.</label><button className="btn btn-primary justify-center py-3 text-base" disabled={go.isPending || !agree || !name.trim()}><Icon name="approve" />{go.isPending ? 'بيتبعت…' : 'موافق، يلا نبدأ'}</button></form>}
    {v.proposal.portfolio.length > 0 && <div className="grid gap-3"><h3 className="font-bold">من شغلنا</h3><div className="grid grid-cols-2 gap-2 sm:grid-cols-3">{v.proposal.portfolio.map((p) => <figure key={p.fileId} className="group relative m-0 overflow-hidden rounded-2xl"><img src={src(p.fileId)} alt={p.title} loading="lazy" className="aspect-square w-full object-cover transition duration-500 group-hover:scale-105" /><figcaption className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 to-transparent px-3 pt-8 pb-2 text-xs text-white">{p.title}</figcaption></figure>)}</div></div>}
    {v.proposal.testimonials.length > 0 && <div className="grid gap-3 sm:grid-cols-3">{v.proposal.testimonials.map((x) => <blockquote key={x.name + x.event} className="card m-0 gap-1"><p className="text-amber-500">{'★'.repeat(x.rating)}</p><p className="leading-7 text-slate-700">«{x.comment}»</p><footer className="mut text-xs">{x.name}، {x.event}</footer></blockquote>)}</div>}
  </Section>;
}

function DesignCard({ d, t, done, src }: { d: View['designs'][number]; t: string; done: () => void; src: string }) {
  const [mode, setMode] = useState<'' | 'no'>(''), [name, setName] = useState(savedName()), [note, setNote] = useState('');
  const m = useMutation({ mutationFn: (approved: boolean) => post(`/c/${t}/versions/${d.versionId}/decision`, { approved, name, note }), onSuccess: (_, ok) => { keepName(name); toast(ok ? 'وصلتنا موافقتك' : 'وصلنا التعديل، وهنبعتلك نسخة جديدة'); done(); }, onError: (x) => toast(msg(x), true) });
  return <article className="card overflow-hidden p-0">{d.mime.startsWith('image/') ? <a href={src} target="_blank" rel="noreferrer"><img src={src} alt={d.title} className="aspect-[4/3] w-full bg-slate-100 object-cover" loading="lazy" /></a> : <a className="grid aspect-[4/3] place-items-center bg-slate-100 text-primary" href={src} target="_blank" rel="noreferrer"><Icon name="paper" cls="size-12" />افتح الملف</a>}
    <div className="grid gap-3 p-5"><div className="flex items-center justify-between gap-3"><h3 className="text-lg font-bold">{d.title}</h3><span className="mut text-xs">نسخة {d.no}</span></div>{d.notes && <p className="text-sm text-slate-600">{d.notes}</p>}
      {d.status === 'approved' ? <p className="flex items-center gap-2 text-sm text-green-700"><Icon name="approve" />وافقت عليه</p> : d.status === 'rejected' ? <p className="text-sm text-amber-700">طلبت تعديل: «{d.decisionNote}». هنبعتلك نسخة جديدة قريب.</p>
        : <><label className="text-sm">اسمك<input className="field mt-1" value={name} onChange={(x) => setName(x.target.value)} maxLength={120} /></label>{mode === 'no' && <textarea className="field" placeholder="عايز تغيّر إيه؟" value={note} onChange={(x) => setNote(x.target.value)} autoFocus />}
          <div className="flex gap-2">{mode === 'no' ? <><button className="btn btn-primary flex-1 justify-center" disabled={m.isPending || !name.trim() || !note.trim()} onClick={() => m.mutate(false)}>ابعت التعديل</button><button className="btn" onClick={() => setMode('')}>رجوع</button></> : <><button className="btn btn-primary flex-1 justify-center" disabled={m.isPending || !name.trim()} onClick={() => m.mutate(true)}><Icon name="approve" />موافق</button><button className="btn flex-1 justify-center" onClick={() => setMode('no')}><Icon name="edit" />عايز تعديل</button></>}</div></>}</div></article>;
}
function Sign({ label, t, path, done }: { label: string; t: string; path: string; done: () => void }) {
  const [name, setName] = useState(savedName()), m = useMutation({ mutationFn: () => post(`/c/${t}/${path}`, { name }), onSuccess: () => { keepName(name); toast('وصلتنا موافقتك'); done(); }, onError: (x) => toast(msg(x), true) });
  return <form className="card flex-row flex-wrap items-end gap-3" onSubmit={(x) => { x.preventDefault(); m.mutate(); }}><label className="min-w-52 flex-1 text-sm">اسمك<input className="field mt-1" value={name} onChange={(x) => setName(x.target.value)} maxLength={120} /></label><button className="btn btn-primary" disabled={m.isPending || !name.trim()}><Icon name="approve" />{label}</button></form>;
}
export function Gallery({ photos, src }: { photos: { id: number; mime: string; name: string }[]; src: (id: number) => string }) {
  const [open, setOpen] = useState<number | null>(null), list = photos, cur = open !== null ? list[open] : null;
  useEffect(() => { if (open === null) return; const k = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(null); if (e.key === 'ArrowLeft') setOpen((o) => (o! + 1) % list.length); if (e.key === 'ArrowRight') setOpen((o) => (o! - 1 + list.length) % list.length); }; addEventListener('keydown', k); return () => removeEventListener('keydown', k); }, [open, list.length]);
  return <><div className={`columns-2 gap-3 [&>*]:mb-3 ${list.length % 3 === 0 || list.length > 4 ? 'sm:columns-3' : ''}`}>{list.map((p, i) => <button key={p.id} className="block w-full overflow-hidden rounded-2xl" onClick={() => setOpen(i)}>{p.mime.startsWith('video/') ? <video src={src(p.id)} className="w-full" muted playsInline preload="metadata" /> : <img src={src(p.id)} alt={p.name} loading="lazy" className="w-full transition duration-500 hover:scale-105" />}</button>)}</div>
    {cur && <div className="fixed inset-0 z-50 grid place-items-center bg-black/90 p-4" onClick={() => setOpen(null)} role="dialog" aria-label="الصورة"><button className="absolute top-4 end-4 grid size-11 place-items-center rounded-full bg-white/10 text-white" aria-label="اقفل"><Icon name="close" /></button>{cur.mime.startsWith('video/') ? <video src={src(cur.id)} controls autoPlay className="max-h-[88dvh] max-w-full rounded-xl" onClick={(e) => e.stopPropagation()} /> : <img src={src(cur.id)} alt={cur.name} className="max-h-[88dvh] max-w-full rounded-xl object-contain" />}{list.length > 1 && <><button className="absolute start-3 grid size-12 place-items-center rounded-full bg-white/10 text-white" aria-label="اللي قبلها" onClick={(e) => { e.stopPropagation(); setOpen((open! - 1 + list.length) % list.length); }}><Icon name="right" /></button><button className="absolute end-3 grid size-12 place-items-center rounded-full bg-white/10 text-white" aria-label="اللي بعدها" onClick={(e) => { e.stopPropagation(); setOpen((open! + 1) % list.length); }}><Icon name="left" /></button></>}</div>}</>;
}
function Review({ v, t, done }: { v: View; t: string; done: () => void }) {
  const f = v.feedback, [rating, setRating] = useState(f?.rating ?? 0), [comment, setComment] = useState(f?.comment ?? ''), [name, setName] = useState(f?.name ?? savedName()), [pub, setPub] = useState(f?.allowPublish ?? true), [edit, setEdit] = useState(!f);
  const m = useMutation({ mutationFn: () => post(`/c/${t}/feedback`, { name, rating, comment, allowPublish: pub }), onSuccess: () => { keepName(name); toast('شكرًا على كلامك 🤍'); setEdit(false); done(); }, onError: (x) => toast(msg(x), true) });
  const memory = `${location.origin}/m/${v.share}`;
  return <Section id="review" icon="heart" title="رأيك يهمنا" note="سؤالين بس، وبيفرقوا معانا جدًا">
    {edit ? <form className="card gap-4" onSubmit={(x) => { x.preventDefault(); m.mutate(); }}><div className="flex gap-1" dir="ltr" role="radiogroup" aria-label="التقييم">{[1, 2, 3, 4, 5].map((n) => <button key={n} type="button" role="radio" aria-checked={rating === n} aria-label={`${n} من 5`} className={`text-4xl transition hover:scale-110 ${n <= rating ? 'text-amber-400' : 'text-slate-200'}`} onClick={() => setRating(n)}>★</button>)}</div>
      <label className="text-sm">إيه اللي عجبك؟ وإيه اللي كان ممكن يبقى أحسن؟<textarea className="field mt-1.5" rows={4} value={comment} onChange={(x) => setComment(x.target.value)} maxLength={1500} /></label>
      <label className="text-sm">اسمك<input className="field mt-1.5" value={name} onChange={(x) => setName(x.target.value)} maxLength={120} /></label>
      <label className="flex items-center gap-3 text-sm"><input type="checkbox" className="switch" checked={pub} onChange={(x) => setPub(x.target.checked)} />موافق MOSTIIC تنشر كلامي وصور الإيفنت في شغلها</label>
      <button className="btn btn-primary justify-center" disabled={m.isPending || !rating || !name.trim()}>ابعت</button></form>
      : <div className="card gap-2"><p className="text-3xl text-amber-400">{'★'.repeat(f!.rating)}<span className="text-slate-200">{'★'.repeat(5 - f!.rating)}</span></p>{f!.comment && <p className="leading-7">«{f!.comment}»</p>}<button className="btn-link w-fit" onClick={() => setEdit(true)}>عدّل</button></div>}
    {v.photos.length > 0 && <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-gradient-to-l from-primary to-primary-dark p-5 text-white"><div><b className="text-lg">صفحة الذكرى بتاعتك جاهزة</b><p className="text-sm text-white/80">صور الإيفنت في صفحة حلوة تشاركها مع أهلك وصحابك</p></div><div className="flex gap-2"><a className="btn border-white bg-white text-primary-dark" href={memory} target="_blank" rel="noreferrer"><Icon name="star" />افتحها</a><button className="btn border-white/40 bg-transparent text-white" onClick={() => { if (navigator.share) void navigator.share({ title: v.event.title, url: memory }).catch(() => {}); else { void navigator.clipboard?.writeText(memory); toast('اللينك اتنسخ'); } }}><Icon name="share" />شارك</button></div></div>}
  </Section>;
}

/* ---------- صفحة الذكرى ---------- */
type Mem = { title: string; clientName: string; venue: string | null; startsAt: string; photos: { id: number; mime: string; name: string; at: string }[]; words: { name: string; rating: number; comment: string } | null };
export function Memory() {
  const { t = '' } = useParams(), q = useQuery({ queryKey: ['m', t], queryFn: () => api<Mem>(`/m/${t}`), retry: false }), src = (id: number) => `/api/m/${t}/files/${id}`;
  useEffect(() => { document.title = q.data ? `${q.data.title} · MOSTIIC` : 'MOSTIIC'; }, [q.data]);
  if (!q.data) return <div className="grid min-h-dvh place-items-center text-white"><span className="logo text-4xl">{q.isLoading ? 'MOSTIIC' : 'الصفحة دي مش موجودة'}</span></div>;
  const m = q.data, cover = m.photos.find((p) => p.mime.startsWith('image/'));
  return <div className="memory min-h-dvh bg-[#0b1626] text-white">
    <header className="relative grid min-h-[78dvh] place-items-end overflow-hidden">{cover && <img src={src(cover.id)} alt="" className="absolute inset-0 size-full scale-105 object-cover" />}<span className="absolute inset-0 bg-gradient-to-t from-[#0b1626] via-[#0b1626]/40 to-transparent" />
      <div className="relative mx-auto grid w-full max-w-5xl gap-3 px-6 pb-14"><span className="flex items-center justify-between"><span className="logo text-2xl text-white/90" dir="ltr">MOSTIIC</span><LangSwitch cls="text-white hover:bg-white/10" /></span><h1 className="text-4xl leading-tight font-bold text-white sm:text-6xl">{m.title}</h1><p className="text-lg text-white/80">{fullDay(m.startsAt)}{m.venue && ` · ${m.venue}`}</p></div></header>
    <main className="mx-auto grid max-w-5xl gap-14 px-4 pb-16 sm:px-6">
      {m.words && <blockquote className="mx-auto grid max-w-2xl gap-3 text-center"><p className="text-2xl text-amber-300">{'★'.repeat(m.words.rating)}</p><p className="text-2xl leading-relaxed sm:text-3xl">«{m.words.comment}»</p><footer className="text-white/60">{m.words.name}</footer></blockquote>}
      <Gallery photos={m.photos} src={src} />
      <footer className="grid justify-items-center gap-2 border-t border-white/10 pt-10 text-center"><p className="text-white/70">اليوم ده اتنظّم بحب من</p><a href="https://mostiic.com" target="_blank" rel="noreferrer" className="logo text-4xl text-white no-underline" dir="ltr">MOSTIIC</a><p className="text-sm text-white/50">تنظيم وإدارة الإيفنتات</p></footer>
    </main></div>;
}
