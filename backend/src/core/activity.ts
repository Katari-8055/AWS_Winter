/**
 * The public activity feed row, written by several flows (claim, trim, delivery).
 *
 * Shared so every writer uses the same TTL and the same id source, and so the
 * feed cannot drift into two half-identical implementations.
 */

import type { Clock } from '../ports/clock.js';
import type { Db } from '../ports/db.js';
import type { IdGen } from '../ports/id-gen.js';
import { activityToRow } from './rows.js';
import type { ActivityType } from './types.js';

export const ACTIVITY_TTL_SECONDS = 7 * 24 * 60 * 60;

export interface ActivityDeps {
  db: Db;
  clock: Clock;
  idGen: IdGen;
}

/**
 * Best-effort: the feed is a demo flourish, never the source of truth. It is
 * written AFTER the transaction it describes, so a failure here must not undo
 * work that actually happened.
 */
export async function writeActivity(
  deps: ActivityDeps,
  text: string,
  type: ActivityType,
  lab = false,
): Promise<void> {
  const ts = deps.clock.nowIso();
  await deps.db.put(
    activityToRow({
      activityId: deps.idGen.next(),
      text,
      type,
      ts,
      ttl: Math.floor(deps.clock.now() / 1000) + ACTIVITY_TTL_SECONDS,
      ...(lab ? { lab: true } : {}),
    }),
  );
}
