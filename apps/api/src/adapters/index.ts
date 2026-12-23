import { randomBytes, scrypt as _scrypt, timingSafeEqual } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, stat, rm } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { promisify } from 'node:util';
import type { Readable } from 'node:stream';
import { AwsClient } from 'aws4fetch';
import nodemailer from 'nodemailer';
import type { Bus, Hasher, Mailer, Signal, Storage } from '../core/ports.ts';

const scrypt = promisify(_scrypt) as (p: string, s: Buffer, n: number) => Promise<Buffer>;
export class ScryptHasher implements Hasher {
  async hash(p: string) { const s = randomBytes(16); return `${s.toString('hex')}:${(await scrypt(p, s, 32)).toString('hex')}`; }
  async verify(p: string, h: string) { const [s, k] = h.split(':'); return timingSafeEqual(await scrypt(p, Buffer.from(s!, 'hex'), 32), Buffer.from(k!, 'hex')); }
}

export class MemoryBus implements Bus {
  private subs = new Set<(s: Signal) => void>();
  publish(s: Signal) { for (const f of this.subs) f(s); }
  subscribe(fn: (s: Signal) => void) { this.subs.add(fn); return () => void this.subs.delete(fn); }
}

/** Cloudflare R2: الملف بيروح من المتصفح لـCloudflare مباشرة من غير ما يعدّي على السيرفر */
export class R2Storage implements Storage {
  private aws: AwsClient; private base: string;
  constructor(c: { account: string; bucket: string; key: string; secret: string }) {
    this.aws = new AwsClient({ accessKeyId: c.key, secretAccessKey: c.secret, service: 's3', region: 'auto' });
    this.base = `https://${c.account}.r2.cloudflarestorage.com/${c.bucket}/`;
  }
  private async sign(method: string, key: string, q: Record<string, string>, headers?: Record<string, string>) {
    const u = new URL(this.base + key);
    for (const [k, v] of Object.entries(q)) u.searchParams.set(k, v);
    return (await this.aws.sign(new Request(u, { method, headers }), { aws: { signQuery: true, allHeaders: true } })).url;
  }
  uploadUrl(f: { key: string; mime: string }) { return this.sign('PUT', f.key, { 'X-Amz-Expires': '900' }, { 'content-type': f.mime }); }
  readUrl(f: { key: string; name: string }) { return this.sign('GET', f.key, { 'X-Amz-Expires': '3600', 'response-content-disposition': `inline; filename*=UTF-8''${encodeURIComponent(f.name)}` }); }
  async size(key: string) { const r = await this.aws.fetch(this.base + key, { method: 'HEAD' }); return r.ok ? Number(r.headers.get('content-length')) : null; }
  async remove(key: string) { await this.aws.fetch(this.base + key, { method: 'DELETE' }); }
}

/** تخزين على الجهاز: للتجربة قبل ما تجهّز R2 */
export class DiskStorage implements Storage {
  constructor(private dir: string) {}
  private p(key: string) { return resolve(this.dir, key); }
  async uploadUrl(f: { id: number }) { return `/api/files/${f.id}/blob`; }
  async readUrl() { return null; }
  async size(key: string) { return stat(this.p(key)).then((s) => s.size, () => null); }
  async remove(key: string) { await rm(this.p(key), { force: true }); }
  async write(key: string, body: Readable) { await mkdir(dirname(this.p(key)), { recursive: true }); await pipeline(body, createWriteStream(this.p(key))); }
  read(key: string) { return createReadStream(this.p(key)); }
}

export class SmtpMailer implements Mailer {
  private t;
  constructor(url: string, private from: string) { this.t = nodemailer.createTransport(url); }
  async send(m: { to: string; subject: string; html: string }) { await this.t.sendMail({ from: this.from, ...m }); }
}

/** R2 لو بياناته كاملة في .env، وإلا القرص */
export function openStorage(e: { UPLOAD_DIR: string; R2_ACCOUNT_ID?: string; R2_BUCKET?: string; R2_ACCESS_KEY_ID?: string; R2_SECRET_ACCESS_KEY?: string }): { storage: Storage; origin?: string } {
  const { R2_ACCOUNT_ID: account, R2_BUCKET: bucket, R2_ACCESS_KEY_ID: key, R2_SECRET_ACCESS_KEY: secret } = e;
  return account && bucket && key && secret ? { storage: new R2Storage({ account, bucket, key, secret }), origin: `https://${account}.r2.cloudflarestorage.com` } : { storage: new DiskStorage(e.UPLOAD_DIR) };
}
