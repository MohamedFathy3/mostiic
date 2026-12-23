import { and, asc, eq, lte } from 'drizzle-orm';
import type { Db, Tx } from '../db/client.ts';
import { activities, outbox, parties, users } from '../db/schema.ts';
import type { Bus, Mailer } from '../core/ports.ts';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** كل الإشعارات: تحديث لحظي للشاشات + سجل النشاط + طابور الإيميلات */
export class Notify {
  constructor(private db: Db, private bus: Bus, private appUrl: string) {}

  /** event: حدّث كل اللي فاتح الإيفنت ده. global: القوايم العامة */
  changed(eventId: number | null, ...global: string[]) {
    this.bus.publish({ keys: [...(eventId ? [['ev', eventId], ['events'], ['mine']] : []), ...global.map((g) => [g])] });
  }
  portal(partyId: number) { this.bus.publish({ keys: [['portal']], partyId }); }

  async log(eventId: number, userId: number | null, text: string) { this.logIn(this.db, eventId, userId, text); }
  /** نفس الحاجة جوه معاملة */
  logIn(db: Db | Tx, eventId: number, userId: number | null, text: string) { db.insert(activities).values({ eventId, userId, text: text.slice(0, 300) }).run(); }

  async mail(to: string | null | undefined, subject: string, m: { lines: string[]; button: string; path: string; image?: string | null }) {
    if (!to) return;
    const url = this.appUrl + m.path;
    const html = `<div dir="rtl" style="font:17px/1.7 Tahoma,Arial,sans-serif;color:#111;max-width:520px;margin:auto"><h2 style="font-size:22px;margin:0 0 12px">${esc(subject)}</h2>${m.lines.filter(Boolean).map((l) => `<p style="margin:0 0 6px">${esc(l)}</p>`).join('')}<p style="margin:22px 0"><a href="${esc(url)}" style="background:#1c64c8;color:#fff;padding:14px 26px;border-radius:8px;text-decoration:none;font-weight:bold;display:inline-block">${esc(m.button)}</a></p></div>`;
    await this.db.insert(outbox).values({ to, subject, html, nextAt: new Date() });
  }
  /** الورشة ممكن يبقى ليها أكتر من يوزر، والإيميل بيروح للكل */
  async partyEmails(partyId: number) {
    const [p] = await this.db.select({ email: parties.email }).from(parties).where(eq(parties.id, partyId));
    const us = await this.db.select({ email: users.email }).from(users).where(and(eq(users.partyId, partyId), eq(users.active, true)));
    return [...new Set([p?.email, ...us.map((u) => u.email)].filter((e): e is string => !!e))];
  }
}

/** بيبعت الإيميلات في الخلفية عشان مايبطّأش أي ضغطة زرار، ويعيد المحاولة لو فشل */
export class OutboxWorker {
  private busy = false;
  constructor(private db: Db, private mailer: Mailer, private onError: (e: unknown) => void) {}
  async tick() {
    if (this.busy) return;
    this.busy = true;
    try {
      const rows = await this.db.select().from(outbox).where(and(eq(outbox.status, 'wait'), lte(outbox.nextAt, new Date()))).orderBy(asc(outbox.id)).limit(20);
      for (const r of rows) {
        try { await this.mailer.send(r); await this.db.update(outbox).set({ status: 'sent', attempts: r.attempts + 1 }).where(eq(outbox.id, r.id)); }
        catch (e) {
          this.onError(e);
          const n = r.attempts + 1;
          await this.db.update(outbox).set({ attempts: n, status: n >= 6 ? 'failed' : 'wait', nextAt: new Date(Date.now() + 60_000 * 2 ** n), error: String(e).slice(0, 500) }).where(eq(outbox.id, r.id));
        }
      }
    } finally { this.busy = false; }
  }
}
