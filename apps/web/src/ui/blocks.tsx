import type { ReactNode } from 'react';
import type { UseQueryResult } from '@tanstack/react-query';
import { Icon, type IconName } from './icon';

/** عنوان الصفحة: أيقونة واسم وزراير */
export const PageHead = ({ icon, title, note, children }: { icon: IconName; title: ReactNode; note?: ReactNode; children?: ReactNode }) => <div className="flex flex-wrap items-center justify-between gap-4"><div className="flex items-center gap-3"><span className="grid size-12 place-items-center rounded-2xl bg-white text-primary ring-1 ring-slate-200/80" style={{ boxShadow: 'var(--shadow-soft)' }}><Icon name={icon} cls="size-6" /></span><div><h1>{title}</h1>{note && <p className="mut text-sm">{note}</p>}</div></div>{children && <div className="flex flex-wrap items-center gap-3">{children}</div>}</div>;

export type Stat = { icon: IconName; title: string; value: ReactNode; note?: ReactNode; bad?: boolean; main?: boolean };
/** كروت الأرقام */
export const Stats = ({ items }: { items: (Stat | false | null | undefined)[] }) => <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">{items.filter((x): x is Stat => !!x).map((s) => <div key={s.title} className={`relative overflow-hidden rounded-[1.25rem] border p-5 max-sm:p-4 ${s.main ? 'border-primary-dark/40 text-white' : 'border-slate-200/70 bg-white'}`} style={s.main ? { background: 'linear-gradient(135deg, var(--color-primary), var(--color-primary-dark))', boxShadow: 'var(--shadow-lift)' } : { boxShadow: 'var(--shadow-soft)' }}>
  {s.main && <span className="pointer-events-none absolute -top-10 -end-10 size-32 rounded-full bg-white/10" />}
  <div className="relative flex items-center gap-2.5 text-sm"><span className={`grid size-10 shrink-0 place-items-center rounded-xl ${s.main ? 'bg-white/15 ring-1 ring-white/20' : s.bad ? 'bg-red-50 text-danger ring-1 ring-red-100' : 'bg-primary/8 text-primary ring-1 ring-primary/10'}`}><Icon name={s.icon} cls="size-[1.35rem]" /></span><span className={s.main ? 'text-white/90' : 'text-slate-500'}>{s.title}</span></div>
  <div className={`num relative mt-3 text-2xl font-bold tracking-tight sm:text-[1.75rem] ${s.bad && !s.main ? 'text-danger' : s.main ? '' : 'text-slate-800'}`}>{s.value}</div>{s.note && <div className={`relative mt-0.5 text-xs ${s.main ? 'text-white/80' : 'text-slate-500'}`}>{s.note}</div>}</div>)}</div>;

export const Empty = ({ text, children }: { text: string; children?: ReactNode }) => <div className="empty"><p>{text}</p>{children}</div>;
export function Load<T>({ q, children }: { q: UseQueryResult<T>; children: (d: T) => ReactNode }) {
  if (q.data !== undefined) return <>{children(q.data)}</>;
  return q.error ? <Empty text={q.error.message}><button className="btn" onClick={() => void q.refetch()}>جرّب تاني</button></Empty> : <div className="grid gap-3" aria-busy="true" aria-label="بيحمّل">{[0, 1, 2].map((i) => <div key={i} className="h-16 animate-pulse rounded-2xl bg-white" />)}</div>;
}
export const Prog = ({ n, of }: { n: number; of: number }) => <div className="prog" role="progressbar" aria-label="الإنجاز" aria-valuenow={of ? Math.round((n / of) * 100) : 0}><i style={{ width: `${of ? (n / of) * 100 : 0}%` }} /></div>;
