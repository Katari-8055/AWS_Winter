/**
 * Admin surface: network stock, delivery history, run a job now, force a cold
 * snap, verify an org, reset the demo.
 *
 * Every route here is admin-only. The job trigger exists because a judge should
 * be able to watch an expiry happen rather than wait a minute for cron, and
 * because a test needs to run a job without starting a timer.
 */

import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppDeps } from '../deps.js';
import { requireRole } from '../plugins/auth.js';
import { sendError } from '../errors.js';
import { findJob, JOB_NAMES, JOBS } from '../../core/jobs/index.js';
import { jobDepsFrom } from '../jobs.js';
import * as k from '../../core/keys.js';
import { areaWeatherToRow, orgToRow, rowToOrg } from '../../core/rows.js';
import { coldBoostFor, reasonFor } from '../../core/jobs/index.js';
import { idSchema } from '../../core/schemas.js';
import { readSeededUserIds, resetDemoData } from '../../core/seed.js';
import { deliveryHistory, stockOverview } from '../../core/admin-views.js';

const overrideSchema = z.object({
  area: z
    .string()
    .min(1)
    .max(60)
    .refine((v) => !v.includes('#'), 'area must not contain "#"'),
  /** Wide enough for anywhere on Earth, narrow enough to reject a typo'd 400. */
  tempC: z.number().min(-90).max(60),
});

const verifySchema = z.object({
  verified: z.boolean().default(true),
});

export async function adminRoutes(app: FastifyInstance, deps: AppDeps): Promise<void> {
  /** What is schedulable, so the UI does not hardcode a list that can drift. */
  app.get(
    '/admin/jobs',
    { preHandler: [app.authenticate, requireRole('admin')] },
    async (_request, reply) =>
      reply.send({
        jobs: JOBS.map((j) => ({ name: j.name, cron: j.cron, description: j.description })),
        enabled: deps.jobsEnabled,
      }),
  );

  /** Every centre's stock and the network total. Proof Lab stock is left out. */
  app.get(
    '/admin/stock',
    { preHandler: [app.authenticate, requireRole('admin')] },
    async (_request, reply) => reply.send({ ...(await stockOverview(deps.db)), sampleData: true }),
  );

  /** Every claim as a delivery row: from, to, who, status and when. */
  app.get(
    '/admin/deliveries',
    { preHandler: [app.authenticate, requireRole('admin')] },
    async (_request, reply) =>
      reply.send({ deliveries: await deliveryHistory(deps.db), sampleData: true }),
  );

  app.post<{ Params: { name: string } }>(
    '/admin/jobs/:name/run',
    { preHandler: [app.authenticate, requireRole('admin')] },
    async (request, reply) => {
      const job = findJob(request.params.name);
      if (!job) {
        return reply.code(404).send({
          error: 'JOB_NOT_FOUND',
          message: `No such job. Known jobs: ${JOB_NAMES.join(', ')}.`,
          jobs: JOB_NAMES,
        });
      }

      const startedAt = deps.clock.now();
      try {
        const summary = await job.run(jobDepsFrom(deps));
        return reply.send({
          ...summary,
          ranAt: deps.clock.nowIso(),
          durationMs: Date.now() - startedAt,
        });
      } catch (err) {
        // A manually triggered job reports its failure to the person who pressed
        // the button, rather than disappearing into a log.
        request.log.error({ err, job: job.name }, 'manual job run failed');
        return sendError(reply, err);
      }
    },
  );

  /**
   * Force a temperature for an area, then rewrite that area's row immediately so
   * the board reorders on the next poll instead of at the next half hour.
   */
  app.post(
    '/admin/weather/override',
    { preHandler: [app.authenticate, requireRole('admin')] },
    async (request, reply) => {
      const parsed = overrideSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({
          error: 'INVALID_INPUT',
          message: 'area and tempC are required; tempC must be a number in Celsius.',
          issues: parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
        });
      }

      const { area, tempC } = parsed.data;
      // S6: the override is stored in DynamoDB, so every API instance and the
      // weather job's Lambda see it until it expires.
      const held = deps.setWeatherOverride
        ? ((await deps.setWeatherOverride(area, tempC)) ?? undefined)
        : undefined;

      const coldBoost = coldBoostFor(tempC);
      const row = {
        area,
        coldBoost,
        reason: reasonFor(tempC, coldBoost),
        tempC,
        updatedAt: deps.clock.nowIso(),
      };
      await deps.db.put(areaWeatherToRow(row));

      return reply.send({
        area: row,
        applied: deps.setWeatherOverride !== undefined,
        ...(held ? { expiresAt: held.expiresAt } : {}),
        note: held
          ? `Override held until ${held.expiresAt}, then live readings take over again.`
          : deps.setWeatherOverride
            ? 'Override held until the next restart.'
            : 'No override store: the next scheduled run will overwrite this.',
      });
    },
  );

  app.patch<{ Params: { id: string } }>(
    '/orgs/:id/verify',
    { preHandler: [app.authenticate, requireRole('admin')] },
    async (request, reply) => {
      const id = idSchema.safeParse(request.params.id);
      if (!id.success) {
        return reply.code(400).send({ error: 'INVALID_INPUT', message: 'Invalid org id.' });
      }
      const parsed = verifySchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        return reply
          .code(400)
          .send({ error: 'INVALID_INPUT', message: 'verified must be true or false.' });
      }

      const row = await deps.db.get(k.orgKey(id.data));
      if (!row) {
        return reply.code(404).send({ error: 'ORG_NOT_FOUND', message: 'No such organisation.' });
      }

      const org = rowToOrg(row);
      // Rewrite through orgToRow so the GSI2 keys are rebuilt rather than left
      // behind by a partial update.
      await deps.db.put(orgToRow({ ...org, verified: parsed.data.verified }));

      return reply.send({ org: { ...org, verified: parsed.data.verified } });
    },
  );

  /**
   * Back to a known-good demo, Proof Lab fixtures included.
   *
   * Gated twice: admin role AND an explicit ALLOW_DEMO_RESET. Without the flag it
   * answers 404 rather than 403, the same way /auth/demo-login hides itself on
   * AWS — an endpoint that can delete every row should not advertise that it
   * exists in an environment where it is turned off.
   */
  app.post(
    '/admin/reset-demo',
    { preHandler: [app.authenticate, requireRole('admin')] },
    async (request, reply) => {
      if (!deps.allowDemoReset) {
        return reply.code(404).send({ error: 'NOT_FOUND', message: 'Not found.' });
      }

      // Same ids back (P8-2): on AWS they are the Cognito subs of the demo users.
      const userIds = await readSeededUserIds(deps.db);
      const summary = await resetDemoData(deps.db, { now: deps.clock.nowIso(), userIds });
      request.log.warn({ rows: summary.rows }, 'demo data reset by admin');

      return reply.send({
        reset: true,
        rows: summary.rows,
        byEntity: summary.byEntity,
        includesLabData: true,
        at: deps.clock.nowIso(),
      });
    },
  );
}
