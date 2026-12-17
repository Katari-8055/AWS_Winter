/**
 * In-app notifications: what the UI polls every 5 seconds.
 *
 * "Event-driven alerts" with polling (AGENTS.md rule 12) — never "real-time".
 * A user only ever sees their own: the partition key IS the user id from the
 * verified token, so there is no filter to forget and no id to tamper with.
 */

import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppDeps } from '../deps.js';
import { principalOf } from '../plugins/auth.js';
import * as k from '../../core/keys.js';
import { rowToNotification } from '../../core/rows.js';
import type { Notification } from '../../core/types.js';

const querySchema = z.object({
  limit: z.coerce.number().int().positive().max(200).default(50),
  /** `unread=true` is what the badge counter asks for. */
  unread: z.stringbool().default(false),
});

const readSchema = z.object({
  /** Specific notifications, or omit to mark everything read. */
  ids: z.array(z.string().min(1).max(128)).max(200).optional(),
});

export async function notificationRoutes(app: FastifyInstance, deps: AppDeps): Promise<void> {
  app.get('/notifications', { preHandler: [app.authenticate] }, async (request, reply) => {
    const parsed = querySchema.safeParse(request.query);
    if (!parsed.success) {
      return reply
        .code(400)
        .send({ error: 'INVALID_INPUT', message: 'limit must be a positive integer.' });
    }

    const principal = principalOf(request);
    const rows = await deps.db.queryAll({
      pk: k.userKey(principal.userId).PK,
      sk: { op: 'beginsWith', value: k.notifPrefix },
      ascending: false, // newest first
      limit: parsed.data.limit,
    });

    const all = rows.map(rowToNotification);
    const notifications = parsed.data.unread ? all.filter((n) => !n.read) : all;

    return reply.send({
      notifications,
      unreadCount: all.filter((n) => !n.read).length,
      sampleData: true,
    });
  });

  app.post('/notifications/read', { preHandler: [app.authenticate] }, async (request, reply) => {
    const parsed = readSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      return reply
        .code(400)
        .send({ error: 'INVALID_INPUT', message: 'ids must be an array of notification ids.' });
    }

    const principal = principalOf(request);

    /*
     * A notification's sort key is NOTIF#<ts>#<notifId>, so the id alone is not
     * a key. Rather than make the client echo an opaque sort key back, read the
     * user's own partition and resolve ids to rows here. It also means an id
     * from someone else's inbox simply is not found.
     */
    const rows = await deps.db.queryAll({
      pk: k.userKey(principal.userId).PK,
      sk: { op: 'beginsWith', value: k.notifPrefix },
    });
    const owned = rows.map(rowToNotification);

    const wanted = parsed.data.ids;
    const target: Notification[] = (
      wanted ? owned.filter((n) => wanted.includes(n.notifId)) : owned
    ).filter((n) => !n.read);

    for (const n of target) {
      await deps.db.update(k.notifKey(n.userId, n.ts, n.notifId), { set: { read: true } });
    }

    return reply.send({
      marked: target.length,
      unreadCount: owned.filter((n) => !n.read).length - target.length,
    });
  });
}
