import type { FastifyInstance } from 'fastify';
import type { Bus } from '../core/ports.ts';

/** التحديث اللحظي (SSE). بيبعت أسماء اللي اتغيّر بس، والبيانات نفسها بتيجي من مساراتها بصلاحياتها */
export function streamRoutes(app: FastifyInstance, bus: Bus) {
  app.get('/stream', { config: { rateLimit: false } }, (req, reply) => {
    reply.hijack();
    reply.raw.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache, no-transform', connection: 'keep-alive', 'x-accel-buffering': 'no' });
    reply.raw.write('retry: 2000\n\n');
    const { role, partyId } = req.me;
    const off = bus.subscribe((s) => {
      if (role === 'workshop' ? s.partyId !== partyId : s.partyId !== undefined) return;
      reply.raw.write(`data: ${JSON.stringify(s.keys)}\n\n`);
    });
    const beat = setInterval(() => reply.raw.write(': \n\n'), 25_000);
    req.raw.on('close', () => { off(); clearInterval(beat); });
  });
}
