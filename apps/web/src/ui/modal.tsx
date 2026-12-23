import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from './icon';

export function Modal({ title, wide, onClose, children }: { title: string; wide?: boolean; onClose: () => void; children: ReactNode }) {
  const r = useRef<HTMLDialogElement>(null);
  useEffect(() => { r.current?.showModal(); }, []);
  return createPortal(<dialog ref={r} className={wide ? 'wide' : ''} onClose={(e) => e.target === r.current && onClose()} aria-label={title}>
    <header className="mb-5 flex items-center justify-between gap-4 border-b border-slate-100 pb-4"><h2>{title}</h2><button className="text-slate-500 hover:text-danger" type="button" aria-label="اقفل" onClick={() => r.current?.close()}><Icon name="close" cls="size-7" /></button></header>
    <div className="stack">{children}</div></dialog>, document.body);
}
/** زرار بيتأكد قبل ما ينفّذ: ضغطتين */
export function Sure({ label, ask = 'متأكد؟ دوس تاني', onYes, cls = 'btn btn-danger' }: { label: string; ask?: string; onYes: () => void; cls?: string }) {
  const [a, set] = useState(false);
  useEffect(() => { if (!a) return; const t = setTimeout(() => set(false), 3500); return () => clearTimeout(t); }, [a]);
  return <button type="button" className={cls} onClick={() => { if (a) onYes(); set(!a); }}>{a ? ask : label}</button>;
}
