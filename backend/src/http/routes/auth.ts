import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppDeps } from '../deps.js';
import { idSchema } from '../../core/schemas.js';
import * as k from '../../core/keys.js';
import { rowToUser } from '../../core/rows.js';

const bodySchema = z.object({ userId: idSchema });

export async function authRoutes(app: FastifyInstance, deps: AppDeps): Promise<void> {
  /**
   * Demo login. Registered ONLY in the local environment: on AWS the route does
   * not exist at all (Fastify's own 404). Cognito replaces it there.
   */
  if (deps.env === 'local') registerDemoLogin(app, deps);

  /** Who the bearer token says you are. Useful for the frontend on reload. */
  app.get('/auth/me', { preHandler: [app.authenticate] }, async (request) => {
    return { ...request.principal, sampleData: true };
  });
}

function registerDemoLogin(app: FastifyInstance, deps: AppDeps): void {
  app.post('/auth/demo-login', async (request, reply) => {
    const parsed = bodySchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'INVALID_INPUT', message: 'userId is required.' });
    }

    const row = await deps.db.get(k.userKey(parsed.data.userId));
    if (!row) {
      return reply
        .code(401)
        .send({ error: 'UNKNOWN_DEMO_USER', message: 'That demo user does not exist.' });
    }

    const user = rowToUser(row);
    if (user.sample !== true) {
      // Only seeded sample accounts can be impersonated, even locally.
      return reply
        .code(401)
        .send({ error: 'NOT_A_DEMO_USER', message: 'That account is not a demo account.' });
    }

    if (!deps.auth.issueDemoToken) {
      return reply.code(404).send({ error: 'NOT_FOUND', message: 'Demo login is not available.' });
    }

    const token = await deps.auth.issueDemoToken({
      userId: user.userId,
      role: user.role,
      ...(user.orgId ? { orgId: user.orgId } : {}),
      name: user.name,
    });

    return reply.send({
      token,
      user: {
        userId: user.userId,
        role: user.role,
        name: user.name,
        orgId: user.orgId ?? null,
        lat: user.lat ?? null,
        lng: user.lng ?? null,
      },
      sampleData: true,
    });
  });
}
