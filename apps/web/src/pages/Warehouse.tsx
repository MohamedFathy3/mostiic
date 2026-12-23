import { useDeferredValue, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { SECTION, StockIn } from '@mostiic/shared';
import { fileUrl, post } from '../lib/api';
import { num } from '../lib/format';
import { useCan, useGet } from '../lib/live';
import type { EvRow, Stock } from '../lib/types';
import { DataTable, FormButton, Icon, Load, PageHead, SECTION_ICON, Search } from '../ui/kit';
import { stockFields } from './Event';

export default function Warehouse() {
  const [s, setS] = useState(''), [from, setF] = useState(''), [to, setT] = useState(''), q = useDeferredValue(s.trim()), can = useCan(), nav = useNavigate(), p = new URLSearchParams();
  if (q) p.set('q', q); if (from) { p.set('from', new Date(`${from}T00:00`).toISOString()); p.set('to', new Date(`${to >= from ? to : from}T23:59`).toISOString()); }
  const l = useGet<Stock[]>(['stock', 'list', p.toString()], `/stock?${p}`), a = useGet<EvRow[]>(['events', 0], '/events'), b = useGet<EvRow[]>(['events', 1], '/events?archived=1');
  return <div className="grid gap-6"><PageHead icon="stock" title="المخزن">{can('store') && <><Link className="btn" to="/scan"><Icon name="scan" />سكان</Link><Link className="btn" to="/stock/labels"><Icon name="qr" />ستيكرات QR</Link></>}{can('store') && <FormButton label="صنف جديد" icon="add" cls="btn btn-primary" fields={stockFields([...(a.data ?? []), ...(b.data ?? [])].map((e) => [e.id, e.title]))} schema={StockIn} submit="دخّله المخزن" onSend={(v) => post('/stock', v)} onDone={(r) => nav(`/stock/${r.id}`)} />}</PageHead>
    <div className="box bar flex flex-wrap items-center gap-3 p-4 text-sm"><Search value={s} onChange={setS} label="دوّر بالاسم أو السيريال" /><label className="flex items-center gap-2">متاح من<input type="date" value={from} onChange={(e) => setF(e.target.value)} /></label><label className="flex items-center gap-2">لـ<input type="date" value={to} min={from} onChange={(e) => setT(e.target.value)} /></label>{(s || from) && <button className="btn" onClick={() => { setS(''); setF(''); setT(''); }}>امسح الفلتر</button>}</div>
    <Load q={l}>{(x) => <DataTable rows={x} empty={q ? 'مفيش صنف بالاسم ده' : 'المخزن فاضي'} cols={[
      { head: 'الصنف', cell: (i) => <Link className="flex items-center gap-3 font-semibold no-underline hover:text-primary" to={`/stock/${i.id}`}>{i.photo ? <img className="size-11 rounded-lg object-cover" src={fileUrl(i.photo)} alt="" loading="lazy" /> : <span className="grid size-11 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary"><Icon name={SECTION_ICON[i.category]} /></span>}<span>{i.name}<br /><span className="mut text-xs">{SECTION[i.category]}{i.owner === 'client' && '، ملك عميل'}</span></span></Link> },
      { head: 'بتاع إيفنت', cell: (i) => i.origin }, { head: 'المكان', cell: (i) => i.location }, { head: 'الكل', num: true, cell: (i) => num(i.total) }, { head: 'جوه المخزن', num: true, cell: (i) => num(i.inside) }, { head: 'بره', num: true, cell: (i) => num(i.total - i.inside - i.broken) }, { head: 'صيانة', num: true, cell: (i) => num(i.broken) },
      { head: 'المتاح', cell: (i) => <span className={`tag ${i.free ? 'ok' : 'red'}`}>{i.free ? num(i.free) : 'مش متاح'}</span> }]} />}</Load></div>;
}
