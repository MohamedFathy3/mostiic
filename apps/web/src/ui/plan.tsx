import { useRef, useState, type PointerEvent as PE } from 'react';
import { PLAN_ITEM } from '@mostiic/shared';
import { Icon } from './icon';

export type PItem = { id: string; type: keyof typeof PLAN_ITEM; x: number; y: number; w: number; h: number; rot?: number; label?: string | null; seats?: number };
export type PlanData = { width: number; height: number; items: PItem[]; approvedAt?: string | null; approvedBy?: string | null };

/** المقاسات الافتراضية بالمتر لكل حاجة بتتحط في المخطط */
export const DEFAULTS: Record<PItem['type'], Omit<PItem, 'id' | 'type' | 'x' | 'y'>> = {
  round: { w: 1.8, h: 1.8, seats: 10 }, rect: { w: 2.4, h: 1, seats: 8 }, chairs: { w: 6, h: 2, seats: 30 }, stage: { w: 8, h: 4, label: 'المسرح' }, screen: { w: 4, h: 0.3, label: 'شاشة' },
  light: { w: 0.6, h: 0.6 }, speaker: { w: 0.6, h: 0.6 }, bar: { w: 4, h: 1, label: 'البوفيه' }, entrance: { w: 3, h: 0.6, label: 'المدخل' }, photo: { w: 3, h: 2, label: 'ركن التصوير' }, plant: { w: 0.8, h: 0.8 }, label: { w: 4, h: 1, label: 'كلام' },
};
const seatsAround = (n: number, cx: number, cy: number, r: number) => Array.from({ length: n }, (_, i) => { const a = (i / n) * Math.PI * 2; return [cx + Math.cos(a) * r, cy + Math.sin(a) * r] as const; });

function Shape({ i, on }: { i: PItem; on: boolean }) {
  const cx = i.x + i.w / 2, cy = i.y + i.h / 2, stroke = on ? 'var(--color-primary)' : '#0f172a33', sw = on ? 0.08 : 0.04, t = (s: string, size = 0.45, fill = '#0f172a') => <text x={cx} y={cy} fontSize={size} fill={fill} textAnchor="middle" dominantBaseline="central" fontFamily="Cairo, sans-serif" fontWeight={600}>{s}</text>;
  const body = (() => {
    switch (i.type) {
      case 'round': return <>{seatsAround(i.seats ?? 0, cx, cy, i.w / 2 + 0.28).map(([x, y], k) => <circle key={k} cx={x} cy={y} r={0.2} fill="#cbd5e1" />)}<circle cx={cx} cy={cy} r={i.w / 2} fill="#fff" stroke={stroke} strokeWidth={sw} />{t(i.label || String(i.seats ?? ''), 0.4)}</>;
      case 'rect': { const n = i.seats ?? 0, side = Math.ceil(n / 2); return <>{Array.from({ length: n }, (_, k) => { const top = k < side, idx = top ? k : k - side, cnt = top ? side : n - side; return <circle key={k} cx={i.x + ((idx + 0.5) * i.w) / Math.max(1, cnt)} cy={top ? i.y - 0.28 : i.y + i.h + 0.28} r={0.2} fill="#cbd5e1" />; })}<rect x={i.x} y={i.y} width={i.w} height={i.h} rx={0.12} fill="#fff" stroke={stroke} strokeWidth={sw} />{t(i.label || String(n), 0.38)}</>; }
      case 'chairs': { const n = i.seats ?? 0, cols = Math.max(1, Math.floor(i.w / 0.55)), rows = Math.ceil(n / cols); return <><rect x={i.x} y={i.y} width={i.w} height={i.h} fill="#f8fafc" stroke={stroke} strokeWidth={sw} strokeDasharray="0.15 0.1" />{Array.from({ length: n }, (_, k) => <rect key={k} x={i.x + (k % cols) * (i.w / cols) + 0.08} y={i.y + Math.floor(k / cols) * (i.h / Math.max(1, rows)) + 0.06} width={Math.min(0.42, i.w / cols - 0.1)} height={Math.min(0.42, i.h / Math.max(1, rows) - 0.08)} rx={0.06} fill="#94a3b8" />)}</>; }
      case 'stage': return <><rect x={i.x} y={i.y} width={i.w} height={i.h} rx={0.15} fill="rgb(9 51 98)" stroke={stroke} strokeWidth={sw} />{t(i.label || 'المسرح', 0.6, '#fff')}</>;
      case 'screen': return <><rect x={i.x} y={i.y} width={i.w} height={i.h} fill="#0f172a" stroke={stroke} strokeWidth={sw} /><text x={cx} y={i.y + i.h + 0.4} fontSize={0.35} textAnchor="middle" fontFamily="Cairo" fill="#475569">{i.label || 'شاشة'}</text></>;
      case 'light': return <><circle cx={cx} cy={cy} r={i.w / 2} fill="#fde68a" stroke="#f59e0b" strokeWidth={on ? 0.08 : 0.04} /><circle cx={cx} cy={cy} r={i.w / 5} fill="#f59e0b" /></>;
      case 'speaker': return <><rect x={i.x} y={i.y} width={i.w} height={i.h} rx={0.08} fill="#334155" stroke={stroke} strokeWidth={sw} /><circle cx={cx} cy={cy} r={i.w / 4} fill="#94a3b8" /></>;
      case 'bar': return <><rect x={i.x} y={i.y} width={i.w} height={i.h} rx={0.12} fill="#fef3c7" stroke={on ? stroke : '#d97706'} strokeWidth={sw} />{t(i.label || 'البوفيه', 0.4, '#92400e')}</>;
      case 'entrance': return <><rect x={i.x} y={i.y} width={i.w} height={i.h} fill="#dcfce7" stroke={on ? stroke : '#16a34a'} strokeWidth={sw} />{t(i.label || 'المدخل', 0.35, '#166534')}</>;
      case 'photo': return <><rect x={i.x} y={i.y} width={i.w} height={i.h} rx={0.2} fill="#fce7f3" stroke={on ? stroke : '#db2777'} strokeWidth={sw} />{t(i.label || 'ركن التصوير', 0.38, '#9d174d')}</>;
      case 'plant': return <circle cx={cx} cy={cy} r={i.w / 2} fill="#86efac" stroke={on ? stroke : '#16a34a'} strokeWidth={sw} />;
      case 'label': return <>{on && <rect x={i.x} y={i.y} width={i.w} height={i.h} fill="none" stroke={stroke} strokeWidth={sw} strokeDasharray="0.15 0.1" />}{t(i.label || 'كلام', Math.min(0.7, i.h * 0.6), '#334155')}</>;
    }
  })();
  return <g transform={i.rot ? `rotate(${i.rot} ${cx} ${cy})` : undefined}>{body}</g>;
}

