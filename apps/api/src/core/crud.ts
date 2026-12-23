import { eq, type SQL } from 'drizzle-orm';
import type { SQLiteTable, SQLiteColumn } from 'drizzle-orm/sqlite-core';
import type { Db } from '../db/client.ts';
import { notFound } from './errors.ts';

type IdTable = SQLiteTable & { id: SQLiteColumn };
/** العمليات الأساسية لأي جدول. الخدمات بتاخد منه أو تزوّد عليه استعلاماتها. */
export class Crud<T extends IdTable> {
  constructor(protected db: Db, protected t: T) {}
  async get(id: number): Promise<T['$inferSelect']> {
    const [r] = await this.db.select().from(this.t as SQLiteTable).where(eq(this.t.id, id)).limit(1);
    if (!r) throw notFound();
    return r as T['$inferSelect'];
  }
  list(where?: SQL, ...order: (SQL | SQLiteColumn)[]) { return this.db.select().from(this.t as SQLiteTable).where(where).orderBy(...order) as unknown as Promise<T['$inferSelect'][]>; }
  async add(v: T['$inferInsert']) { const r = await this.db.insert(this.t).values(v as never); return Number(r.lastInsertRowid); }
  async set(id: number, v: Partial<T['$inferInsert']>) { if (Object.values(v).some((x) => x !== undefined)) await this.db.update(this.t).set(v as never).where(eq(this.t.id, id)); }
  async del(id: number) { await this.db.delete(this.t).where(eq(this.t.id, id)); }
}
