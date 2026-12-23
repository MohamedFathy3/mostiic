import { useEffect, useRef, useState } from 'react';
import type { Me } from '@mostiic/shared';
import { fileUrl, post, upload } from '../lib/api';
import { fullDay } from '../lib/format';
import { useDo, useGet } from '../lib/live';
import type { PortalJob } from '../lib/types';
import { Empty, Icon, Load, Upload, View } from '../ui/kit';
import { toast } from '../ui/toast';
import { useLogout } from '../ui/logout';

/** شاشة الورشة: زرار واحد واضح في كل خطوة */
export default function Portal({ me }: { me: Me }) {
  const q = useGet<PortalJob[]>(['portal'], '/portal/jobs'), out = useLogout();
  useEffect(() => { if (q.data && location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView(); }, [!!q.data]);
  return <main className="portal mx-auto grid max-w-[620px] gap-5 px-4 pt-4 pb-16"><header className="flex items-center justify-between text-white"><span className="logo" dir="ltr">MOSTIIC</span><span className="flex items-center gap-4 text-sm">{me.name}<button className="flex items-center gap-1.5 hover:underline" onClick={() => void out()}><Icon name="logout" />خروج</button></span></header>
    <Load q={q}>{(l) => l.length ? <>{[...l].sort((a, b) => RANK[a.status] - RANK[b.status]).map((j) => <JobCard key={j.id} j={j} />)}</> : <Empty text="مفيش شغل دلوقتي. لما يتبعتلك شغل هيظهر هنا." />}</Load></main>;
}
const RANK = { rework: 0, sent: 1, seen: 2, submitted: 3, approved: 4, delivered: 5 };
function JobCard({ j }: { j: PortalJob }) {
  const K = [['portal']], seen = useDo(() => post(`/portal/jobs/${j.id}/seen`), K, 'تمام، ابدأ الشغل'), send = useDo(() => post(`/portal/jobs/${j.id}/submit`), K, 'اتبعت. هنرد عليك'), work = j.status === 'seen' || j.status === 'rework', [fresh, setFresh] = useState(0), over = j.status === 'approved' || j.status === 'delivered';
  return <article className="card" id={`job-${j.id}`}><h2 className="text-2xl">{j.title}</h2>
    {j.status === 'rework' && <p className="say bad"><b>محتاج تعديل:</b> {j.reviewNote}</p>}{j.status === 'sent' && j.reviewNote && <p className="say bad">{j.reviewNote}</p>}{j.status === 'submitted' && <p className="say">الصور اتبعتت، ومستنيين نراجعها.</p>}{j.status === 'approved' && <p className="say ok">تمام، الشغل مطابق. ابعته.</p>}{j.status === 'delivered' && <p className="say ok">وصل. تسلم إيدك.</p>}
    {!over && <View id={j.designFile} mime={j.designMime} alt="التصميم" />}<dl className="grid grid-cols-[auto_1fr] gap-x-5 gap-y-1 text-lg [&_dd]:font-bold [&_dt]:text-slate-500">{j.dims && <><dt>المقاس</dt><dd>{j.dims}</dd></>}<dt>العدد</dt><dd>{j.qty}</dd>{!over && <><dt>التسليم</dt><dd>{fullDay(j.dueAt)}</dd></>}</dl>{j.notes && !over && <p style={{ fontSize: 18, whiteSpace: 'pre-wrap' }}>{j.notes}</p>}
    {j.photos.length > 0 && !over && <div className="thumbs">{j.photos.map((p) => <a key={p.id} href={fileUrl(p.id)} target="_blank" rel="noreferrer"><img src={fileUrl(p.id)} alt="صورة الشغل" loading="lazy" /></a>)}</div>}
    {j.status === 'sent' && <button className="btn btn-primary" disabled={seen.isPending} onClick={() => seen.mutate()}>استلمت</button>}
    {work && <><Upload to={{ entity: 'job', entityId: j.id, kind: 'photo' }} accept="image/*" camera label={fresh ? 'صوّر كمان صورة' : 'صوّر الشغل'} icon="camera" cls={fresh ? 'btn' : 'btn btn-primary'} onDone={() => setFresh((n) => n + 1)} /><Upload to={{ entity: 'job', entityId: j.id, kind: 'photo' }} accept="image/*" label="اختار من صورك" cls="btn-link" onDone={() => setFresh((n) => n + 1)} />{(fresh > 0 || (j.status === 'seen' && j.photos.length > 0)) && <button className="btn btn-primary" disabled={send.isPending} onClick={() => send.mutate(undefined, { onSuccess: () => setFresh(0) })}>خلصت، ابعت الصور</button>}</>}
    {j.messages.map((m) => <p key={m.id} className={m.mine ? 'mut' : 'say'}>{m.mine ? 'أنت: ' : 'MOSTIIC: '}{m.body}{m.fileId && <audio controls src={fileUrl(m.fileId)} style={{ width: '100%' }} />}</p>)}
    {!over && <Ask id={j.id} />}</article>;
}
function Ask({ id }: { id: number }) {
  const [o, setO] = useState(false), [rec, setRec] = useState(false), r = useRef<MediaRecorder | null>(null), say = useDo((v: { body?: string; fileId?: number }) => post(`/jobs/${id}/messages`, v), [['portal']], 'السؤال اتبعت');
  const voice = async () => {
    if (rec) { r.current?.stop(); return; }
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: true }), m = (r.current = new MediaRecorder(s)), parts: Blob[] = [];
      m.ondataavailable = (e) => parts.push(e.data);
      m.onstop = async () => { s.getTracks().forEach((t) => t.stop()); setRec(false); const mime = (m.mimeType || 'audio/webm').split(';')[0]!; try { say.mutate({ fileId: await upload(new File(parts, `سؤال.${mime.includes('mp4') ? 'm4a' : 'webm'}`, { type: mime }), { entity: 'job', entityId: id, kind: 'voice' }) }); } catch (e) { toast((e as Error).message, true); } };
      m.start(); setRec(true);
    } catch { toast('المتصفح مش سامح بالمايك. اكتب سؤالك بدل التسجيل', true); }
  };
  if (!o) return <button className="btn" onClick={() => setO(true)}>عندي سؤال</button>;
  return <div className="stack">{'mediaDevices' in navigator && <button className={`btn ${rec ? 'bad' : ''}`} onClick={() => void voice()}>{rec ? 'بيسجّل… دوس عشان تبعت' : 'سجّل صوتك'}</button>}<form className="stack" onSubmit={(e) => { e.preventDefault(); const f = e.currentTarget, body = String(new FormData(f).get('b')).trim(); if (body) say.mutate({ body }, { onSuccess: () => { f.reset(); setO(false); } }); }}><textarea className="field" name="b" aria-label="سؤالك" placeholder="أو اكتب سؤالك" /><button className="btn">ابعت السؤال</button></form></div>;
}
