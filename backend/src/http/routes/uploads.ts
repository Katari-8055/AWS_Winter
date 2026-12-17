/**
 * Proof photo upload URLs (Phase 3 section C).
 *
 * The volunteer who owns an IN_TRANSIT claim asks for a URL, PUTs the photo
 * straight at storage, then sends the key back with the DELIVERED transition.
 * The key embeds the claim id, so a photo cannot be moved between deliveries.
 */

import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppDeps } from '../deps.js';
import { principalOf, requireRole } from '../plugins/auth.js';
import { sendError } from '../errors.js';
import { DomainError } from '../../core/errors.js';
import { buildProofKey, isProofContentType } from '../../core/proof.js';
import { idSchema } from '../../core/schemas.js';
import * as k from '../../core/keys.js';
import { rowToClaim } from '../../core/rows.js';

const bodySchema = z.object({
  claimId: idSchema,
  contentType: z.string().min(1).max(100),
});

export async function uploadRoutes(app: FastifyInstance, deps: AppDeps): Promise<void> {
  app.post(
    '/uploads/proof-url',
    { preHandler: [app.authenticate, requireRole('volunteer', 'admin')] },
    async (request, reply) => {
      const parsed = bodySchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({
          error: 'INVALID_INPUT',
          message: 'claimId and contentType are required.',
          issues: parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
        });
      }

      const { claimId, contentType } = parsed.data;
      if (!isProofContentType(contentType)) {
        return reply.code(400).send({
          error: 'INVALID_INPUT',
          message: 'A proof photo must be a JPEG or a PNG.',
          contentType,
        });
      }

      const principal = principalOf(request);

      try {
        const row = await deps.db.get(k.claimKey(claimId));
        // Someone else's claim is indistinguishable from one that does not exist.
        if (!row) {
          throw new DomainError('CLAIM_NOT_FOUND', 'No such claim.', { claimId });
        }
        const claim = rowToClaim(row);
        if (principal.role !== 'admin' && claim.volunteerId !== principal.userId) {
          throw new DomainError('CLAIM_NOT_FOUND', 'No such claim.', { claimId });
        }

        if (claim.status !== 'IN_TRANSIT') {
          throw new DomainError(
            'INVALID_TRANSITION',
            `A proof photo can only be uploaded while a delivery is in transit; this one is ${claim.status}.`,
            { claimId, status: claim.status },
          );
        }

        const key = buildProofKey(claimId, deps.idGen.next(), contentType);
        const target = await deps.storage.createUploadUrl(
          key,
          contentType,
          deps.uploadUrlTtlSeconds,
        );

        return reply.code(201).send({
          url: target.url,
          key: target.key,
          expiresAt: target.expiresAt,
          contentType,
          method: 'PUT',
        });
      } catch (err) {
        return sendError(reply, err);
      }
    },
  );
}
