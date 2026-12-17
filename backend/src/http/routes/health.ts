import type { FastifyInstance } from 'fastify';
import type { AppDeps } from '../deps.js';

export async function healthRoutes(app: FastifyInstance, deps: AppDeps): Promise<void> {
  app.get('/health', async () => ({
    ok: true,
    env: deps.env,
    time: deps.clock.nowIso(),
  }));
}
