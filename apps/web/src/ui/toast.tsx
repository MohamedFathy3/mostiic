import { useSyncExternalStore } from 'react';
import { Icon } from './icon';
type T = { text: string; bad: boolean } | null;
let cur: T = null, timer = 0; const subs = new Set<() => void>();
const set = (t: T) => { cur = t; subs.forEach((f) => f()); };
export const toast = (text: string, bad = false) => { clearTimeout(timer); set({ text, bad }); timer = window.setTimeout(() => set(null), bad ? 6000 : 2800); };
export const Toast = () => {
  const t = useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => cur);
  return t ? <button key={t.text} ref={(e) => { e?.showPopover?.(); }} popover="manual" id="toast" className={t.bad ? 'bad' : ''} role="status" onClick={() => set(null)}><Icon name={t.bad ? 'danger' : 'check'} cls="size-6" />{t.text}</button> : null;
};
