import { useState } from 'react';
import { Combobox, ComboboxButton, ComboboxInput, ComboboxOption, ComboboxOptions, Listbox, ListboxButton, ListboxOption, ListboxOptions } from '@headlessui/react';
import { Icon } from './icon';

/** badge وsub اختياريين: علامة على الشمال، وسطر صغير تحت الاسم */
export type Opt = { id: string | number; name: string; sub?: string; badge?: string; ok?: boolean };
type P = { id: string; name: string; options: Opt[]; none?: string; value: string; invalid?: boolean };
const LIST = 'absolute inset-x-0 z-10 mt-2 max-h-60 overflow-y-auto rounded-2xl border bg-white p-2 shadow-lg focus:outline-none', ROW = 'group flex cursor-pointer items-center justify-between gap-3 rounded-xl px-4 py-2 text-sm data-focus:bg-primary data-focus:text-white data-selected:font-bold';
const Row = ({ o }: { o: Opt }) => <><span>{o.name}{o.sub && <span className="block text-xs text-slate-500 group-data-focus:text-white/85">{o.sub}</span>}</span>{o.badge && <span className={`tag shrink-0 ${o.ok ? 'ok' : ''}`}>{o.badge}</span>}</>;

/** قايمة اختيار لأي فورم. لو طويلة أو فيها تفاصيل بيبقى فيها بحث */
export function Select({ id, name, options, none, value, invalid }: P) {
  const all = none !== undefined ? [{ id: '', name: none }, ...options] : options, has = all.some((o) => String(o.id) === value), [v, setV] = useState(has ? value : String(all[0]?.id ?? '')), [q, setQ] = useState('');
  const label = (x: string) => all.find((o) => String(o.id) === x)?.name ?? '', s = q.trim().toLowerCase(), shown = s ? all.filter((o) => `${o.name} ${o.sub ?? ''}`.toLowerCase().includes(s)) : all, hidden = <input type="hidden" name={name} value={v} />;
  if (options.length <= 7 && !options.some((o) => o.badge)) return <Listbox value={v} onChange={setV}>{hidden}<div className="relative"><ListboxButton id={id} aria-invalid={invalid} className="field flex items-center justify-between gap-2 text-start"><span className="truncate">{label(v) || 'اختار'}</span><Icon name="down" cls="size-4 text-primary" /></ListboxButton><ListboxOptions className={LIST}>{all.map((o) => <ListboxOption key={o.id} value={String(o.id)} className={ROW}><Row o={o} /></ListboxOption>)}</ListboxOptions></div></Listbox>;
  return <Combobox value={v} onChange={(x) => setV(x ?? '')} onClose={() => setQ('')} immediate>{hidden}<div className="relative">
    <ComboboxInput id={id} aria-invalid={invalid} autoComplete="off" className="field pe-11" displayValue={label} onChange={(e) => setQ(e.target.value)} onFocus={(e) => e.target.select()} />
    <ComboboxButton className="absolute inset-y-0 end-0 px-5 text-primary" aria-label="افتح القايمة"><Icon name="down" cls="size-4" /></ComboboxButton>
    <ComboboxOptions className={LIST}>{shown.map((o) => <ComboboxOption key={o.id} value={String(o.id)} className={ROW}><Row o={o} /></ComboboxOption>)}{!shown.length && <p className="px-4 py-2 text-sm text-slate-500">مفيش حاجة بالاسم ده</p>}</ComboboxOptions></div></Combobox>;
}
