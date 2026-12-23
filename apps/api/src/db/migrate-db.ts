import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Database } from 'better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import type { Db } from './client.ts';

/** بيعمل الجداول الناقصة بس. آمن يشتغل مع كل تشغيل */
export function migrateDb(db: Db, raw: Database) {
  // المكان بيختلف بين التطوير (src/db) والنسخة المبنية (dist)
  const dir = ['../../drizzle', '../drizzle'].map((p) => fileURLToPath(new URL(p, import.meta.url))).find((p) => existsSync(p));
  if (!dir) throw new Error('فولدر drizzle مش موجود');
  raw.pragma('foreign_keys = OFF'); // تعديل الجداول في SQLite بيعيد بناءها
  try {
    migrate(db, { migrationsFolder: dir });
    const broken = raw.pragma('foreign_key_check') as unknown[];
    if (broken.length) throw new Error('في بيانات مربوطة بحاجات مش موجودة: ' + JSON.stringify(broken.slice(0, 5)));
  } finally { raw.pragma('foreign_keys = ON'); }
}