/** الرسمة نفسها، بتتعرض للعميل وجوه المحرر */
export function PlanSvg({ p, sel, onDown, svgRef }: { p: PlanData; sel?: string | null; onDown?: (e: PE<SVGGElement>, i: PItem) => void; svgRef?: React.Ref<SVGSVGElement> }) {
  const grid = [];
  for (let x = 1; x < p.width; x++) grid.push(<line key={`x${x}`} x1={x} y1={0} x2={x} y2={p.height} stroke={x % 5 ? '#e2e8f0' : '#cbd5e1'} strokeWidth={0.02} />);
  for (let y = 1; y < p.height; y++) grid.push(<line key={`y${y}`} x1={0} y1={y} x2={p.width} y2={y} stroke={y % 5 ? '#e2e8f0' : '#cbd5e1'} strokeWidth={0.02} />);
  return <svg ref={svgRef} viewBox={`-0.8 -0.8 ${p.width + 1.6} ${p.height + 1.6}`} className="h-auto w-full touch-none select-none" style={{ direction: 'ltr' }} role="img" aria-label="مخطط المكان">
    <rect x={0} y={0} width={p.width} height={p.height} rx={0.2} fill="#fff" stroke="#94a3b8" strokeWidth={0.06} />{grid}
    <text x={p.width / 2} y={-0.3} fontSize={0.4} textAnchor="middle" fill="#64748b" fontFamily="Cairo">{p.width} متر</text>
    {p.items.map((i) => <g key={i.id} onPointerDown={onDown && ((e) => onDown(e, i))} style={{ cursor: onDown ? 'grab' : undefined }}><Shape i={i} on={sel === i.id} /></g>)}
  </svg>;
}
export const planCount = (items: PItem[]) => items.reduce((a, i) => ({ seats: a.seats + (i.seats ?? 0), tables: a.tables + (i.type === 'round' || i.type === 'rect' ? 1 : 0) }), { seats: 0, tables: 0 });

