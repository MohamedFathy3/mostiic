import { useParams } from 'react-router-dom';
import { EXPENSE_CAT, FILE_KIND, JOB_STATUS, SECTION, STAGE, SUPPLY_STATUS, TASK_STATUS, VERSION_STATUS } from '@mostiic/shared';
import { fileUrl } from '../lib/api';
import { day, egp, fullDay, num, time, when } from '../lib/format';
import { useCan, useGet } from '../lib/live';
import type { Design, EvFull, EvMoney, EvStock, FileRow, Job, Supply, Task } from '../lib/types';
import { Load, Tbl } from '../ui/kit';

/** ملف الإيفنت كامل: يتطبع أو يتحفظ PDF من المتصفح. جزء الفلوس بيظهر للإدارة والمحاسب بس */
export default function Report() {
  const { id } = useParams(), n = +id!, can = useCan(), g = <T,>(k: string, ok = true) => useGet<T>(['ev', n, k === 'finance' ? 'money' : k], `/events/${id}/${k}`, ok);
  const e = useGet<EvFull>(['ev', n], `/events/${id}`), ts = g<Task[]>('tasks'), ds = g<Design[]>('designs'), js = g<Job[]>('jobs'), ss = g<Supply[]>('supplies'), st = g<EvStock[]>('stock'), fs = g<FileRow[]>('files'), m = g<EvMoney>('finance', can('money')), s = m.data?.summary, ready = [ts, ds, js, ss, st, fs].every((q) => q.data) && (!can('money') || !!m.data);
  return <div className="report"><div><Load q={e}>{(v) => <><div className="noprint"><button className="btn btn-primary" disabled={!ready} onClick={() => window.print()}>{ready ? 'اطبع أو احفظ PDF' : 'بيجهّز…'}</button></div>
    <header><h1>{v.title}</h1><p>{v.clientName}، {fullDay(v.startsAt)}، {v.venue}</p><p className="mut">المرحلة: {STAGE[v.stage]}. اتطبع {when(new Date().toISOString())}</p></header>
    <Tbl title="جدول اليوم" head={['الساعة', 'البند']} rows={v.timeline.map((x) => <tr key={x.id}><td className="num">{time(x.at)}</td><td>{x.title}</td></tr>)} />
    {!!ds.data?.length && <section className="stack"><h2>التصميمات</h2><div className="pair">{ds.data.map((d) => { const x = d.versions[0]; return <figure key={d.id} style={{ margin: 0 }}>{x?.mime.startsWith('image/') && <img src={fileUrl(x.fileId)} alt={d.title} />}<figcaption>{d.title}{x && `، نسخة ${x.no}، ${VERSION_STATUS[x.status]}`}{x?.decidedAt && ` (${x.clientName}، ${day(x.decidedAt)})`}</figcaption></figure>; })}</div></section>}
    <Tbl title="شغل الورش" head={['الشغلانة', 'الورشة', 'المقاسات', 'العدد', 'الحالة', ...(can('money') ? ['السعر'] : [])]} rows={(js.data ?? []).map((j) => <tr key={j.id}><td>{j.title}</td><td>{j.party}</td><td>{j.dims}</td><td>{num(j.qty)}</td><td>{JOB_STATUS[j.status]}</td>{j.price !== undefined && <td className="num">{egp(j.price)}</td>}</tr>)} />
    <Tbl title="الموردين" head={['المطلوب', 'المورد', 'الحالة', ...(can('money') ? ['السعر'] : [])]} rows={(ss.data ?? []).map((x) => <tr key={x.id}><td>{x.title}</td><td>{x.party}</td><td>{SUPPLY_STATUS[x.status]}</td>{x.price !== undefined && <td className="num">{egp(x.price)}</td>}</tr>)} />
    <Tbl title="من المخزن" head={['الصنف', 'محجوز', 'خرج', 'رجع', 'فقد', 'لسه بره']} rows={(st.data ?? []).map((x) => <tr key={x.id}><td>{x.name}</td><td>{x.qty}</td><td>{x.out}</td><td>{x.back}</td><td>{x.lost}</td><td>{x.left}</td></tr>)} />
    <Tbl title="المهام" head={['المهمة', 'القسم', 'المسؤول', 'الميعاد', 'الحالة']} rows={(ts.data ?? []).map((t) => <tr key={t.id}><td>{t.title}</td><td>{SECTION[t.section]}</td><td>{t.assignee}</td><td>{when(t.dueAt)}</td><td>{TASK_STATUS[t.status]}</td></tr>)} />
    {s && <><Tbl title="الحساب" head={['البند', 'المبلغ']} rows={([['الاتفاق', s.contract], ['طلبات زيادة', s.extras], ['ورش', s.jobs], ['موردين', s.supplies], ['مصاريف', s.expenses], ['المكسب', s.profit], ['العميل دفع', s.received], ['باقي على العميل', s.clientLeft], ['اتدفع للورش والموردين', s.paidOut], ['باقي ليهم', s.partiesLeft]] as const).map(([k, x]) => <tr key={k}><td>{k}</td><td className="num">{egp(x)}</td></tr>)} /><Tbl title="المصاريف" head={['البند', 'النوع', 'المبلغ', 'التاريخ']} rows={m.data!.expenses.map((x) => <tr key={x.id}><td>{x.title}</td><td>{EXPENSE_CAT[x.category as 'food']}</td><td className="num">{egp(x.amount)}</td><td>{day(x.spentAt)}</td></tr>)} /></>}
    <Tbl title="الورق والملفات" head={['الملف', 'النوع', 'رفعه', 'التاريخ']} rows={(fs.data ?? []).filter((f) => f.kind !== 'voice').map((f) => <tr key={f.id}><td><a href={fileUrl(f.id)}>{f.name}</a></td><td>{FILE_KIND[f.kind]}</td><td>{f.user}</td><td>{day(f.createdAt)}</td></tr>)} /></>}</Load></div></div>;
}
