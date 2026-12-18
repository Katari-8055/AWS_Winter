import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppDeps } from '../deps.js';
import { assertOwnNamedOrg, principalOf, requireOwnOrgId, requireRole } from '../plugins/auth.js';
import { idSchema, urgencySchema } from '../../core/schemas.js';
import { sendError } from '../errors.js';
import * as k from '../../core/keys.js';
import { requestToRow, rowToRequest } from '../../core/rows.js';
import { deriveRequestStatus } from '../../core/request-status.js';
import { reconcileRequest, type ReconcileInput } from '../../core/reconcile.js';
import { DomainError } from '../../core/errors.js';
import type { Request as DomainRequest } from '../../core/types.js';

const createSchema = z.object({
  itemId: idSchema,
  qtyNeeded: z.number().int().min(1).max(100_000),
  urgency: urgencySchema,
  peopleCount: z.number().int().min(0).max(100_000),
  note: z.string().max(500).optional(),
  shelterId: idSchema.optional(),
});

/** At least one field, or the call is a no-op the caller probably did not mean. */
const patchSchema = z
  .object({
    qtyNeeded: z.number().int().min(1).max(100_000).optional(),
    urgency: urgencySchema.optional(),
    peopleCount: z.number().int().min(0).max(100_000).optional(),
    note: z.string().max(500).optional(),
  })
  .refine((b) => Object.values(b).some((v) => v !== undefined), {
    message: 'Provide at least one field to change',
  });

function withStatus(request: DomainRequest) {
  return { ...request, status: deriveRequestStatus(request) };
}

/**
 * Edit and cancel are the same operation with different inputs, so they share
 * one handler as well as one core path (AGENTS.md rule 9).
 */
async function runReconcile(
  deps: AppDeps,
  reply: Parameters<typeof sendError>[0],
  principal: { role: string; orgId?: string },
  reqId: string,
  build: (current: DomainRequest) => ReconcileInput,
) {
  const row = await deps.db.get(k.requestKey(reqId));
  if (!row) {
    return reply.code(404).send({ error: 'REQUEST_NOT_FOUND', message: 'No such request.', reqId });
  }
  const current = rowToRequest(row);

  // Ownership before anything else: another shelter's request must look absent.
  if (principal.role !== 'admin' && principal.orgId !== current.shelterId) {
    return reply.code(404).send({ error: 'REQUEST_NOT_FOUND', message: 'No such request.', reqId });
  }

  try {
    const result = await reconcileRequest(
      {
        db: deps.db,
        clock: deps.clock,
        idGen: deps.idGen,
        notifier: deps.notifier,
      },
      build(current),
    );

    return reply.code(200).send({
      request: withStatus(result.request),
      trims: result.trims,
      noop: result.noop,
    });
  } catch (err) {
    if (err instanceof DomainError) return sendError(reply, err);
    throw err;
  }
}

export async function requestRoutes(app: FastifyInstance, deps: AppDeps): Promise<void> {
  app.post(
    '/requests',
    { preHandler: [app.authenticate, requireRole('shelter', 'admin')] },
    async (request, reply) => {
      const parsed = createSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({
          error: 'INVALID_INPUT',
          message: 'itemId, qtyNeeded, urgency and peopleCount are required.',
          issues: parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
        });
      }

      const principal = principalOf(request);
      const shelterId = parsed.data.shelterId ?? requireOwnOrgId(principal);
      try {
        assertOwnNamedOrg(principal, shelterId, 'shelter');
      } catch (err) {
        return sendError(reply, err);
      }

      const itemRow = await deps.db.get(k.catalogItemKey(parsed.data.itemId));
      if (!itemRow) {
        return reply
          .code(404)
          .send({ error: 'ITEM_NOT_FOUND', message: 'No such item in the catalog.' });
      }

      const created: DomainRequest = {
        reqId: deps.idGen.next(),
        shelterId,
        itemId: parsed.data.itemId,
        qtyNeeded: parsed.data.qtyNeeded,
        remaining: parsed.data.qtyNeeded,
        confirmedQty: 0,
        urgency: parsed.data.urgency,
        peopleCount: parsed.data.peopleCount,
        ...(parsed.data.note ? { note: parsed.data.note } : {}),
        createdAt: deps.clock.nowIso(),
      };

      await deps.db.put(requestToRow(created), { op: 'attributeNotExists', path: 'PK' });

      return reply.code(201).send({ request: withStatus(created) });
    },
  );

  app.get(
    '/requests',
    { preHandler: [app.authenticate, requireRole('shelter', 'admin', 'centre', 'volunteer')] },
    async (request, reply) => {
      const principal = principalOf(request);

      // A shelter sees only its own. Admin sees everything. Others see the
      // open board, which is already public to signed-in users.
      if (principal.role === 'shelter') {
        const shelterId = requireOwnOrgId(principal);
        const rows = await deps.db.queryAll({
          index: 'GSI1',
          pk: k.shelterRequestsPartition(shelterId),
          ascending: false,
        });
        return reply.send({
          requests: rows.map((r) => withStatus(rowToRequest(r))),
          scope: 'own',
          sampleData: true,
        });
      }

      const rows = await deps.db.queryAll({
        index: 'GSI2',
        pk: k.PARTITION.allRequests,
        ascending: false,
      });
      const all = rows.map(rowToRequest);
      const visible = principal.role === 'admin' ? all : all.filter((r) => r.lab !== true);

      return reply.send({
        requests: visible.map(withStatus),
        scope: principal.role === 'admin' ? 'all' : 'public',
        sampleData: true,
      });
    },
  );

  /**
   * Edit a request. Lowering qtyNeeded returns the surplus to stock by trimming
   * the newest claims first; raising it simply opens the request up again.
   */
  app.patch<{ Params: { id: string } }>(
    '/requests/:id',
    { preHandler: [app.authenticate, requireRole('shelter', 'admin')] },
    async (request, reply) => {
      const parsed = patchSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({
          error: 'INVALID_INPUT',
          message: 'Provide at least one of qtyNeeded, urgency, peopleCount or note.',
          issues: parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
        });
      }

      const principal = principalOf(request);
      const edits = {
        ...(parsed.data.urgency !== undefined ? { urgency: parsed.data.urgency } : {}),
        ...(parsed.data.peopleCount !== undefined ? { peopleCount: parsed.data.peopleCount } : {}),
        ...(parsed.data.note !== undefined ? { note: parsed.data.note } : {}),
      };

      return runReconcile(deps, reply, principal, request.params.id, () => ({
        reqId: request.params.id,
        ...(parsed.data.qtyNeeded !== undefined ? { newNeed: parsed.data.qtyNeeded } : {}),
        ...(Object.keys(edits).length > 0 ? { edits } : {}),
      }));
    },
  );

  /**
   * Cancel. Sets cancelledAt first, which closes the request to new claims, then
   * trims every claim that has not been delivered. Cancelling twice is harmless.
   */
  app.post<{ Params: { id: string } }>(
    '/requests/:id/cancel',
    { preHandler: [app.authenticate, requireRole('shelter', 'admin')] },
    async (request, reply) => {
      const principal = principalOf(request);
      return runReconcile(deps, reply, principal, request.params.id, () => ({
        reqId: request.params.id,
        cancel: true,
      }));
    },
  );
}
