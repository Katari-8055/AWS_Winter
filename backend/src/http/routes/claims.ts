import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppDeps } from '../deps.js';
import { principalOf, requireRole } from '../plugins/auth.js';
import { createClaim } from '../../core/claim.js';
import { advanceClaim } from '../../core/lifecycle.js';
import { DomainError, isConflictCode } from '../../core/errors.js';
import { findNextBestTask } from '../../core/task-board.js';
import { claimStatusSchema, idSchema } from '../../core/schemas.js';
import { deriveRequestStatus } from '../../core/request-status.js';
import { canViewProof, REQUESTABLE_STATUSES, type Actor } from '../../core/transitions.js';
import { sendError } from '../errors.js';
import * as k from '../../core/keys.js';
import { rowToClaim, rowToRequest, rowToUser } from '../../core/rows.js';
import type { Claim, ClaimStatus, Request as DomainRequest } from '../../core/types.js';

const bodySchema = z.object({
  claimId: idSchema,
  requestId: idSchema,
  centreId: idSchema,
  qty: z.number().int().min(1).max(100_000),
});

/** Only the four transitions an actor can ask for; EXPIRED and TRIMMED are not. */
const statusBodySchema = z.object({
  status: claimStatusSchema.refine((s): s is ClaimStatus => REQUESTABLE_STATUSES.includes(s), {
    message: `status must be one of: ${REQUESTABLE_STATUSES.join(', ')}`,
  }),
  proofKey: z.string().min(1).max(400).optional(),
});

const actorOf = (p: { userId: string; role: Actor['role']; orgId?: string }): Actor => ({
  userId: p.userId,
  role: p.role,
  ...(p.orgId ? { orgId: p.orgId } : {}),
});

export async function claimRoutes(app: FastifyInstance, deps: AppDeps): Promise<void> {
  app.post(
    '/claims',
    { preHandler: [app.authenticate, requireRole('volunteer')] },
    async (request, reply) => {
      const parsed = bodySchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({
          error: 'INVALID_INPUT',
          message: 'claimId, requestId and centreId are required and qty must be an integer >= 1.',
          issues: parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
        });
      }

      const principal = principalOf(request);

      try {
        const outcome = await createClaim(
          {
            db: deps.db,
            clock: deps.clock,
            idGen: deps.idGen,
            metrics: deps.metrics,
            claimTtlSeconds: deps.claimTtlSeconds,
          },
          { ...parsed.data, volunteerId: principal.userId },
        );

        // An idempotent replay is a success, not a conflict: 200, not 201.
        return reply
          .code(outcome.replay ? 200 : 201)
          .send({ claim: outcome.claim, replay: outcome.replay });
      } catch (err) {
        // On a lost race, point the volunteer somewhere useful instead of a dead end.
        if (err instanceof DomainError && isConflictCode(err.code)) {
          const nextBest = await nextBestFor(deps, principal.userId, {
            requestId: parsed.data.requestId,
            centreId: parsed.data.centreId,
          });
          return sendError(reply, err, { nextBest });
        }
        return sendError(reply, err);
      }
    },
  );

  /**
   * The delivery lifecycle (Phase 3 section B).
   *
   * Role, ownership and validity are all decided in core/lifecycle.ts, so the
   * route is what it should be: validate, call, respond. A repeated transition
   * is a 200 with the current state, never an error.
   */
  app.patch<{ Params: { id: string } }>(
    '/claims/:id/status',
    { preHandler: [app.authenticate, requireRole('centre', 'volunteer', 'shelter', 'admin')] },
    async (request, reply) => {
      const parsed = statusBodySchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({
          error: 'INVALID_INPUT',
          message: `status must be one of: ${REQUESTABLE_STATUSES.join(', ')}.`,
          issues: parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
        });
      }

      const principal = principalOf(request);

      try {
        const outcome = await advanceClaim(
          {
            db: deps.db,
            clock: deps.clock,
            idGen: deps.idGen,
            storage: deps.storage,
          },
          {
            claimId: request.params.id,
            to: parsed.data.status,
            actor: actorOf(principal),
            ...(parsed.data.proofKey ? { proofKey: parsed.data.proofKey } : {}),
          },
        );

        return reply.code(200).send({
          claim: outcome.claim,
          request: { ...outcome.request, status: deriveRequestStatus(outcome.request) },
          replay: outcome.replay,
        });
      } catch (err) {
        return sendError(reply, err);
      }
    },
  );

  /**
   * Claims a caller may see (Phase 3 section D).
   *
   * Volunteer and centre are one indexed query each. Shelter and admin fan out
   * over their requests, because there is no "all claims" partition and adding
   * one would cost a GSI for a demo-scale list.
   */
  app.get(
    '/claims',
    { preHandler: [app.authenticate, requireRole('centre', 'volunteer', 'shelter', 'admin')] },
    async (request, reply) => {
      const principal = principalOf(request);
      const claims = await listClaimsFor(deps, principal);

      return reply.send({
        claims: claims.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1)),
        scope: principal.role,
        sampleData: true,
      });
    },
  );

  /** A time-limited link to the proof photo, for everyone with a stake in it. */
  app.get<{ Params: { id: string } }>(
    '/claims/:id/proof-url',
    { preHandler: [app.authenticate, requireRole('centre', 'volunteer', 'shelter', 'admin')] },
    async (request, reply) => {
      const claimId = request.params.id;
      const principal = principalOf(request);

      try {
        const row = await deps.db.get(k.claimKey(claimId));
        if (!row) throw new DomainError('CLAIM_NOT_FOUND', 'No such claim.', { claimId });
        const claim = rowToClaim(row);

        const requestRow = await deps.db.get(k.requestKey(claim.requestId));
        if (!requestRow) {
          throw new DomainError('REQUEST_NOT_FOUND', 'That request no longer exists.', {
            requestId: claim.requestId,
          });
        }
        const parentRequest = rowToRequest(requestRow);

        const facts = {
          centreId: claim.centreId,
          volunteerId: claim.volunteerId,
          shelterId: parentRequest.shelterId,
        };
        // An outsider is told the claim does not exist, not that it is private.
        if (!canViewProof(actorOf(principal), facts)) {
          throw new DomainError('CLAIM_NOT_FOUND', 'No such claim.', { claimId });
        }

        if (!claim.proofKey) {
          return reply.code(404).send({
            error: 'PROOF_NOT_FOUND',
            message: 'This delivery has no proof photo yet.',
            claimId,
          });
        }

        const url = await deps.storage.createDownloadUrl(
          claim.proofKey,
          deps.downloadUrlTtlSeconds,
        );
        return reply.send({ url, key: claim.proofKey, claimId });
      } catch (err) {
        return sendError(reply, err);
      }
    },
  );
}

