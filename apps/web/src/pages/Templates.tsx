import { useState } from 'react';
import { SECTION, TemplateIn } from '@mostiic/shared';
import { del, patch } from '../lib/api';
import { egp, num } from '../lib/format';
import { useCan, useDo, useGet } from '../lib/live';
import { Empty, FormButton, Icon, Load, Modal, PageHead, SECTION_ICON, Sure } from '../ui/kit';

export type Tpl = { id: number; name: string; description: string | null; used: number; tasks: number; timeline: number; items: number; stock: number; createdAt: string };
type Full = { id: number; name: string; description: string | null; data: { tasks: { key: string; title: string; section: keyof typeof SECTION; at: number | null; dep?: string | null; needsPhoto?: boolean; needsReview?: boolean }[]; timeline: { at: number; title: string }[]; items: { title: string; details?: string | null; qty: number; unitPrice: number; optional?: boolean }[]; stock: { itemId: number; name: string; qty: number }[] } };

/** «قبل الإيفنت بـ 3 أيام» بدل أرقام بالدقايق */
export const rel = (m: number | null) => {
  if (m === null) return 'من غير ميعاد';
  if (m === 0) return 'أول الإيفنت';
  const a = Math.abs(m), s = m < 0 ? 'قبل' : 'بعد', d = Math.round(a / 1440), h = Math.round(a / 60);
  return a >= 1440 ? `${s} بـ ${d} ${d === 1 ? 'يوم' : d === 2 ? 'يومين' : d <= 10 ? 'أيام' : 'يوم'}` : a >= 60 ? `${s} بـ ${h} ${h === 1 ? 'ساعة' : h === 2 ? 'ساعتين' : h <= 10 ? 'ساعات' : 'ساعة'}` : `${s} بـ ${a} دقيقة`;
};
export default function Templates() {
  const q = useGet<Tpl[]>(['templates'], '/templates'), can = useCan(), [open, setOpen] = useState<number | null>(null);
  return <div className="grid gap-6"><PageHead icon="template" title="القوالب" note="كل إيفنت جديد يبدأ من قالب: المهام بمواعيدها وجدول اليوم وبنود العرض وحاجات المخزن. وأي إيفنت نجح تقدر تحفظه كقالب من صفحته." />
    <Load q={q}>{(l) => l.length ? <div className="cards">{l.map((t) => <article key={t.id} className="card"><div className="row between"><span className="grid size-11 place-items-center rounded-2xl bg-primary/8 text-primary ring-1 ring-primary/10"><Icon name="template" cls="size-6" /></span>{t.used > 0 && <span className="tag">اتستخدم {t.used} مرة</span>}</div>
      <h2>{t.name}</h2>{t.description && <p className="mut text-sm">{t.description}</p>}
      <div className="grid grid-cols-2 gap-2 text-sm">{([['tasks', t.tasks, 'مهمة'], ['clock', t.timeline, 'في جدول اليوم'], ['bill', t.items, 'بند في العرض'], ['stock', t.stock, 'صنف من المخزن']] as const).map(([i, n, l]) => <span key={l} className="flex items-center gap-1.5 text-slate-600"><Icon name={i} cls="size-4.5 text-slate-400" /><b className="num text-slate-800">{n}</b>{l}</span>)}</div>
      <div className="row border-t border-slate-100 pt-3"><button className="btn" onClick={() => setOpen(t.id)}><Icon name="search" />شوف التفاصيل</button>{can('manage') && <><FormButton label="عدّل" icon="edit" cls="btn-link" fields={[{ name: 'name', label: 'الاسم' }, { name: 'description', label: 'الوصف', type: 'area' }]} init={t} schema={TemplateIn} submit="احفظ" onSend={(v) => patch(`/templates/${t.id}`, v)} /><Remove id={t.id} /></>}</div></article>)}</div> : <Empty text="مفيش قوالب. افتح أي إيفنت ودوس «احفظ كقالب»" />}</Load>
    {open !== null && <View id={open} onClose={() => setOpen(null)} />}</div>;
}
function Remove({ id }: { id: number }) { const m = useDo(() => del(`/templates/${id}`), [['templates']], 'القالب اتمسح'); return <Sure cls="btn-link text-danger" label="امسح" onYes={() => m.mutate()} />; }
function View({ id, onClose }: { id: number; onClose: () => void }) {
  const q = useGet<Full>(['templates', id], `/templates/${id}`);
  return <Modal wide title={q.data?.name ?? 'القالب'} onClose={onClose}><Load q={q}>{(t) => { const name = new Map(t.data.tasks.map((x) => [x.key, x.title])), total = t.data.items.filter((i) => !i.optional).reduce((a, i) => a + i.qty * i.unitPrice, 0);
    return <div className="grid gap-6">
      <section className="grid gap-2"><h3 className="font-bold">المهام ({t.data.tasks.length})</h3><ol className="relative grid gap-1.5 border-s-2 border-slate-200 ps-4">{t.data.tasks.map((x) => <li key={x.key} className="relative grid gap-0.5 rounded-xl bg-slate-50 px-3 py-2 text-sm"><span className="absolute -start-[1.42rem] top-3.5 size-2.5 rounded-full bg-primary ring-4 ring-white" /><span className="flex flex-wrap items-center gap-2"><Icon name={SECTION_ICON[x.section]} cls="size-4 text-primary" /><b className="font-semibold">{x.title}</b>{x.needsPhoto && <span className="tag">صورة</span>}{x.needsReview && <span className="tag">مراجعة</span>}</span><span className="mut text-xs">{rel(x.at)}{x.dep && ` · بعد «${name.get(x.dep)}»`}</span></li>)}</ol></section>
      {t.data.timeline.length > 0 && <section className="grid gap-2"><h3 className="font-bold">جدول اليوم</h3>{t.data.timeline.map((x, i) => <p key={i} className="flex justify-between gap-3 border-b border-slate-100 py-1.5 text-sm"><span>{x.title}</span><span className="mut">{rel(x.at)}</span></p>)}</section>}
      {t.data.items.length > 0 && <section className="grid gap-2"><h3 className="font-bold">بنود العرض <span className="mut text-sm font-normal">(الأساسي {egp(total)})</span></h3>{t.data.items.map((x, i) => <p key={i} className="flex justify-between gap-3 border-b border-slate-100 py-1.5 text-sm"><span>{x.title}{x.optional && <span className="tag ms-2">اختياري</span>}{x.qty > 1 && <span className="mut"> · {num(x.qty)} × {egp(x.unitPrice)}</span>}</span><b className="num">{egp(x.qty * x.unitPrice)}</b></p>)}</section>}
      {t.data.stock.length > 0 && <section className="grid gap-2"><h3 className="font-bold">من المخزن</h3><div className="flex flex-wrap gap-2">{t.data.stock.map((x) => <span key={x.itemId} className="tag">{x.name} × {num(x.qty)}</span>)}</div></section>}
    </div>; }}</Load></Modal>;
}
