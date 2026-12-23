import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { PR_STATUS, SECTION, TASK_STATUS, TaskIn, TaskPatch, TaskStatusIn } from '@mostiic/shared';
import { del, patch, post } from '../lib/api';
import { ago, isLate, when } from '../lib/format';
import { useCan, useDo, useGet, useMe } from '../lib/live';
import type { Task, User } from '../lib/types';
import { Files, Form, FormButton, Icon, Modal, SECTION_ICON, Sure, type Field } from './kit';
import type { Opt } from './select';
import { toast } from './toast';

/** المهام اللي ينفع تتربط بيها: من نفس الإيفنت، ومن غير المهام اللي مستنية المهمة دي أصلًا */
const linkable = (l: Task[]): Opt[] => [...l].sort((a, b) => +(a.status === 'done') - +(b.status === 'done')).map((t) => ({ id: t.id, name: t.title, sub: `${SECTION[t.section]}، ${t.assignee ?? 'من غير مسؤول'}`, badge: TASK_STATUS[t.status], ok: t.status === 'done' }));
const others = (all: Task[], id: number) => { const bad = new Set([id]); for (let n = -1; n !== bad.size;) { n = bad.size; for (const x of all) if (x.dependsOnId && bad.has(x.dependsOnId)) bad.add(x.id); } return all.filter((x) => !bad.has(x.id)); };
type Buy = { id: number; title: string; status: string; eventId: number | null; event: string | null };
/** طلبات الشراء اللي ينفع المهمة تستناها: بتاعة نفس الإيفنت أو العامة، ومش مرفوضة */
const useBuys = (eventId: number): Opt[] => (useGet<Buy[]>(['purchases', 'list'], '/purchases').data ?? []).filter((b) => b.status !== 'rejected' && (!b.eventId || b.eventId === eventId)).map((b) => ({ id: b.id, name: b.title, sub: b.event ?? 'مش لإيفنت معين', badge: PR_STATUS[b.status as keyof typeof PR_STATUS], ok: b.status === 'done' }));
const taskFields = (users: User[], others: Task[], boss: boolean, buys: Opt[]): Field[] => [
  { name: 'title', label: 'المهمة' }, { name: 'section', label: 'القسم', type: 'select', options: SECTION, half: true }, { name: 'assigneeId', label: 'المسؤول', type: 'select', none: 'لسه محدش', options: users.filter((u) => u.active && u.role !== 'workshop').map((u) => [u.id, u.name]), half: true },
  { name: 'dueAt', label: 'الميعاد', type: 'datetime', half: true }, { name: 'dependsOnId', label: 'مرتبطة بمهمة', type: 'select', none: 'مش مرتبطة، مفتوحة على طول', options: linkable(others), hint: 'هتفضل مقفولة لحد ما المهمة اللي تختارها تخلص، وبعدها تتفتح لوحدها' }, { name: 'requestId', label: 'مستنية شراء', type: 'select', none: 'مش مستنية حاجة تتشرى', options: buys, hint: 'هتفضل مقفولة لحد ما المشتريات توصل، وصاحبها يوصله إيميل' }, { name: 'notes', label: 'ملاحظات', type: 'area' },
  ...(boss ? [{ name: 'needsPhoto', label: 'لازم صورة قبل Done', type: 'check' }, { name: 'needsReview', label: 'محتاجة موافقة الإدارة أو مدير الفعالية قبل ما تتقفل', type: 'check' }] as Field[] : []),
];
export function AddTask({ eventId, tasks }: { eventId: number; tasks: Task[] }) { const u = useGet<User[]>(['users'], '/users'), can = useCan(), buys = useBuys(eventId); return <FormButton label="مهمة جديدة" icon="add" cls="btn btn-primary" fields={taskFields(u.data ?? [], tasks, can('manage'), buys)} schema={TaskIn} submit="ضيف المهمة" onSend={(v) => post(`/events/${eventId}/tasks`, v)} />; }

