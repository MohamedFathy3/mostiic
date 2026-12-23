import { useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { FILE_KIND } from '@mostiic/shared';
import { del, fileUrl, upload, type Target } from '../lib/api';
import { useDo, useGet } from '../lib/live';
import type { FileRow } from '../lib/types';
import { Icon, type IconName } from './icon';
import { Sure } from './modal';
import { toast } from './toast';

type P = { to: Target; label?: string; accept?: string; camera?: boolean; cls?: string; icon?: IconName; drop?: boolean; onDone?: (id: number) => unknown };
/** drop: مساحة ترمي فيها الملفات. من غيرها زرار عادي */
export function Upload({ to, label = 'ارفع ملف', accept, camera, cls = 'btn', icon = 'upload', drop, onDone }: P) {
  const inp = useRef<HTMLInputElement>(null), [p, setP] = useState<number | null>(null), [over, setOver] = useState(false), qc = useQueryClient();
  const go = async (list: FileList | null) => {
    if (!list?.length || p !== null) return;
    try { for (const f of list) { setP(0); const id = await upload(f, to, setP); await onDone?.(id); } toast('اترفع'); void qc.invalidateQueries(); }
    catch (e) { toast((e as Error).message, true); } finally { setP(null); if (inp.current) inp.current.value = ''; }
  };
  const input = <input ref={inp} type="file" hidden accept={accept} multiple={!onDone && !camera} {...(camera ? { capture: 'environment' as const } : {})} onChange={(e) => void go(e.target.files)} />, pick = () => inp.current?.click();
  if (!drop) return <>{input}<button type="button" className={cls} disabled={p !== null} onClick={pick}><Icon name={icon} />{p !== null ? `بيترفع ${p}%` : label}</button></>;
  return <>{input}<button type="button" onClick={pick} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); void go(e.dataTransfer.files); }} className={`grid w-full justify-items-center gap-1 rounded-2xl border-2 border-dashed p-6 text-sm transition ${over ? 'border-primary bg-primary/10' : 'border-slate-300 bg-slate-50 hover:border-primary'}`}>
    <Icon name="upload" cls="size-8 text-primary" />{p !== null ? <><span>بيترفع {p}%</span><span className="prog w-40"><i style={{ width: `${p}%` }} /></span></> : <><span className="font-semibold">{label}</span><span className="mut text-xs">دوس هنا أو اسحب الملفات</span></>}</button></>;
}
export const View = ({ id, mime, alt }: { id: number; mime: string; alt: string }) => mime.startsWith('image/') && !/photoshop|dwg|heic/.test(mime) ? <a href={fileUrl(id)} target="_blank" rel="noreferrer"><img className="pic" src={fileUrl(id)} alt={alt} loading="lazy" /></a> : <a className="btn" href={fileUrl(id)} target="_blank" rel="noreferrer">افتح {alt}</a>;
export function Files({ entity, id, kind, label }: { entity: string; id: number; kind: string; label: string }) {
  const q = useGet<FileRow[]>(['files', entity, id], `/files/of/${entity}/${id}`);
  return <div className="stack">{!!q.data?.length && <FileList files={q.data} />}<Upload drop to={{ entity, entityId: id, kind }} label={label} /></div>;
}
export function FileList({ files }: { files: FileRow[] }) {
  const rm = useDo((id: number) => del(`/files/${id}`), [['files'], ['ev']], 'اتمسح');
  return <ul className="grid gap-2.5">{files.map((f) => <li key={f.id} className="item"><a href={fileUrl(f.id)} target="_blank" rel="noreferrer" className="flex items-center gap-3 no-underline">{f.mime.startsWith('image/') ? <img src={fileUrl(f.id)} alt="" loading="lazy" className="size-12 shrink-0 rounded-lg object-cover" /> : <span className="grid size-12 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary"><Icon name="paper" /></span>}<span className="truncate"><span className="font-semibold">{f.name}</span><br /><span className="mut text-xs">{FILE_KIND[f.kind]}، {f.user}، {(f.size / 1048576).toFixed(1)} ميجا</span></span></a><Sure label="امسح" cls="btn-link" onYes={() => rm.mutate(f.id)} /></li>)}</ul>;
}
