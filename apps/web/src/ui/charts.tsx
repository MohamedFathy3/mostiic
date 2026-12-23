import { useEffect, useRef, useState, type ReactNode } from 'react';

/** عرض العنصر الفعلي عشان الرسمة تتظبط على أي شاشة من غير ما الكلام يتمط */
function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null), [w, setW] = useState(0);
  useEffect(() => { const el = ref.current; if (!el) return; const ro = new ResizeObserver(([e]) => setW(Math.round(e!.contentRect.width))); ro.observe(el); return () => ro.disconnect(); }, []);
  return [ref, w] as const;
}
const nice = (max: number) => { if (max <= 0) return 4; const p = 10 ** Math.floor(Math.log10(max)), n = max / p; return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p; };
const short = (n: number) => (n >= 1e6 ? `${+(n / 1e6).toFixed(1)}م` : n >= 1e3 ? `${+(n / 1e3).toFixed(n >= 1e4 ? 0 : 1)}ك` : String(Math.round(n)));
function Tip({ x, w, children }: { x: number; w: number; children: ReactNode }) {
  const left = Math.min(Math.max(x, 70), w - 70);
  return <div className="pointer-events-none absolute top-1 z-10 -translate-x-1/2 rounded-xl bg-slate-900 px-3 py-2 text-xs whitespace-nowrap text-white shadow-lg" style={{ left }} dir="rtl">{children}</div>;
}

