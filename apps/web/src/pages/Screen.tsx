import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { SECTION } from '@mostiic/shared';
import { ago, fullDay, isLate, time, when } from '../lib/format';
import { useGet } from '../lib/live';
import type { Board } from '../lib/types';
import { Load, Prog } from '../ui/kit';

const left = (d: string) => { const m = Math.floor((+new Date(d) - Date.now()) / 6e4); return m <= 0 ? null : m >= 1440 ? `${Math.floor(m / 1440)} يوم و${Math.floor((m % 1440) / 60)} ساعة` : `${Math.floor(m / 60)} ساعة و${m % 60} دقيقة`; };
/** الشاشة العامة: للعرض بس، بتتحدث لوحدها، ومفيهاش أي فلوس */
export default function Screen() {
  const { id } = useParams(), q = useGet<Board>(['ev', +id!, 'board'], `/events/${id}/board`), [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 20_000); return () => clearInterval(t); }, []);
  return <Load q={q}>{(b) => {
    const t = b.sections.reduce((a, s) => a + s.total, 0) + b.jobs.total + b.supplies.total, d = b.sections.reduce((a, s) => a + s.done, 0) + b.jobs.done + b.supplies.done, late = b.sections.reduce((a, s) => a + s.late, 0), l = left(b.startsAt), ended = isLate(b.endsAt), next = b.timeline.find((x) => !isLate(x.at));
    const bars = [...b.sections.map((s) => ({ k: s.section as string, n: SECTION[s.section], ...s })), ...(b.jobs.total ? [{ k: 'j', n: 'شغل الورش', late: 0, ...b.jobs }] : []), ...(b.supplies.total ? [{ k: 's', n: 'الموردين', late: 0, ...b.supplies }] : [])];
    return <main className="screen"><header className="row between"><div><h1>{b.title}</h1><p className="text-white/85">{fullDay(b.startsAt)}{b.venue && `، ${b.venue}`}</p></div><p style={{ fontSize: '1.5em' }}>{l ? <>فاضل <b>{l}</b></> : ended ? 'الإيفنت خلص' : 'الإيفنت شغال'}</p></header>
      <section className="panel grid items-center gap-[2vw_4vw] md:grid-cols-[auto_minmax(0,1fr)]"><div><div className="pct">{t ? Math.round((d / t) * 100) : 0}%</div><p>تم {d} من {t} {late > 0 && <span className="tag red" style={{ fontSize: '1em' }}>{late} متأخر</span>}</p></div><div className="secs grid gap-[.55em]">{bars.map((s) => <div key={s.k}><span>{s.n}</span><Prog n={s.done} of={s.total} /><span className="num">تم {s.done} / لسه {s.total - s.done}</span></div>)}</div></section>
      <div className="panel grid gap-[2vw] md:grid-cols-3"><section><h2>المطلوب دلوقتي</h2><ul>{b.open.slice(0, 8).map((x) => <li key={x.id} className={x.status === 'blocked' || isLate(x.dueAt) ? 'late' : ''}><b>{x.title}</b><br /><span className="mut">{x.assignee ?? 'من غير مسؤول'}، {x.problem ? `مشكلة: ${x.problem}` : `${isLate(x.dueAt) ? 'متأخرة من ' : ''}${when(x.dueAt)}`}</span></li>)}{!b.open.length && <li>كله تم</li>}</ul></section>
        <section><h2>جدول اليوم</h2><ul>{b.timeline.map((x) => <li key={x.id} className={isLate(x.at) ? 'past' : x === next ? 'next' : ''}><b className="num">{time(x.at)}</b> {x.title}</li>)}</ul></section>
        <section><h2>آخر الحركة</h2><ul>{b.activity.map((a) => <li key={a.id}>{a.text}<br /><span className="mut">{a.user}، {ago(a.at)}</span></li>)}</ul></section></div></main>;
  }}</Load>;
}
