import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppDeps } from '../deps.js';
import { principalOf, requireRole } from '../plugins/auth.js';
import { computeTaskBoard } from '../../core/task-board.js';
// Query-string values arrive as strings, so these coerce before range-checking.
// Using the plain lat/lng schemas here silently rejected every override.
import * as k from '../../core/keys.js';
import { rowToUser } from '../../core/rows.js';

const querySchema = z
  .object({
    lat: z.coerce.number().min(-90).max(90).optional(),
    lng: z.coerce.number().min(-180).max(180).optional(),
    limit: z.coerce.number().int().positive().max(200).optional(),
  })
  .refine((q) => (q.lat === undefined) === (q.lng === undefined), {
    message: 'Provide both lat and lng, or neither',
  });

export async function taskRoutes(app: FastifyInstance, deps: AppDeps): Promise<void> {
  app.get(
    '/tasks',
    { preHandler: [app.authenticate, requireRole('volunteer')] },
    async (request, reply) => {
      const parsed = querySchema.safeParse(request.query);
      if (!parsed.success) {
        return reply.code(400).send({
          error: 'INVALID_INPUT',
          message: 'lat/lng must be valid coordinates.',
        });
      }

      const principal = principalOf(request);

      // Location: explicit query params win, otherwise the stored profile.
      let location: { lat: number; lng: number } | undefined;
      if (parsed.data.lat !== undefined && parsed.data.lng !== undefined) {
        location = { lat: parsed.data.lat, lng: parsed.data.lng };
      } else {
        const row = await deps.db.get(k.userKey(principal.userId));
        if (row) {
          const user = rowToUser(row);
          if (user.lat !== undefined && user.lng !== undefined) {
            location = { lat: user.lat, lng: user.lng };
          }
        }
      }

      const tasks = await computeTaskBoard(
        { db: deps.db, clock: deps.clock },
        {
          ...(location ? { volunteerLocation: location } : {}),
          ...(parsed.data.limit ? { limit: parsed.data.limit } : {}),
        },
      );

      return reply.send({ tasks, count: tasks.length, sampleData: true });
    },
  );
}
