import type { Readable } from 'node:stream';
/* العقود اللي الخدمات بتعتمد عليها. أي تنفيذ جديد (S3، Redis، ...) يتركّب من غير ما الخدمات تتغير. */

export interface Storage {
  /** لينك مؤقت يرفع عليه المتصفح مباشرة */
  uploadUrl(file: { id: number; key: string; mime: string }): Promise<string>;
  /** لينك مؤقت للقراءة */
  readUrl(file: { id: number; key: string; name: string }): Promise<string | null>;
  size(key: string): Promise<number | null>;
  remove(key: string): Promise<void>;
  write?(key: string, body: Readable): Promise<void>;
  read?(key: string): Readable;
}
export interface Mailer { send(m: { to: string; subject: string; html: string }): Promise<void> }

/** keys = مفاتيح React Query اللي محتاجة تتحدّث. userIds لو الرسالة لناس معينة (الورش). */
export type Signal = { keys: (string | number)[][]; partyId?: number };
export interface Bus { publish(s: Signal): void; subscribe(fn: (s: Signal) => void): () => void }
export interface Hasher { hash(p: string): Promise<string>; verify(p: string, h: string): Promise<boolean> }