/** المحرر: تضيف وتسحب وتلف وتعدّل */
export function PlanEditor({ init, onSave, saving }: { init: PlanData; onSave: (p: PlanData) => void; saving: boolean }) {
  const [p, setP] = useState<PlanData>(init), [sel, setSel] = useState<string | null>(null), [dirty, setDirty] = useState(false), svg = useRef<SVGSVGElement>(null), drag = useRef<{ id: string; dx: number; dy: number } | null>(null);
  const cur = p.items.find((i) => i.id === sel), snap = (n: number) => Math.round(n * 4) / 4;
  const set = (f: (x: PlanData) => PlanData) => { setP(f); setDirty(true); };
  const put = (id: string, v: Partial<PItem>) => set((x) => ({ ...x, items: x.items.map((i) => (i.id === id ? { ...i, ...v } : i)) }));
  const pt = (e: { clientX: number; clientY: number }) => { const s = svg.current!, m = s.getScreenCTM()!.inverse(), q = new DOMPoint(e.clientX, e.clientY).matrixTransform(m); return { x: q.x, y: q.y }; };
  const add = (type: PItem['type']) => { const d = DEFAULTS[type], id = Math.random().toString(36).slice(2, 10); set((x) => ({ ...x, items: [...x.items, { id, type, ...d, x: snap(x.width / 2 - d.w / 2), y: snap(x.height / 2 - d.h / 2) }] })); setSel(id); };
  const down = (e: PE<SVGGElement>, i: PItem) => { e.stopPropagation(); (e.target as Element).setPointerCapture?.(e.pointerId); const q = pt(e); drag.current = { id: i.id, dx: q.x - i.x, dy: q.y - i.y }; setSel(i.id); };
  const move = (e: PE<SVGSVGElement>) => { const d = drag.current; if (!d) return; const q = pt(e); put(d.id, { x: snap(q.x - d.dx), y: snap(q.y - d.dy) }); };
  const n = planCount(p.items);
  return <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_18rem]">
    <div className="grid gap-3">
      <div className="box flex flex-wrap gap-1.5 p-2">{(Object.keys(PLAN_ITEM) as PItem['type'][]).map((k) => <button key={k} className="rounded-full px-3 py-1.5 text-sm hover:bg-primary/10 hover:text-primary" onClick={() => add(k)}>+ {PLAN_ITEM[k]}</button>)}</div>
      <div className="box overflow-hidden p-2" onPointerDown={() => setSel(null)}><div onPointerMove={(e) => move(e as unknown as PE<SVGSVGElement>)} onPointerUp={() => { drag.current = null; }} onPointerLeave={() => { drag.current = null; }}><PlanSvg p={p} sel={sel} onDown={down} svgRef={svg} /></div></div>
      <p className="mut text-xs">اسحب أي حاجة بالماوس أو بصباعك. المربع الصغير = متر، والغامق كل 5 متر.</p>
    </div>
    <aside className="grid content-start gap-3">
      <div className="box grid gap-3"><div className="flex items-center justify-between"><b>المكان</b>{dirty ? <span className="tag blue">فيه تعديل مش محفوظ</span> : <span className="tag ok">محفوظ</span>}</div>
        <div className="grid grid-cols-2 gap-2"><label className="text-sm">العرض (متر)<input className="field mt-1" inputMode="numeric" value={p.width} onChange={(e) => set((x) => ({ ...x, width: Math.max(5, Math.min(500, +e.target.value || 5)) }))} /></label><label className="text-sm">الطول (متر)<input className="field mt-1" inputMode="numeric" value={p.height} onChange={(e) => set((x) => ({ ...x, height: Math.max(5, Math.min(500, +e.target.value || 5)) }))} /></label></div>
        <p className="text-sm">ترابيزات: <b className="num">{n.tables}</b>، كراسي: <b className="num">{n.seats}</b></p>
        <button className="btn btn-primary justify-center" disabled={saving || !dirty} onClick={() => { onSave(p); setDirty(false); }}><Icon name="check" />{saving ? 'بيتحفظ…' : 'احفظ المخطط'}</button>
        {init.approvedAt && <p className="text-xs text-amber-700">العميل كان وافق على المخطط. لو حفظت تعديل، هيحتاج يوافق تاني.</p>}</div>
      {cur ? <div className="box grid gap-3"><div className="flex items-center justify-between"><b>{PLAN_ITEM[cur.type]}</b><button className="btn-link text-danger" onClick={() => { set((x) => ({ ...x, items: x.items.filter((i) => i.id !== cur.id) })); setSel(null); }}><Icon name="trash" />امسح</button></div>
        <label className="text-sm">الاسم أو الكلام<input className="field mt-1" value={cur.label ?? ''} maxLength={60} onChange={(e) => put(cur.id, { label: e.target.value })} /></label>
        {(cur.type === 'round' || cur.type === 'rect' || cur.type === 'chairs') && <label className="text-sm">عدد الكراسي<input className="field mt-1" inputMode="numeric" value={cur.seats ?? 0} onChange={(e) => put(cur.id, { seats: Math.max(0, Math.min(500, Math.round(+e.target.value || 0))) })} /></label>}
        <div className="grid grid-cols-2 gap-2"><label className="text-sm">العرض<input className="field mt-1" inputMode="decimal" value={cur.w} onChange={(e) => put(cur.id, { w: Math.max(0.2, +e.target.value || 0.2), ...(cur.type === 'round' || cur.type === 'plant' || cur.type === 'light' ? { h: Math.max(0.2, +e.target.value || 0.2) } : {}) })} /></label><label className="text-sm">الطول<input className="field mt-1" inputMode="decimal" value={cur.h} disabled={cur.type === 'round' || cur.type === 'plant' || cur.type === 'light'} onChange={(e) => put(cur.id, { h: Math.max(0.2, +e.target.value || 0.2) })} /></label></div>
        <div className="flex gap-2"><button className="btn flex-1 justify-center" onClick={() => put(cur.id, { rot: ((cur.rot ?? 0) + 15) % 360 })}>لف 15°</button><button className="btn flex-1 justify-center" onClick={() => { const id = Math.random().toString(36).slice(2, 10); set((x) => ({ ...x, items: [...x.items, { ...cur, id, x: cur.x + 0.5, y: cur.y + 0.5 }] })); setSel(id); }}><Icon name="copy" />كرّر</button></div></div>
        : <p className="box mut text-sm">دوس على أي حاجة في الرسمة عشان تعدّلها، أو ضيف من فوق.</p>}
    </aside></div>;
}
