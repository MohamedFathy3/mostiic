import { useDeferredValue, useState, useSyncExternalStore, type ReactNode } from 'react';
import { Icon } from './icon';

const mq = typeof matchMedia === 'function' ? matchMedia('(max-width: 640px)') : null;
const useNarrow = () => useSyncExternalStore((f) => { mq?.addEventListener('change', f); return () => mq?.removeEventListener('change', f); }, () => !!mq?.matches);

export type Col<T> = { head: string; cell: (r: T) => ReactNode; num?: boolean };
/** جدول واحد لكل السيستم: بحث، وصفحات، وعلى الموبايل كل صف بيبقى كارت */
export function DataTable<T extends { id: number }>({ rows, cols, search, find = 'دوّر', late, empty = 'مفيش حاجة هنا', per = 20, tools }: { rows: T[]; cols: Col<T>[]; search?: (r: T) => string; find?: string; late?: (r: T) => boolean; empty?: string; per?: number; tools?: ReactNode }) {
  const [text, setText] = useState(''), [at, setAt] = useState(0), narrow = useNarrow(), q = useDeferredValue(text.trim().toLowerCase());
  const l = search && q ? rows.filter((r) => search(r).toLowerCase().includes(q)) : rows, pages = Math.max(1, Math.ceil(l.length / per)), p = Math.min(at, pages - 1), page = l.slice(p * per, (p + 1) * per);
  return <div className="grid gap-3">
    {(search || tools) && <div className="box flex flex-wrap items-center gap-3 p-4">{search && <Search value={text} onChange={(v) => { setText(v); setAt(0); }} label={find} />}{tools}</div>}
    {!l.length ? <p className="empty">{q ? 'مفيش نتيجة بالكلام ده' : empty}</p> : narrow ? <ul className="grid gap-3">{page.map((r) => <li key={r.id} className={`card gap-1.5 text-sm ${late?.(r) ? 'late' : ''}`}>{cols.map((c, i) => { const x = c.cell(r); return x === null || x === undefined || x === '' ? null : c.head ? <div key={i} className={i ? 'flex justify-between gap-4' : 'text-base font-semibold text-slate-800'}>{i > 0 && <span className="mut shrink-0">{c.head}</span>}<div className={i ? 'text-end' : ''}>{x}</div></div> : <div key={i} className="mt-1">{x}</div>; })}</li>)}</ul>
      : <div className="scroll"><table className="table-report"><thead><tr>{cols.map((c, i) => <th key={i}>{c.head}</th>)}</tr></thead><tbody>{page.map((r) => <tr key={r.id} className={late?.(r) ? 'late' : ''}>{cols.map((c, i) => <td key={i} className={c.num ? 'num whitespace-nowrap' : ''}>{c.cell(r)}</td>)}</tr>)}</tbody></table></div>}
    {pages > 1 && <nav className="flex items-center justify-between gap-4 text-sm" aria-label="الصفحات"><button className="btn" disabled={!p} onClick={() => setAt(p - 1)}><Icon name="prev" />اللي قبله</button><span className="num">صفحة {p + 1} من {pages}</span><button className="btn" disabled={p === pages - 1} onClick={() => setAt(p + 1)}>اللي بعده<Icon name="next" /></button></nav>}
  </div>;
}
export const Search = ({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) => <div className="relative min-w-52 flex-1"><span className="pointer-events-none absolute inset-y-0 start-0 flex items-center ps-4 text-primary"><Icon name="search" /></span><input type="search" className="field ps-11" value={value} onChange={(e) => onChange(e.target.value)} placeholder={label} aria-label={label} /></div>;
/** جدول صغير بعنوان، لما الصفوف مكتوبة بإيدك */
export const Tbl = ({ title, head, rows }: { title: string; head: string[]; rows: ReactNode[] }) => rows.length ? <section><h2>{title}</h2><div className="scroll"><table className="table-report"><thead><tr>{head.map((h, i) => <th key={i}>{h}</th>)}</tr></thead><tbody>{rows}</tbody></table></div></section> : null;