/** Every claim the caller is entitled to see, by role. */
async function listClaimsFor(
  deps: AppDeps,
  principal: { userId: string; role: Actor['role']; orgId?: string },
): Promise<Claim[]> {
  if (principal.role === 'volunteer') {
    const rows = await deps.db.queryAll({
      index: 'GSI1',
      pk: k.volunteerClaimsPartition(principal.userId),
    });
    return rows.map(rowToClaim);
  }

  if (principal.role === 'centre') {
    if (!principal.orgId) return [];
    const rows = await deps.db.queryAll({
      index: 'GSI4',
      pk: k.centreClaimsPartition(principal.orgId),
    });
    return rows.map(rowToClaim);
  }

  // shelter and admin: find the requests first, then their claims.
  const requestRows =
    principal.role === 'shelter'
      ? principal.orgId
        ? await deps.db.queryAll({
            index: 'GSI1',
            pk: k.shelterRequestsPartition(principal.orgId),
          })
        : []
      : await deps.db.queryAll({ index: 'GSI2', pk: k.PARTITION.allRequests });

  const requests: DomainRequest[] = requestRows.map(rowToRequest);
  const perRequest = await Promise.all(
    requests.map((r) => deps.db.queryAll({ index: 'GSI2', pk: k.requestClaimsPartition(r.reqId) })),
  );
  return perRequest.flat().map(rowToClaim);
}

async function nextBestFor(
  deps: AppDeps,
  userId: string,
  exclude: { requestId: string; centreId: string },
) {
  try {
    const row = await deps.db.get(k.userKey(userId));
    const user = row ? rowToUser(row) : undefined;
    const location =
      user?.lat !== undefined && user?.lng !== undefined
        ? { lat: user.lat, lng: user.lng }
        : undefined;

    return await findNextBestTask(
      { db: deps.db, clock: deps.clock },
      { exclude, ...(location ? { volunteerLocation: location } : {}) },
    );
  } catch {
    // nextBest is a courtesy. Never let it turn a clean 409 into a 500.
    return null;
  }
}
