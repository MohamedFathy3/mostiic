import { z } from 'zod';

const flag = z.string().optional().transform((v) => v || undefined);
const Env = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().default(4000),
  HOST: z.string().default('0.0.0.0'),
  APP_URL: z.url().default('http://localhost:5173'),
  DATABASE_FILE: z.string().min(1).default('./data/mostiic.db'),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET لازم 32 حرف على الأقل'),
  TRUST_PROXY: z.enum(['0', '1']).default('0'),
  UPLOAD_DIR: z.string().default('./uploads'),
  R2_ACCOUNT_ID: flag, R2_BUCKET: flag, R2_ACCESS_KEY_ID: flag, R2_SECRET_ACCESS_KEY: flag,
  SMTP_URL: flag, MAIL_FROM: z.string().default('MOSTIIC <events@example.com>'),
}).superRefine((e, c) => {
  if (e.NODE_ENV === 'production' && e.JWT_SECRET.startsWith('change-me')) c.addIssue({ code: 'custom', path: ['JWT_SECRET'], message: 'غيّر JWT_SECRET قبل التشغيل الحقيقي' });
});

const parsed = Env.safeParse(process.env);
if (!parsed.success) {
  console.error('ملف .env ناقص أو فيه غلط:\n' + parsed.error.issues.map((i) => `- ${i.path.join('.')}: ${i.message}`).join('\n'));
  process.exit(1);
}
export const env = parsed.data;
