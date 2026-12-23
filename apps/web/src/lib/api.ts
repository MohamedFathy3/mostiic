export class ApiError extends Error { constructor(public status: number, message: string, public fields: Record<string, string> = {}) { super(message); } }

export async function api<T = unknown>(path: string, method = 'GET', body?: unknown): Promise<T> {
  let r: Response;
  try { r = await fetch('/api' + path, { method, ...(body !== undefined ? { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } } : {}) }); }
  catch { throw new ApiError(0, 'النت فصل. جرّب تاني'); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new ApiError(r.status, j.message ?? 'حصلت مشكلة. جرّب تاني', j.fields);
  return j as T;
}
export const post = <T = { id: number }>(p: string, b: unknown = {}) => api<T>(p, 'POST', b);
export const patch = (p: string, b: unknown) => api(p, 'PATCH', b);
export const del = (p: string) => api(p, 'DELETE');
export const fileUrl = (id: number) => `/api/files/${id}`;

/** الصور بتتصغّر على الموبايل قبل الرفع: 6 ميجا بتبقى حوالي نص ميجا */
async function shrink(f: File): Promise<File> {
  if (!/^image\/(jpeg|png|webp|heic)$/.test(f.type) || f.size < 400_000) return f;
  try {
    const im = await createImageBitmap(f, { imageOrientation: 'from-image' }), k = Math.min(1, 1800 / Math.max(im.width, im.height)), c = document.createElement('canvas');
    c.width = Math.round(im.width * k); c.height = Math.round(im.height * k); c.getContext('2d')!.drawImage(im, 0, 0, c.width, c.height);
    const b = await new Promise<Blob | null>((z) => c.toBlob(z, 'image/jpeg', 0.82));
    return b && b.size < f.size ? new File([b], f.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' }) : f;
  } catch { return f; }
}
export type Target = { entity: string; entityId: number; kind: string };
export async function upload(file: File, t: Target, onProgress?: (p: number) => void): Promise<number> {
  const f = t.kind === 'photo' ? await shrink(file) : file, mime = f.type.split(';')[0] || 'text/plain';
  const s = await post<{ id: number; url: string }>('/files', { ...t, name: f.name, mime, size: f.size });
  await new Promise<void>((ok, no) => {
    const x = new XMLHttpRequest(); x.open('PUT', s.url); x.setRequestHeader('content-type', mime);
    x.upload.onprogress = (e) => onProgress?.(Math.round((e.loaded / e.total) * 100));
    x.onload = () => (x.status < 300 ? ok() : no(new ApiError(x.status, 'الملف مااترفعش. جرّب تاني'))); x.onerror = () => no(new ApiError(0, 'النت فصل والملف بيترفع. جرّب تاني'));
    x.send(f);
  });
  await post(`/files/${s.id}/finish`);
  return s.id;
}
