import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppDeps } from '../deps.js';
import { assertOwnNamedOrg, principalOf, requireOwnOrgId, requireRole } from '../plugins/auth.js';
import { idSchema } from '../../core/schemas.js';
import { sendError } from '../errors.js';
import * as k from '../../core/keys.js';
import { rowToLedgerRow, rowToStock } from '../../core/rows.js';
import { adjustStock } from '../../core/stock.js';

/** Exactly one of delta / setTo. `delta` donates or adjusts; `setTo` corrects a count. */
const stockBodySchema = z
  .object({
    itemId: idSchema,
    centreId: idSchema.optional(),
    delta: z.number().int().optional(),
    setTo: z.number().int().min(0).optional(),
  })
  .refine((b) => (b.delta === undefined) !== (b.setTo === undefined), {
    message: 'Provide exactly one of delta or setTo',
  });

export async function centreRoutes(app: FastifyInstance, deps: AppDeps): Promise<void> {
  app.post(
    '/centre/stock',
    { preHandler: [app.authenticate, requireRole('centre', 'admin')] },
    async (request, reply) => {
      const parsed = stockBodySchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({
          error: 'INVALID_INPUT',
          message: 'itemId plus exactly one of delta or setTo is required.',
          issues: parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
        });
      }

      const principal = principalOf(request);
      // An admin may name a centre; a centre user may not name someone else's.
      const centreId = parsed.data.centreId ?? requireOwnOrgId(principal);

      try {
        assertOwnNamedOrg(principal, centreId, 'centre');
      } catch (err) {
        return sendError(reply, err);
      }

      const itemRow = await deps.db.get(k.catalogItemKey(parsed.data.itemId));
      if (!itemRow) {
        return reply
          .code(404)
          .send({ error: 'ITEM_NOT_FOUND', message: 'No such item in the catalog.' });
      }

      try {
        const result = await adjustStock(
          { db: deps.db, clock: deps.clock, idGen: deps.idGen },
          {
            centreId,
            itemId: parsed.data.itemId,
            ...(parsed.data.delta !== undefined ? { delta: parsed.data.delta } : {}),
            ...(parsed.data.setTo !== undefined ? { setTo: parsed.data.setTo } : {}),
          },
        );

        return reply.code(200).send({
          stock: result.stock,
          deltaAvailable: result.deltaAvailable,
        });
      } catch (err) {
        return sendError(reply, err);
      }
    },
  );

  app.get(
    '/centre/stock',
    { preHandler: [app.authenticate, requireRole('centre', 'admin')] },
    async (request, reply) => {
      const principal = principalOf(request);
      const query = z.object({ centreId: idSchema.optional() }).safeParse(request.query);
      const centreId = (query.success ? query.data.centreId : undefined) ?? principal.orgId;

      if (!centreId) {
        return reply
          .code(400)
          .send({ error: 'INVALID_INPUT', message: 'centreId is required for this account.' });
      }
      try {
        assertOwnNamedOrg(principal, centreId, 'centre');
      } catch (err) {
        return sendError(reply, err);
      }

      const rows = await deps.db.queryAll({
        pk: k.orgKey(centreId).PK,
        sk: { op: 'beginsWith', value: k.stockPrefix },
      });
      return reply.send({ centreId, stock: rows.map(rowToStock), sampleData: true });
    },
  );

  app.get(
    '/centre/ledger',
    { preHandler: [app.authenticate, requireRole('centre', 'admin')] },
    async (request, reply) => {
      const principal = principalOf(request);
      const query = z
        .object({
          centreId: idSchema.optional(),
          limit: z.coerce.number().int().positive().max(500).default(100),
        })
        .safeParse(request.query);

      if (!query.success) {
        return reply.code(400).send({ error: 'INVALID_INPUT', message: 'Invalid query.' });
      }
      const centreId = query.data.centreId ?? principal.orgId;
      if (!centreId) {
        return reply
          .code(400)
          .send({ error: 'INVALID_INPUT', message: 'centreId is required for this account.' });
      }
      try {
        assertOwnNamedOrg(principal, centreId, 'centre');
      } catch (err) {
        return sendError(reply, err);
      }

      const rows = await deps.db.queryAll({
        pk: k.orgKey(centreId).PK,
        sk: { op: 'beginsWith', value: k.ledgerPrefix },
        ascending: false,
        limit: query.data.limit,
      });

      // No stored balance (AGENTS.md rule 10): the running total is computed on read.
      const entries = rows.map(rowToLedgerRow);
      let balance = 0;
      const withBalance = [...entries]
        .reverse()
        .map((entry) => {
          balance += entry.deltaAvailable;
          return { ...entry, runningAvailable: balance };
        })
        .reverse();

      return reply.send({ centreId, ledger: withBalance, sampleData: true });
    },
  );
}
