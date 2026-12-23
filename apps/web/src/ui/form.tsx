import { useState, type FormEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ZodType } from 'zod';
import { ApiError } from '../lib/api';
import { Icon, type IconName } from './icon';
import { Modal } from './modal';
import { Select, type Opt } from './select';
import { toast } from './toast';

export type Field = { name: string; label: string; type?: 'text' | 'area' | 'number' | 'date' | 'datetime' | 'select' | 'check' | 'password'; options?: Record<string, string> | (string | number)[][] | Opt[]; none?: string; half?: boolean; hint?: string };
const local = (v: unknown, date: boolean) => { if (!v) return ''; const d = new Date(v as string); return new Date(+d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, date ? 10 : 16); };

/** فورم واحدة لكل السيستم: نفس قواعد Zod بتاعة السيرفر بتتطبق هنا قبل الإرسال */
export function Form({ fields, schema, init = {}, fixed = {}, submit, onSend, onDone }: { fields: Field[]; schema: ZodType; init?: object; fixed?: object; submit: string; onSend: (v: any) => Promise<unknown>; onDone?: (r: any) => void }) {
  const src = init as Record<string, unknown>, [err, setErr] = useState<Record<string, string>>({}), qc = useQueryClient();
  const m = useMutation({ mutationFn: onSend, onSuccess: (r) => { void qc.invalidateQueries(); toast('اتحفظ'); onDone?.(r); }, onError: (e) => { setErr(e instanceof ApiError ? { ...e.fields, _: Object.keys(e.fields).length ? '' : e.message } : { _: 'حصلت مشكلة' }); } });
  const go = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault(); const d = new FormData(e.currentTarget), v: Record<string, unknown> = { ...fixed };
    for (const f of fields) { const x = d.get(f.name); v[f.name] = f.type === 'check' ? x === 'on' : (f.type === 'date' || f.type === 'datetime') && x ? new Date(f.type === 'date' ? `${x}T12:00` : String(x)).toISOString() : f.type === 'number' && x === '' ? undefined : x; }
    const p = schema.safeParse(v);
    if (!p.success) { setErr(Object.fromEntries(p.error.issues.map((i) => [i.path.join('.'), /^(Invalid|Too)/.test(i.message) ? 'الخانة دي ناقصة أو مش مظبوطة' : i.message]))); return; }
    setErr({}); m.mutate(v);
  };
  const extra = Object.entries(err).filter(([k, v]) => v && !fields.some((f) => f.name === k)).map(([, v]) => v);
  return <form className="grid grid-cols-1 gap-4 sm:grid-cols-2" onSubmit={go} noValidate onChange={(e) => { const n = (e.target as unknown as HTMLInputElement).name; if (err[n]) setErr({ ...err, [n]: '' }); }}>
    {fields.map((f, i) => {
      const id = `f-${f.name}`, v = src[f.name], bad = !!err[f.name], p = { id, name: f.name, className: 'field', 'aria-invalid': bad, 'aria-describedby': bad ? id + '-e' : undefined, autoFocus: i === 0 };
      const opts: Opt[] = (Array.isArray(f.options) ? f.options : Object.entries(f.options ?? {})).map((o) => (Array.isArray(o) ? { id: o[0]!, name: String(o[1]) } : o));
      if (f.type === 'check') return <label key={f.name} className="flex min-h-9 cursor-pointer items-center gap-3 text-sm sm:col-span-2"><input type="checkbox" className="switch" id={id} name={f.name} defaultChecked={!!v} />{f.label}</label>;
      return <div key={f.name} className={f.half ? '' : 'sm:col-span-2'}><label htmlFor={id} className="mb-1.5 block px-1 text-sm text-slate-600">{f.label}</label>
        {f.type === 'area' ? <textarea {...p} defaultValue={(v as string) ?? ''} />
          : f.type === 'select' ? <Select id={id} name={f.name} options={opts} none={f.none} value={String(v ?? '')} invalid={bad} />
          : <input {...p} type={f.type === 'datetime' ? 'datetime-local' : f.type ?? 'text'} step={f.type === 'number' ? 'any' : undefined} min={f.type === 'number' ? 0 : undefined} inputMode={f.type === 'number' ? 'decimal' : undefined} autoComplete={f.type === 'password' ? 'new-password' : 'off'} defaultValue={f.type === 'date' || f.type === 'datetime' ? local(v, f.type === 'date') : (v as string) ?? ''} />}
        {f.hint && <p className="mt-1 px-1 text-xs text-slate-500">{f.hint}</p>}{bad && <p className="err mt-1 px-1 text-sm text-danger" id={id + '-e'}>{err[f.name]}</p>}</div>;
    })}
    {extra.map((x) => <p key={x} className="err text-sm text-danger sm:col-span-2" role="alert">{x}</p>)}
    <footer className="mt-1 flex justify-end gap-3 border-t border-slate-100 pt-4 sm:col-span-2"><button type="button" className="btn" onClick={(e) => e.currentTarget.closest('dialog')?.close()}>إلغاء</button><button className="btn btn-primary" disabled={m.isPending}>{m.isPending ? 'بيتحفظ…' : submit}</button></footer>
  </form>;
}
/** زرار بيفتح فورم في نافذة */
export function FormButton({ label, title, icon, cls = 'btn', ...f }: { label: string; title?: string; icon?: IconName; cls?: string } & Parameters<typeof Form>[0]) {
  const [open, set] = useState(false);
  return <><button type="button" className={cls} onClick={() => set(true)}>{icon && <Icon name={icon} />}{label}</button>{open && <Modal title={title ?? label} onClose={() => set(false)}><Form {...f} onDone={(r) => { set(false); f.onDone?.(r); }} /></Modal>}</>;
}
