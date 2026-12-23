import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { can, id as Id, type Ability, type Me } from '@mostiic/shared';
import { AppError, forbidden } from './errors.ts';

declare module 'fastify' { interface FastifyRequest { me: Me } }

/** يستخدم في كل مسار: preHandler: allow('manage') */
export const allow = (a: Ability) => async (req: FastifyRequest) => { if (!can(req.me.role, a)) throw forbidden(); };
export const pid = (req: FastifyRequest, name = 'id') => Id.parse((req.params as Record<string, string>)[name]);

export function errorHandler(app: FastifyInstance) {
  app.setErrorHandler((err: Error & { statusCode?: number; cause?: { code?: string }; code?: string }, req, reply) => {
    if (err instanceof z.ZodError) return reply.status(400).send({ message: err.issues[0]?.message ?? 'البيانات فيها غلط', fields: Object.fromEntries(err.issues.map((i) => [i.path.join('.'), i.message])) });
    if (err instanceof AppError) return reply.status(err.status).send({ message: err.message });
    const code = err.cause?.code ?? err.code;
    if (code === 'SQLITE_CONSTRAINT_UNIQUE') return reply.status(409).send({ message: 'الحاجة دي متسجلة قبل كده' });
    if (code === 'SQLITE_CONSTRAINT_FOREIGNKEY') return req.method === 'DELETE' ? reply.status(409).send({ message: 'مش هتتمسح لأن في حاجات تانية مربوطة بيها' }) : reply.status(400).send({ message: 'اخترت حاجة مش موجودة' });
    if (err.statusCode && err.statusCode < 500) return reply.status(err.statusCode).send({ message: err.statusCode === 429 ? 'محاولات كتير. استنى دقيقة وجرّب تاني' : 'الطلب فيه غلط' });
    req.log.error(err);
    return reply.status(500).send({ message: 'حصلت مشكلة عندنا. جرّب تاني' });
  });
}