/** خط بمساحة تحته لكمية واحدة عبر الأيام، ومعاه خط رأسي وبيانات لما الماوس يعدّي */
export function AreaChart({ data, label, unit = '', h = 190 }: { data: { x: string; y: number }[]; label: (x: string) => string; unit?: string; h?: number }) {
  const [ref, w] = useWidth<HTMLDivElement>(), [hi, setHi] = useState<number | null>(null);
  const pad = { l: 30, r: 10, t: 14, b: 26 }, iw = Math.max(1, w - pad.l - pad.r), ih = h - pad.t - pad.b, top = Math.max(nice(Math.max(...data.map((d) => d.y), 1)), 4);
  const X = (i: number) => pad.l + (data.length < 2 ? iw / 2 : (i / (data.length - 1)) * iw), Y = (v: number) => pad.t + ih - (v / top) * ih;
  const line = data.map((d, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)},${Y(d.y).toFixed(1)}`).join(''), area = `${line}L${X(data.length - 1)},${pad.t + ih}L${X(0)},${pad.t + ih}Z`;
  const ticks = [0, top / 2, top], every = Math.ceil(data.length / Math.max(2, Math.floor(iw / 64)));
  const move = (cx: number) => { const i = Math.round(((cx - pad.l) / iw) * (data.length - 1)); setHi(Math.max(0, Math.min(data.length - 1, i))); };
  return <div ref={ref} className="relative" dir="ltr" onPointerLeave={() => setHi(null)} onPointerMove={(e) => move(e.clientX - e.currentTarget.getBoundingClientRect().left)}>
    {w > 0 && <svg width={w} height={h} role="img" aria-label="رسمة"><defs><linearGradient id="ag" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="var(--color-primary)" stopOpacity=".28" /><stop offset="1" stopColor="var(--color-primary)" stopOpacity="0" /></linearGradient></defs>
      {ticks.map((t) => <g key={t}><line x1={pad.l} x2={w - pad.r} y1={Y(t)} y2={Y(t)} stroke="#e2e8f0" strokeDasharray={t ? '3 4' : undefined} /><text x={pad.l - 6} y={Y(t)} fontSize="10" fill="#94a3b8" textAnchor="end" dominantBaseline="middle">{short(t)}</text></g>)}
      <path d={area} fill="url(#ag)" /><path d={line} fill="none" stroke="var(--color-primary)" strokeWidth="2.25" strokeLinejoin="round" strokeLinecap="round" />
      {data.map((d, i) => (i % every === 0 && data.length - 1 - i >= every) || i === data.length - 1 ? <text key={d.x} x={X(i)} y={h - 8} fontSize="10" fill="#94a3b8" textAnchor={i === 0 ? 'start' : i === data.length - 1 ? 'end' : 'middle'}>{label(d.x)}</text> : null)}
      {hi !== null && <g><line x1={X(hi)} x2={X(hi)} y1={pad.t} y2={pad.t + ih} stroke="#94a3b8" strokeDasharray="2 3" /><circle cx={X(hi)} cy={Y(data[hi]!.y)} r="5" fill="var(--color-primary)" stroke="#fff" strokeWidth="2" /></g>}
      {hi === null && <circle cx={X(data.length - 1)} cy={Y(data.at(-1)!.y)} r="4" fill="var(--color-primary)" stroke="#fff" strokeWidth="2" />}
    </svg>}
    {hi !== null && <Tip x={X(hi)} w={w}><b className="num">{data[hi]!.y}</b> {unit} · {label(data[hi]!.x)}</Tip>}
  </div>;
}

/** أعمدة متجمّعة لكل شهر: كذا كمية جنب بعض، بمفتاح ألوان وبيانات لما الماوس يعدّي */
export function GroupedBars({ data, series, label, fmt, h = 220 }: { data: ({ x: string } & Record<string, number | string>)[]; series: { key: string; name: string; color: string }[]; label: (x: string) => string; fmt: (n: number) => string; h?: number }) {
  const [ref, w] = useWidth<HTMLDivElement>(), [hi, setHi] = useState<number | null>(null);
  const pad = { l: 38, r: 8, t: 12, b: 26 }, iw = Math.max(1, w - pad.l - pad.r), ih = h - pad.t - pad.b;
  const vals = data.flatMap((d) => series.map((s) => Number(d[s.key]))), top = nice(Math.max(...vals, 1)), bottom = Math.min(0, ...vals) < 0 ? -nice(-Math.min(...vals)) : 0;
  const Y = (v: number) => pad.t + ((top - v) / (top - bottom)) * ih, band = iw / data.length, gap = 3, bw = Math.min(26, (band * 0.62 - gap * (series.length - 1)) / series.length);
  return <div className="grid gap-3"><div className="flex flex-wrap gap-4 text-xs text-slate-600">{series.map((s) => <span key={s.key} className="flex items-center gap-1.5"><i className="size-2.5 rounded-sm" style={{ background: s.color }} />{s.name}</span>)}</div>
    <div ref={ref} className="relative" dir="ltr" onPointerLeave={() => setHi(null)}>
      {w > 0 && <svg width={w} height={h} role="img" aria-label="رسمة أعمدة">
        {[bottom, (top + bottom) / 2, top].filter((t, i, a) => a.indexOf(t) === i).map((t) => <g key={t}><line x1={pad.l} x2={w - pad.r} y1={Y(t)} y2={Y(t)} stroke="#e2e8f0" strokeDasharray={t ? '3 4' : undefined} /><text x={pad.l - 6} y={Y(t)} fontSize="10" fill="#94a3b8" textAnchor="end" dominantBaseline="middle">{short(t)}</text></g>)}
        {bottom < 0 && <line x1={pad.l} x2={w - pad.r} y1={Y(0)} y2={Y(0)} stroke="#94a3b8" />}
        {data.map((d, i) => { const x0 = pad.l + i * band + (band - (bw * series.length + gap * (series.length - 1))) / 2;
          return <g key={d.x} onPointerEnter={() => setHi(i)}><rect x={pad.l + i * band} y={pad.t} width={band} height={ih} fill={hi === i ? '#f1f5f9' : 'transparent'} rx="6" />
            {series.map((s, k) => { const v = Number(d[s.key]), y = Y(Math.max(0, v)), hh = Math.abs(Y(v) - Y(0)); return <rect key={s.key} x={x0 + k * (bw + gap)} y={y} width={bw} height={Math.max(hh, v ? 2 : 0)} rx={Math.min(4, bw / 2)} fill={s.color} />; })}
            <text x={pad.l + i * band + band / 2} y={h - 8} fontSize="10" fill="#94a3b8" textAnchor="middle">{label(d.x)}</text></g>; })}
      </svg>}
      {hi !== null && <Tip x={pad.l + hi * band + band / 2} w={w}><b>{label(data[hi]!.x)}</b>{series.map((s) => <span key={s.key} className="flex items-center gap-1.5"><i className="size-2 rounded-sm" style={{ background: s.color }} />{s.name}: <b className="num">{fmt(Number(data[hi]![s.key]))}</b></span>)}</Tip>}
    </div></div>;
}

/** شريط واحد مقسوم لأجزاء الكل، وتحته الأرقام بأسمائها */
export function SplitBar({ parts }: { parts: { name: string; n: number; color: string }[] }) {
  const total = parts.reduce((a, p) => a + p.n, 0) || 1, [hi, setHi] = useState<number | null>(null);
  return <div className="grid gap-4"><div className="flex h-4 gap-[2px] overflow-hidden rounded-full" dir="rtl" onPointerLeave={() => setHi(null)}>{parts.filter((p) => p.n).map((p, i) => <span key={p.name} title={`${p.name}: ${p.n}`} onPointerEnter={() => setHi(i)} className="h-full transition-opacity first:rounded-s-full last:rounded-e-full" style={{ width: `${(p.n / total) * 100}%`, background: p.color, opacity: hi === null || hi === i ? 1 : 0.45 }} />)}</div>
    <ul className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">{parts.map((p) => <li key={p.name} className="flex items-center justify-between gap-2"><span className="flex items-center gap-2 text-slate-600"><i className="size-2.5 rounded-full" style={{ background: p.color }} />{p.name}</span><span><b className="num text-slate-800">{p.n}</b> <span className="mut text-xs">{Math.round((p.n / total) * 100)}%</span></span></li>)}</ul></div>;
}

/** دايرة تقدّم صغيرة بالنسبة في النص */
export function Ring({ value, of, size = 64, color = 'var(--color-primary)', children }: { value: number; of: number; size?: number; color?: string; children?: ReactNode }) {
  const r = size / 2 - 5, c = 2 * Math.PI * r, p = of ? Math.min(1, value / of) : 0;
  return <span className="relative grid shrink-0 place-items-center" style={{ width: size, height: size }}><svg width={size} height={size} className="-rotate-90"><circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#e2e8f0" strokeWidth="6" /><circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth="6" strokeLinecap="round" strokeDasharray={`${c * p} ${c}`} /></svg><span className="absolute text-xs font-bold text-slate-800">{children ?? `${Math.round(p * 100)}%`}</span></span>;
}
