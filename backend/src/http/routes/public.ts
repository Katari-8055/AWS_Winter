/**
 * The read-only dashboard surface: KPIs, the activity feed and the map.
 *
 * Authenticated, like every other read route in the app, but open to any role —
 * a volunteer, a centre and a shelter all see the same figures. Proof Lab rows
 * are visible to an admin only (AGENTS.md rule 13).
 */

import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppDeps } from '../deps.js';
import { principalOf } from '../plugins/auth.js';
import * as k from '../../core/keys.js';
import { rowToActivity, rowToCatalogItem, rowToOrg } from '../../core/rows.js';
import { computeStats } from '../../core/stats.js';

const activityQuery = z.object({
  limit: z.coerce.number().int().positive().max(200).default(25),
});

const orgsQuery = z.object({
  type: z.enum(['centre', 'shelter']).optional(),
});

export async function publicRoutes(app: FastifyInstance, deps: AppDeps): Promise<void> {
  app.get('/stats', { preHandler: [app.authenticate] }, async (_request, reply) => {
    const stats = await computeStats(deps.db);
    return reply.send({
      ...stats,
      weatherMode: deps.weather.mode,
      generatedAt: deps.clock.nowIso(),
      sampleData: true,
    });
  });

  app.get('/activity', { preHandler: [app.authenticate] }, async (request, reply) => {
    const parsed = activityQuery.safeParse(request.query);
    if (!parsed.success) {
      return reply
        .code(400)
        .send({ error: 'INVALID_INPUT', message: 'limit must be a positive integer.' });
    }
    const principal = principalOf(request);

    /*
     * Over-fetch, then filter. Lab rows are dropped for everyone but an admin,
     * and filtering after the limit would hand a non-admin a short page whenever
     * the Proof Lab had been busy.
     */
    const wanted = parsed.data.limit;
    const rows = await deps.db.queryAll({
      pk: k.PARTITION.activity,
      ascending: false,
      limit: principal.role === 'admin' ? wanted : wanted * 2 + 10,
    });

    const all = rows.map(rowToActivity);
    const visible = principal.role === 'admin' ? all : all.filter((a) => a.lab !== true);

    return reply.send({ activity: visible.slice(0, wanted), sampleData: true });
  });

  /**
   * The item catalogue, with both names (AGENTS.md: item names come from the
   * catalog). The frontend mirrored this list in a constant until now, which
   * meant the Hindi names lived in two places and could drift. One query of the
   * CATALOG partition; items change about once a year, so the client caches it.
   */
  app.get('/catalog', { preHandler: [app.authenticate] }, async (_request, reply) => {
    const rows = await deps.db.queryAll({ pk: k.PARTITION.catalog });
    const items = rows.map(rowToCatalogItem).sort((a, b) => a.itemId.localeCompare(b.itemId));
    return reply.send({ items, sampleData: true });
  });

  app.get('/orgs', { preHandler: [app.authenticate] }, async (request, reply) => {
    const parsed = orgsQuery.safeParse(request.query);
    if (!parsed.success) {
      return reply
        .code(400)
        .send({ error: 'INVALID_INPUT', message: 'type must be centre or shelter.' });
    }
    const principal = principalOf(request);

    const types = parsed.data.type ? [parsed.data.type] : (['centre', 'shelter'] as const);
    const lists = await Promise.all(
      types.map((type) => deps.db.queryAll({ index: 'GSI2', pk: k.orgsOfTypePartition(type) })),
    );

    const orgs = lists.flat().map(rowToOrg);
    // The map must not show Proof Lab pins to a judge clicking around (rule 13).
    const visible = principal.role === 'admin' ? orgs : orgs.filter((o) => o.lab !== true);

    return reply.send({ orgs: visible, sampleData: true });
  });
}
