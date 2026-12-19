/**
 * The Proof Lab's own routes.
 *
 * Open to an ADMIN and a VOLUNTEER. The Proof Lab demonstrates the no-double-
 * booking guarantee, and a volunteer is the person that guarantee protects, so
 * they must be able to run it themselves - reset included, or they get exactly
 * one run and then a dead button.
 *
 * Widening the role was a deliberate decision, and the blast radius is the
 * reason it is safe: neither route takes a body, a parameter or a query. They
 * address the seeded lab fixtures by constant - `centre-lab` and
 * `req-lab-blanket` - so there is no input a caller could steer at real data.
 * Resetting the whole table is a different matter and stays admin-only behind
 * ALLOW_DEMO_RESET.
 */

import type { FastifyInstance } from 'fastify';
import type { AppDeps } from '../deps.js';
import { requireRole } from '../plugins/auth.js';
import { sendError } from '../errors.js';
import * as k from '../../core/keys.js';
import { rowToRequest, rowToStock } from '../../core/rows.js';
import { LAB_CENTRE, LAB_REQUEST } from '../../core/seed.js';
import { findLabVolunteerId, labBurst, resetLab } from '../../core/lab.js';
import { DomainError } from '../../core/errors.js';

export async function labRoutes(app: FastifyInstance, deps: AppDeps): Promise<void> {
  /** Put the lab back to 10 blankets and an open request. */
  app.post(
    '/lab/reset',
    { preHandler: [app.authenticate, requireRole('admin', 'volunteer')] },
    async (request, reply) => {
      try {
        const summary = await resetLab(deps.db, deps.clock);
        request.log.info({ claimsCleared: summary.claimsCleared }, 'proof lab reset');
        return reply.send({ ...summary, lab: true, sampleData: true });
      } catch (err) {
        return sendError(reply, err);
      }
    },
  );

  /**
   * What the lab holds right now.
   *
   * The Proof Lab shows the stock left after a burst, and reading it through
   * /centre/stock would need a centre or admin token. This exposes the lab
   * fixtures only - never a real centre's levels.
   */
  app.get(
    '/lab/state',
    { preHandler: [app.authenticate, requireRole('admin', 'volunteer')] },
    async (_request, reply) => {
      const [stockRows, requestRow] = await Promise.all([
        deps.db.queryAll({
          pk: k.orgKey(LAB_CENTRE.orgId).PK,
          sk: { op: 'beginsWith', value: k.stockPrefix },
        }),
        deps.db.get(k.requestKey(LAB_REQUEST.reqId)),
      ]);

      return reply.send({
        centreId: LAB_CENTRE.orgId,
        stock: stockRows.map(rowToStock),
        request: requestRow ? rowToRequest(requestRow) : null,
        lab: true,
        sampleData: true,
      });
    },
  );

  /**
   * Phase 8 fallback: the burst, server-side (POST /admin/lab/burst).
   *
   * Admin and volunteer (Phase 9: the Proof Lab page uses it on AWS, so a judge
   * never sees Lambda-throttling 503s; same callers as /lab/reset), no input.
   * Fires the 20 Proof Lab claims inside this one process
   * with Promise.all, through the unchanged createClaim, AS THE LAB VOLUNTEER
   * (found by its lab flag; on AWS the `lab-runner` Cognito user). Use it when
   * the account's Lambda concurrency quota is too low for the browser burst.
   */
  app.post(
    '/admin/lab/burst',
    { preHandler: [app.authenticate, requireRole('admin', 'volunteer')] },
    async (request, reply) => {
      try {
        const volunteerId = await findLabVolunteerId(deps.db);
        if (!volunteerId) {
          throw new DomainError(
            'LAB_NOT_SEEDED',
            'The Proof Lab volunteer is not in the table. Run the seed first.',
          );
        }
        const result = await labBurst(
          {
            db: deps.db,
            clock: deps.clock,
            idGen: deps.idGen,
            metrics: deps.metrics,
            claimTtlSeconds: deps.claimTtlSeconds,
          },
          { volunteerId, newId: () => deps.idGen.next() },
        );
        request.log.info(
          { successes: result.successes, conflicts: result.conflicts, errors: result.errors },
          'proof lab burst',
        );
        return reply.send({ ...result, volunteerId, lab: true, sampleData: true });
      } catch (err) {
        return sendError(reply, err);
      }
    },
  );
}
