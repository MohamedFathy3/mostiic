import { useState } from 'react';
import { PARTY_TYPE, PartyIn, RatingIn } from '@mostiic/shared';
import { patch, post } from '../lib/api';
import { useCan, useGet } from '../lib/live';
import type { EvRow, Party } from '../lib/types';
import { DataTable, FormButton, Load, PageHead, type Field } from '../ui/kit';

const F: Field[] = [{ name: 'name', label: 'الاسم' }, { name: 'type', label: 'النوع', type: 'select', options: PARTY_TYPE, half: true }, { name: 'specialty', label: 'التخصص', half: true }, { name: 'phone', label: 'التليفون', half: true }, { name: 'email', label: 'الإيميل', half: true, hint: 'الشغل الجديد بيتبعت عليه' }, { name: 'notes', label: 'ملاحظات', type: 'area' }], S = { 5: '5 ممتاز', 4: '4', 3: '3', 2: '2', 1: '1 وحش' };
export default function Parties() {
  const q = useGet<Party[]>(['parties'], '/parties'), ev = useGet<EvRow[]>(['events', 0], '/events'), can = useCan(), [t, setT] = useState('');
  return <div className="grid gap-6"><PageHead icon="parties" title="الورش والموردين">{can('manage') && <FormButton label="ضيف ورشة أو مورد" icon="add" cls="btn btn-primary" fields={F} schema={PartyIn} submit="ضيف" onSend={(v) => post('/parties', v)} />}</PageHead>
    <Load q={q}>{(ps) => <DataTable rows={ps.filter((p) => !t || p.type === t)} find="دوّر بالاسم أو التخصص أو التليفون" search={(p) => `${p.name} ${p.specialty ?? ''} ${p.phone ?? ''}`} empty="لسه مفيش حد هنا"
      tools={<div className="bar"><select aria-label="النوع" value={t} onChange={(e) => setT(e.target.value)}><option value="">الكل</option><option value="workshop">ورش</option><option value="supplier">موردين</option></select></div>}
      cols={[{ head: 'الاسم', cell: (p) => <span className="font-semibold">{p.name} <span className={`tag ${p.type === 'workshop' ? 'blue' : ''}`}>{PARTY_TYPE[p.type]}</span></span> }, { head: 'التخصص', cell: (p) => p.specialty }, { head: 'التليفون', cell: (p) => p.phone && <a className="link" href={`tel:${p.phone}`} dir="ltr">{p.phone}</a> },
        { head: 'الإيميل', cell: (p) => p.email ? <span dir="ltr">{p.email}</span> : p.type === 'workshop' ? <span className="tag red">من غير إيميل، مش هيوصلها إشعار</span> : null }, { head: 'التقييم', cell: (p) => p.rated ? `مواعيد ${p.punctuality}، جودة ${p.quality} من 5` : <span className="mut">لسه</span> },
        ...(can('manage') ? [{ head: '', cell: (p: Party) => <div className="flex gap-2"><FormButton label="عدّل" fields={F} init={p} schema={PartyIn.partial()} submit="احفظ" onSend={(v) => patch(`/parties/${p.id}`, v)} /><FormButton label="قيّم" title={`تقييم ${p.name}`} fields={[{ name: 'eventId', label: 'في أنهي إيفنت', type: 'select', options: (ev.data ?? []).map((e) => [e.id, e.title]) }, { name: 'punctuality', label: 'الالتزام بالميعاد', type: 'select', options: S, half: true }, { name: 'quality', label: 'الجودة', type: 'select', options: S, half: true }, { name: 'note', label: 'ملاحظة' }]} init={{ punctuality: 5, quality: 5 }} schema={RatingIn} submit="سجّل التقييم" onSend={(v) => post(`/parties/${p.id}/ratings`, v)} /></div> }] : [])]} />}</Load></div>;
}
