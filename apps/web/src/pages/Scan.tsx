import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import QRCode from 'qrcode';
import jsQR from 'jsqr';
import { LossIn, OutIn, ReturnIn, SECTION } from '@mostiic/shared';
import { post } from '../lib/api';
import { day, num } from '../lib/format';
import { useCan, useGet } from '../lib/live';
import type { Stock, StockFull } from '../lib/types';
import { Empty, FormButton, Icon, Load, PageHead, SECTION_ICON, Search, Stats } from '../ui/kit';

/** اللينك اللي جوه الـ QR: أي كاميرا موبايل تفتحه على صفحة الصنف على طول */
export const scanUrl = (id: number) => `${location.origin}/s/${id}`;
const idFrom = (text: string) => { const m = /\/s\/(\d+)(?:[/?#]|$)/.exec(text) ?? /^(\d+)$/.exec(text.trim()); return m ? +m[1]! : null; };

function Qr({ text, size = 120 }: { text: string; size?: number }) {
  const [svg, setSvg] = useState('');
  useEffect(() => { let on = true; void QRCode.toString(text, { type: 'svg', margin: 0, errorCorrectionLevel: 'M', color: { dark: '#0b2545', light: '#ffffff' } }).then((s) => on && setSvg(s)); return () => { on = false; }; }, [text]);
  return <span className="block" style={{ width: size, height: size }} dangerouslySetInnerHTML={{ __html: svg }} aria-label="QR" />;
}

/** ستيكرات QR تتطبع وتتلزق على الحاجات */
export function Labels() {
  const q = useGet<Stock[]>(['stock', 'all'], '/stock'), [cat, setCat] = useState(''), [text, setText] = useState(''), [off, setOff] = useState<Set<number>>(new Set()), [copies, setCopies] = useState(1);
  const list = useMemo(() => (q.data ?? []).filter((i) => (!cat || i.category === cat) && (!text || `${i.name} ${i.location ?? ''} ${i.serial ?? ''}`.includes(text))), [q.data, cat, text]);
  const print = list.filter((i) => !off.has(i.id)).flatMap((i) => Array.from({ length: copies }, (_, k) => ({ i, k })));
  return <div className="grid gap-5"><div className="noprint grid gap-5"><PageHead icon="qr" title="ستيكرات QR" note="اطبعها على ورق ستيكر A4 والزقها على الحاجات. أي موبايل يصوّرها يفتح الصنف على طول ويسجّل خروج أو رجوع"><Link className="btn" to="/stock"><Icon name="next" />المخزن</Link><button className="btn btn-primary" disabled={!print.length} onClick={() => window.print()}><Icon name="print" />اطبع {print.length} ستيكر</button></PageHead>
    <div className="box flex flex-wrap items-center gap-3 p-3"><Search value={text} onChange={setText} label="دوّر بالاسم أو المكان أو السيريال" /><select className="field w-48" aria-label="القسم" value={cat} onChange={(e) => setCat(e.target.value)}><option value="">كل الأقسام</option>{Object.entries(SECTION).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select><label className="flex items-center gap-2 text-sm">نسخ لكل صنف<input className="field w-20" inputMode="numeric" value={copies} onChange={(e) => setCopies(Math.max(1, Math.min(50, +e.target.value || 1)))} /></label></div>
    <p className="mut text-sm">دوس على الستيكر عشان تشيله من الطباعة.</p></div>
    <Load q={q}>{() => list.length ? <><div className="labels noprint">{list.map((i) => <button key={i.id} className={`label ${off.has(i.id) ? 'off' : ''}`} onClick={() => { const n = new Set(off); if (n.has(i.id)) n.delete(i.id); else n.add(i.id); setOff(n); }}><Sticker i={i} /></button>)}</div>
      <div className="print-only">{print.map(({ i, k }) => <div key={`${i.id}-${k}`} className="label"><Sticker i={i} /></div>)}</div></> : <Empty text="مفيش أصناف" />}</Load></div>;
}
const Sticker = ({ i }: { i: Stock }) => <><Qr text={scanUrl(i.id)} size={96} /><span className="grid min-w-0 content-center gap-0.5 text-start"><b className="line-clamp-2 text-sm leading-snug text-slate-900">{i.name}</b><span className="text-[0.7rem] text-slate-500">{SECTION[i.category]}{i.location && ` · ${i.location}`}</span>{i.serial && <span className="text-[0.7rem] text-slate-500" dir="ltr">{i.serial}</span>}<span className="mt-1 flex items-center gap-1"><span className="logo text-xs text-primary-dark" dir="ltr">MOSTIIC</span><span className="num text-[0.65rem] text-slate-400">#{i.id}</span></span></span></>;

/** كاميرا الموبايل جوه السيستم: صوّر الستيكر يفتح الصنف */
export function ScanCam() {
  const v = useRef<HTMLVideoElement>(null), c = useRef<HTMLCanvasElement>(null), nav = useNavigate(), [err, setErr] = useState(''), [code, setCode] = useState('');
  useEffect(() => {
    let stream: MediaStream | null = null, raf = 0, done = false;
    const Det = (window as unknown as { BarcodeDetector?: new (o: object) => { detect: (s: HTMLVideoElement) => Promise<{ rawValue: string }[]> } }).BarcodeDetector, det = Det ? new Det({ formats: ['qr_code'] }) : null;
    const hit = (text: string) => { const id = idFrom(text); if (id && !done) { done = true; navigator.vibrate?.(60); nav(`/s/${id}`); } };
    const tick = async () => {
      const el = v.current; if (!el || done) return;
      if (el.readyState >= 2) {
        if (det) { try { const r = await det.detect(el); if (r[0]) hit(r[0].rawValue); } catch { /* نكمل بالطريقة التانية */ } }
        else { const cv = c.current!, w = el.videoWidth, h = el.videoHeight, s = Math.min(1, 640 / w); cv.width = w * s; cv.height = h * s; const x = cv.getContext('2d', { willReadFrequently: true })!; x.drawImage(el, 0, 0, cv.width, cv.height); const r = jsQR(x.getImageData(0, 0, cv.width, cv.height).data, cv.width, cv.height); if (r) hit(r.data); }
      }
      raf = requestAnimationFrame(() => void tick());
    };
    navigator.mediaDevices?.getUserMedia({ video: { facingMode: 'environment' }, audio: false }).then((s) => { stream = s; if (v.current) { v.current.srcObject = s; void v.current.play(); raf = requestAnimationFrame(() => void tick()); } }).catch(() => setErr('مش قادر أفتح الكاميرا. اسمح للمتصفح يستخدمها، أو اكتب رقم الصنف تحت.'));
    if (!navigator.mediaDevices) setErr('المتصفح ده مش بيدعم الكاميرا. اكتب رقم الصنف تحت.');
    return () => { done = true; cancelAnimationFrame(raf); stream?.getTracks().forEach((t) => t.stop()); };
  }, [nav]);
  return <div className="grid gap-5"><PageHead icon="scan" title="سكان" note="وجّه الكاميرا على ستيكر الصنف" />
    <div className="relative mx-auto aspect-square w-full max-w-md overflow-hidden rounded-[1.5rem] bg-slate-900" style={{ boxShadow: 'var(--shadow-lift)' }}><video ref={v} className="size-full object-cover" playsInline muted /><canvas ref={c} className="hidden" />
      <span className="pointer-events-none absolute inset-[18%] rounded-3xl border-4 border-white/80 shadow-[0_0_0_999px_rgb(0_0_0/.35)]" /><span className="scanline pointer-events-none absolute inset-x-[18%] top-[18%] h-0.5 bg-primary shadow-[0_0_12px_var(--color-primary)]" />
      {err && <p className="absolute inset-x-4 bottom-4 rounded-xl bg-white/95 p-3 text-center text-sm text-slate-700">{err}</p>}</div>
    <form className="mx-auto flex w-full max-w-md gap-2" onSubmit={(e) => { e.preventDefault(); const id = idFrom(code); if (id) nav(`/s/${id}`); }}><input className="field" inputMode="numeric" placeholder="أو اكتب رقم الصنف (اللي جنب #)" value={code} onChange={(e) => setCode(e.target.value)} /><button className="btn btn-primary">افتح</button></form></div>;
}

/** اللي بيفتح لما تصوّر الستيكر: الصنف وحجوزاته وأزرار الخروج والرجوع */
export function ScanItem() {
  const { id } = useParams(), q = useGet<StockFull>(['stock', 'item', +id!], `/stock/${id}`), can = useCan();
  return <Load q={q}>{(i) => { const active = i.reservations.filter((r) => r.qty > r.out || r.left > 0).sort((a, b) => +new Date(a.fromAt) - +new Date(b.fromAt));
    return <div className="grid gap-5"><PageHead icon={SECTION_ICON[i.category]} title={i.name} note={`${SECTION[i.category]}${i.location ? ` · ${i.location}` : ''}${i.serial ? ` · ${i.serial}` : ''}`}><Link className="btn" to="/scan"><Icon name="scan" />سكان تاني</Link><Link className="btn" to={`/stock/${i.id}`}>كل التفاصيل</Link></PageHead>
      <Stats items={[{ icon: 'check', title: 'جوه المخزن', value: num(i.inside), main: true }, { icon: 'delivery', title: 'بره', value: num(i.total - i.inside - i.broken) }, { icon: 'repair', title: 'في الصيانة', value: num(i.broken), bad: i.broken > 0 }, { icon: 'stock', title: 'الكل', value: num(i.total) }]} />
      {!can('store') ? <p className="box text-sm">الخروج والرجوع بيسجّلهم مسؤول المخزن أو المدير.</p> : active.length ? active.map((r) => { const late = r.left > 0 && new Date(r.toAt) < new Date();
        return <section key={r.id} className={`box grid gap-4 ${late ? 'border-red-200 bg-red-50/40' : ''}`}><div className="flex flex-wrap items-center justify-between gap-3"><div><Link className="text-lg font-bold text-slate-800 no-underline hover:text-primary" to={`/events/${r.eventId}/stock`}>{r.event}</Link><p className="mut text-sm">{day(r.fromAt)} لـ {day(r.toAt)}</p></div>{late && <span className="tag red">المفروض كان رجع</span>}</div>
          <div className="grid grid-cols-4 gap-2 text-center text-sm">{([['محجوز', r.qty], ['خرج', r.out], ['رجع', r.back], ['لسه بره', r.left]] as const).map(([l, n]) => <div key={l} className="rounded-xl bg-slate-50 py-2"><b className="num block text-xl text-slate-800">{num(n)}</b><span className="mut text-xs">{l}</span></div>)}</div>
          <div className="grid grid-cols-3 gap-2">{r.qty > r.out ? <FormButton label="خروج" icon="delivery" cls="btn btn-primary justify-center py-3" title={`خروج لـ ${r.event}`} fields={[{ name: 'qty', label: 'العدد', type: 'number' }, { name: 'recipient', label: 'مين استلم' }, { name: 'note', label: 'ملاحظة' }]} init={{ qty: r.qty - r.out }} fixed={{ eventId: r.eventId }} schema={OutIn} submit="سجّل الخروج" onSend={(v) => post(`/stock/${i.id}/out`, v)} /> : <span />}
            {r.left > 0 ? <FormButton label="رجوع" icon="receive" cls="btn btn-primary justify-center py-3" title={`رجوع من ${r.event}`} fields={[{ name: 'good', label: 'رجع سليم', type: 'number', half: true }, { name: 'damaged', label: 'رجع تالف', type: 'number', half: true }, { name: 'note', label: 'ملاحظة' }]} init={{ good: r.left, damaged: 0 }} fixed={{ eventId: r.eventId }} schema={ReturnIn} submit="سجّل الرجوع" onSend={(v) => post(`/stock/${i.id}/return`, v)} /> : <span />}
            {r.left > 0 ? <FormButton label="فقد" icon="danger" cls="btn btn-danger justify-center py-3" title={`فقد في ${r.event}`} fields={[{ name: 'qty', label: 'العدد', type: 'number' }, { name: 'note', label: 'حصل إيه' }]} init={{ qty: 1 }} fixed={{ eventId: r.eventId }} schema={LossIn} submit="سجّل الفقد" onSend={(v) => post(`/stock/${i.id}/loss`, v)} /> : <span />}</div></section>; })
        : <Empty text="الصنف ده مش محجوز لأي إيفنت دلوقتي"><Link className="btn" to={`/stock/${i.id}`}>احجزه من صفحته</Link></Empty>}
    </div>; }}</Load>;
}
