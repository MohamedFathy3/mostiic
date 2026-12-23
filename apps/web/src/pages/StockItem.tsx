import { Link, useParams } from 'react-router-dom';
import { FixIn, MOVE_TYPE, SECTION, StockPatch } from '@mostiic/shared';
import { patch, post } from '../lib/api';
import { day, num, when } from '../lib/format';
import { useCan, useGet } from '../lib/live';
import type { StockFull } from '../lib/types';
import { Files, FormButton, Icon, Load, PageHead, SECTION_ICON, Stats, Tbl } from '../ui/kit';
import { stockFields } from './Event';

export default function StockItem() {
  const { id } = useParams(), q = useGet<StockFull>(['stock', 'item', +id!], `/stock/${id}`), can = useCan();
  return <Load q={q}>{(i) => <div className="stack" style={{ gap: 24 }}><PageHead icon={SECTION_ICON[i.category]} title={i.name} note={<>{SECTION[i.category]}{i.origin && <>، بتاع <Link className="link" to={`/events/${i.originEventId}`}>{i.origin}</Link></>}{i.location && `، ${i.location}`}{i.serial && `، ${i.serial}`}{i.owner === 'client' && '، ملك العميل'}</>}>{can('store') && <Link className="btn" to={`/s/${i.id}`}><Icon name="scan" />خروج ورجوع</Link>}{can('store') && <FormButton label="عدّل" fields={stockFields().filter((f) => f.name !== 'qty')} init={i} schema={StockPatch} submit="احفظ" onSend={(v) => patch(`/stock/${i.id}`, v)} />}</PageHead>
    <Stats items={[{ icon: 'stock', title: 'الكل', value: num(i.total), main: true }, { icon: 'check', title: 'جوه المخزن', value: num(i.inside) }, { icon: 'delivery', title: 'بره في إيفنتات', value: num(i.total - i.inside - i.broken) }, { icon: 'repair', title: 'في الصيانة', value: num(i.broken), bad: i.broken > 0 }]} />
    {i.broken > 0 && can('store') && <div className="row"><FormButton label="اتصلح" fields={[{ name: 'qty', label: 'العدد', type: 'number' }, { name: 'note', label: 'ملاحظة' }]} init={{ qty: i.broken }} schema={FixIn} submit="رجّعه للمتاح" onSend={(v) => post(`/stock/${i.id}/repair`, v)} /><FormButton label="كهّن" cls="btn btn-danger" fields={[{ name: 'qty', label: 'العدد', type: 'number' }, { name: 'note', label: 'السبب' }]} init={{ qty: i.broken }} schema={FixIn} submit="شيله من المخزن" onSend={(v) => post(`/stock/${i.id}/scrap`, v)} /></div>}
    <Tbl title="الحجوزات" head={['الإيفنت', 'محجوز', 'خرج', 'رجع', 'لسه بره', 'الفترة']} rows={i.reservations.map((r) => <tr key={r.id}><td><Link className="link" to={`/events/${r.eventId}/stock`}>{r.event}</Link></td><td className="num">{num(r.qty)}</td><td className="num">{num(r.out)}</td><td className="num">{num(r.back)}</td><td className={`num ${r.left && new Date(r.toAt) < new Date() ? 'red' : ''}`}>{num(r.left)}</td><td>{day(r.fromAt)} لـ {day(r.toAt)}</td></tr>)} />
    <Tbl title="تاريخ الحركة" head={['الحركة', 'العدد', 'الإيفنت', 'المستلم', 'سجّلها', 'إمتى', 'ملاحظة']} rows={i.movements.map((m) => <tr key={m.id}><td><span className={`tag ${m.type === 'loss' || m.type === 'scrap' ? 'red' : m.type === 'out' ? 'blue' : 'ok'}`}>{MOVE_TYPE[m.type]}</span></td><td className="num">{num(m.qty)}{m.damaged > 0 && ` (تالف ${m.damaged})`}</td><td>{m.event}</td><td>{m.recipient}</td><td>{m.user}</td><td>{when(m.createdAt)}</td><td>{m.note}</td></tr>)} />
    <section className="stack"><h2>الصور</h2><Files entity="stock" id={i.id} kind="photo" label="ارفع صورة" /></section></div>}</Load>;
}
