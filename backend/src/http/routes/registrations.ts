/**
 * Self-registration (docs/AUTH_MATRIX.md).
 *
 *   GET  /registrations/me                     the caller's own sign-up and its status
 *   POST /registrations                        submit the sign-up details (after the email code)
 *   GET  /admin/registrations?status=PENDING   the admin's queue
 *   POST /admin/registrations/:userId/approve  grant the role; create the org
 *   POST /admin/registrations/:userId/reject   with an optional reason
 *
 * The two applicant routes use `identify`, not `authenticate`: the caller has a
 * genuine token but, until approved, no role. They are the ONLY routes that
 * accept such a token. User id, login name and email come from the token; the
 * body never names who the caller is (AGENTS.md rule 11).
 */

import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppDeps } from '../deps.js';
import { identityOf, principalOf, requireRole } from '../plugins/auth.js';
import { sendError } from '../errors.js';
import { idSchema, registrationStatusSchema } from '../../core/schemas.js';
import {
  approveRegistration,
  getRegistration,
  listRegistrations,
  registrationInputSchema,
  rejectRegistration,
  submitRegistration,
} from '../../core/registration.js';

const listQuery = z.object({ status: registrationStatusSchema.default('PENDING') });
const rejectBody = z.object({ reason: z.string().trim().min(1).max(300).optional() }).strict();

/** Readable messages for the sign-up form, one per bad field. */
function issuesOf(error: z.ZodError): string {
  return error.issues
    .map((i) => (i.path.length ? `${i.path.join('.')}: ${i.message}` : i.message))
    .join('; ');
}

export async function registrationRoutes(app: FastifyInstance, deps: AppDeps): Promise<void> {
  app.get('/registrations/me', { preHandler: [app.identify] }, async (request, reply) => {
    const identity = identityOf(request);
    const registration = await getRegistration(deps.db, identity.userId);
    return reply.send({
      registration: registration ?? null,
      role: identity.principal?.role ?? null,
      email: identity.email ?? null,
    });
  });

  app.post('/registrations', { preHandler: [app.identify] }, async (request, reply) => {
    const identity = identityOf(request);
    if (identity.principal) {
      return reply.code(409).send({
        error: 'ALREADY_HAS_ROLE',
        message: 'This account is already approved. Signing up again cannot change its role.',
      });
    }
    const parsed = registrationInputSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'INVALID_INPUT', message: issuesOf(parsed.error) });
    }
    try {
      const registration = await submitRegistration(
        deps,
        {
          userId: identity.userId,
          loginName: identity.loginName,
          ...(identity.email ? { email: identity.email } : {}),
        },
        parsed.data,
      );
      return reply.code(201).send({ registration });
    } catch (err) {
      return sendError(reply, err);
    }
  });

  app.get(
    '/admin/registrations',
    { preHandler: [app.authenticate, requireRole('admin')] },
    async (request, reply) => {
      const parsed = listQuery.safeParse(request.query);
      if (!parsed.success) {
        return reply.code(400).send({
          error: 'INVALID_INPUT',
          message: 'status must be PENDING, APPROVED or REJECTED.',
        });
      }
      const registrations = await listRegistrations(deps.db, parsed.data.status);
      return reply.send({ registrations, status: parsed.data.status });
    },
  );

  app.post<{ Params: { userId: string } }>(
    '/admin/registrations/:userId/approve',
    { preHandler: [app.authenticate, requireRole('admin')] },
    async (request, reply) => {
      const id = idSchema.safeParse(request.params.userId);
      if (!id.success) {
        return reply.code(400).send({ error: 'INVALID_INPUT', message: 'Invalid user id.' });
      }
      try {
        const registration = await approveRegistration(
          deps,
          principalOf(request).userId,
          id.data,
        );
        return reply.send({ registration });
      } catch (err) {
        return sendError(reply, err);
      }
    },
  );

  app.post<{ Params: { userId: string } }>(
    '/admin/registrations/:userId/reject',
    { preHandler: [app.authenticate, requireRole('admin')] },
    async (request, reply) => {
      const id = idSchema.safeParse(request.params.userId);
      if (!id.success) {
        return reply.code(400).send({ error: 'INVALID_INPUT', message: 'Invalid user id.' });
      }
      const body = rejectBody.safeParse(request.body ?? {});
      if (!body.success) {
        return reply
          .code(400)
          .send({ error: 'INVALID_INPUT', message: 'reason must be 1-300 characters.' });
      }
      try {
        const registration = await rejectRegistration(
          deps,
          principalOf(request).userId,
          id.data,
          body.data.reason,
        );
        return reply.send({ registration });
      } catch (err) {
        return sendError(reply, err);
      }
    },
  );
}
