import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import * as schema from './schema.ts';

export function connect(file: string) {
  mkdirSync(dirname(file), { recursive: true });
  const raw = new Database(file);
  raw.pragma('journal_mode = WAL'); // القراءة ماتستناش الكتابة
  raw.pragma('synchronous = NORMAL');
  raw.pragma('foreign_keys = ON');
  raw.pragma('busy_timeout = 5000');
  raw.pragma('cache_size = -64000');
  raw.pragma('optimize = 0x10002'); // إحصائيات بتخلّي SQLite يختار أسرع طريق للاستعلام
  return { raw, db: drizzle(raw, { schema }), close: () => { raw.pragma('optimize'); raw.close(); } };
}
export type Db = ReturnType<typeof connect>['db'];
/** المعاملة (transaction) في SQLite متزامنة: استخدم run و get و all جواها، من غير await */
export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];
