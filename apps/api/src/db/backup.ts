import { mkdirSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { Database } from 'better-sqlite3';

/** نسخة احتياطية سليمة والسيستم شغال. بتتعمل مرة كل يوم، وبنحتفظ بآخر 14 */
export async function backup(raw: Database, file: string, { force = false, keep = 14 } = {}) {
  const dir = join(dirname(file), 'backups'); mkdirSync(dir, { recursive: true });
  const list = () => readdirSync(dir).filter((f) => /^mostiic-.*\.db$/.test(f)).sort(), last = list().at(-1);
  if (!force && last && Date.now() - statSync(join(dir, last)).mtimeMs < 23.5 * 36e5) return null;
  const to = join(dir, `mostiic-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.db`);
  await raw.backup(to + '.tmp'); renameSync(to + '.tmp', to);
  for (const f of list().slice(0, -keep)) rmSync(join(dir, f));
  return to;
}