/** صاحب المهمة بيقفلها، والموافقة للإدارة ومدير الفعالية بتاع الإيفنت بس */
function useRights(t: Task) {
  const me = useMe().data, mine = !!me && t.assigneeId === me.id, boss = !!me && (me.role === 'admin' || (t.managerId != null && t.managerId === me.id));
  return { mine, boss, move: mine || boss, finish: t.status === 'review' ? boss : mine || (boss && !t.assigneeId) };
}
/** التغيير بيبان على الشاشة فورًا، ولو السيرفر رفض بيرجع زي ما كان */
function useStatus() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { t: Task; status: Task['status']; note?: string }) => post<{ status: Task['status'] }>(`/tasks/${v.t.id}/status`, { status: v.status, note: v.note }),
    onMutate: async ({ t, status }) => { const keys = [['ev', t.eventId, 'tasks'], ['mine', 'tasks']]; await Promise.all(keys.map((k) => qc.cancelQueries({ queryKey: k }))); const old = keys.map((k) => [k, qc.getQueryData<Task[]>(k)] as const); for (const [k, d] of old) if (d) qc.setQueryData(k, d.map((x) => (x.id === t.id ? { ...x, status, problem: null } : x))); return old; },
    onError: (e, _v, old) => { old?.forEach(([k, d]) => qc.setQueryData(k, d)); toast(e.message, true); },
    onSuccess: (r, { t }) => {
      if (r.status === 'review') return toast('اتبعتت للإدارة أو مدير الفعالية يوافقوا');
      const next = r.status === 'done' ? (qc.getQueryData<Task[]>(['ev', t.eventId, 'tasks']) ?? []).filter((x) => x.dependsOnId === t.id && x.status !== 'done').map((x) => x.title) : [];
      if (next.length) toast(`اتفتحت: ${next.join('، ')}`);
    },
    onSettled: (_r, _e, { t }) => { void qc.invalidateQueries({ queryKey: ['ev', t.eventId] }); void qc.invalidateQueries({ queryKey: ['mine'] }); },
  });
}
export function TaskRow({ t, all, showEvent }: { t: Task; all: Task[]; showEvent?: boolean }) {
  const [open, setOpen] = useState(false), st = useStatus(), r = useRights(t), done = t.status === 'done', late = !done && isLate(t.dueAt), wait = t.status === 'review' && !r.boss;
  return <li className={`item ${done ? 'done' : late ? 'late' : ''}`}>
    <button type="button" onClick={() => setOpen(true)}><h3 className="flex items-center gap-2"><Icon name={SECTION_ICON[t.section]} cls="size-4.5 text-primary" />{t.title}</h3><div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm" >
      <span className={`tag ${done ? 'ok' : t.status === 'blocked' ? 'red' : t.status === 'todo' ? '' : 'blue'}`}>{TASK_STATUS[t.status]}</span>{showEvent && <span>{t.event}</span>}<span className="mut">{t.assignee ?? 'من غير مسؤول'}</span><span className={late ? 'red' : 'mut'}>{late ? 'متأخرة من ' : ''}{when(t.dueAt)}</span>{t.openedBy && !done && <span className="tag ok">اتفتحت، "{t.openedBy}" خلصت</span>}{t.problem && <span className="red">{t.problem}</span>}{t.files > 0 && <span className="mut">{t.files} ملف</span>}{t.comments > 0 && <span className="mut">{t.comments} تعليق</span>}</div></button>
    {(t.waitsFor || t.waitsBuy) && !done ? <span className="tag inline-flex items-center gap-1.5 px-3 py-1.5"><Icon name="lock" cls="size-4" />مقفولة</span> : wait ? <span className="tag blue inline-flex items-center gap-1.5 px-3 py-1.5"><Icon name="clock" cls="size-4" />مستنية موافقة المدير</span> : !done && r.finish && <button className="btn btn-primary" disabled={st.isPending} onClick={() => st.mutate({ t, status: 'done' })}>{t.status === 'review' ? 'اعتمد' : 'Done'}</button>}
    {t.waitsFor && !done && <Lock t={t} all={all} />}{t.waitsBuy && !done && <BuyLock t={t} />}
    {open && <TaskModal t={t} all={all} st={st} onClose={() => setOpen(false)} />}
  </li>;
}
/** ليه المهمة مقفولة، ومين المطلوب منه يخلّص، وزرار يفتحها */
function BuyLock({ t }: { t: Task }) {
  return <div className="col-span-full flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl bg-amber-50 px-4 py-2 text-sm text-amber-900 ring-1 ring-amber-100"><Icon name="buy" cls="size-4.5" /><span>هتتفتح لوحدها لما الشراء <Link className="link font-bold" to={`/purchases/${t.requestId}`}>{t.waitsBuy!.title}</Link> يوصل. دلوقتي: {PR_STATUS[t.waitsBuy!.status as keyof typeof PR_STATUS]}</span></div>;
}
function Lock({ t, all }: { t: Task; all: Task[] }) {
  const can = useCan(), [see, setSee] = useState(false), st = useStatus(), dep = all.find((x) => x.id === t.dependsOnId), free = useDo(() => patch(`/tasks/${t.id}`, { dependsOnId: null }), [['ev', t.eventId], ['mine']], 'اتفتحت');
  return <div className="col-span-full flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl bg-slate-100 px-4 py-2 text-sm"><Icon name="link" cls="size-4.5 text-primary" /><span>هتتفتح لوحدها لما {dep ? <button type="button" className="link font-bold" onClick={() => setSee(true)}>{t.waitsFor}</button> : <b>{t.waitsFor}</b>} تخلص. المطلوب من: {t.waitsWho ?? 'محدش متحدد'}</span>{can('manage') && <Sure cls="btn-link" label="فُك الربط وافتحها" onYes={() => free.mutate()} />}{see && dep && <TaskModal t={dep} all={all} st={st} onClose={() => setSee(false)} />}</div>;
}
function TaskModal({ t, all, st, onClose }: { t: Task; all: Task[]; st: ReturnType<typeof useStatus>; onClose: () => void }) {
  const r = useRights(t), can = useCan(), [edit, setEdit] = useState(false), users = useGet<User[]>(['users'], '/users'), buys = useBuys(t.eventId), cs = useGet<{ id: number; body: string; at: string; user: string }[]>(['ev', t.eventId, 'comments', t.id], `/tasks/${t.id}/comments`);
  const say = useDo((body: string) => post(`/tasks/${t.id}/comments`, { body }), [['ev', t.eventId]]), rm = useDo(() => del(`/tasks/${t.id}`), [['ev', t.eventId], ['mine']], 'اتمسحت');
  if (edit) return <Modal title="عدّل المهمة" onClose={() => setEdit(false)}><Form fields={taskFields(users.data ?? [], others(all, t.id), can('manage'), buys)} schema={TaskPatch} init={t} submit="احفظ" onSend={(v) => patch(`/tasks/${t.id}`, v)} onDone={() => setEdit(false)} /></Modal>;
  return <Modal title={t.title} onClose={onClose}>
    <p className="mut">{SECTION[t.section]}، {t.assignee ?? 'من غير مسؤول'}، {when(t.dueAt)}</p>{t.waitsBuy && <p className="flex items-center gap-2"><Icon name="buy" cls="size-4.5 text-primary" />مقفولة لحد ما الشراء "{t.waitsBuy.title}" يوصل.</p>}{t.waitsFor && <p className="flex items-center gap-2"><Icon name="lock" cls="size-4.5 text-primary" />مقفولة لحد ما "{t.waitsFor}" تخلص.</p>}{t.problem && <p className="red">المشكلة: {t.problem}</p>}{t.notes && <p style={{ whiteSpace: 'pre-wrap' }}>{t.notes}</p>}
    <div className="row">{r.move && t.status !== 'doing' && !t.waitsFor && !t.waitsBuy && (t.status !== 'review' || r.boss || r.mine) && (t.status !== 'done' || r.boss || r.mine) && <button className="btn" onClick={() => st.mutate({ t, status: 'doing' })}>{t.status === 'done' ? 'افتحها تاني' : t.status === 'review' ? 'رجّعها للشغل' : 'بدأت فيها'}</button>}{r.move && t.status !== 'done' && t.status !== 'blocked' && t.status !== 'review' && <FormButton label="عندي مشكلة" icon="danger" cls="btn btn-danger" fields={[{ name: 'note', label: 'إيه المشكلة؟', type: 'area' }]} fixed={{ status: 'blocked' }} schema={TaskStatusIn} submit="بلّغ المدير" onSend={(v) => post(`/tasks/${t.id}/status`, v)} />}<button className="btn" onClick={() => setEdit(true)}>عدّل</button>{can('manage') && <Sure label="امسح" onYes={() => rm.mutate(undefined, { onSuccess: onClose })} />}</div>
    <h2>الصور والملفات</h2>{t.needsPhoto && <p className="mut">المهمة دي لازم ليها صورة.</p>}<Files entity="task" id={t.id} kind={t.section === 'media' ? 'media' : 'photo'} label="ارفع صور أو ملفات" />
    <h2>التعليقات</h2><ul className="stack">{cs.data?.map((c) => <li key={c.id}><b>{c.user}</b> <span className="mut small">{ago(c.at)}</span><br />{c.body}</li>)}</ul>
    <form className="flex gap-3" onSubmit={(e) => { e.preventDefault(); const f = e.currentTarget, b = String(new FormData(f).get('body')).trim(); if (b) say.mutate(b, { onSuccess: () => f.reset() }); }}><input name="body" aria-label="تعليق" placeholder="اكتب تعليق" className="field flex-1" /><button className="btn">ابعت</button></form>
  </Modal>;
}
