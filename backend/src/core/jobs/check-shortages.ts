/**
 * Tell somebody when an urgent request is going unanswered.
 *
 * A CRITICAL or HIGH request with `remaining > 0` that has been sitting for
 * longer than SHORTAGE_WAIT_MINUTES gets one alert, to the admins and to the
 * shelter that raised it.
 *
 * ONCE ONLY, and that is enforced by the database rather than by bookkeeping:
 * `shortageAlertedAt` is written with attribute_not_exists, so two sweeps
 * overlapping — or an admin pressing the manual trigger during a scheduled run —
 * still produces exactly one alert. The notification is sent only after that
 * write succeeds, which is the right way round: a duplicate row is invisible,
 * a duplicate 3 a.m. alert is not.
 */

import { ConditionFailedError, TransactionConflictError } from '../../ports/db.js';
import type { OutboundNotification } from '../../ports/notifier.js';
import { writeActivity } from '../activity.js';
import { idsOf, usersOfOrg, usersWithRole } from '../audience.js';
import * as k from '../keys.js';
import { rowToCatalogItem, rowToOrg, rowToRequest } from '../rows.js';
import { countOf } from '../text.js';
import type { Request, Urgency } from '../types.js';
import type { JobDeps, JobSummary } from './types.js';

export const CHECK_SHORTAGES = 'checkShortages';
/** Every 15 minutes. */
export const CHECK_SHORTAGES_CRON = '*/15 * * * *';

/** Only the two urgencies worth waking somebody for. */
const ALERTABLE: readonly Urgency[] = ['CRITICAL', 'HIGH'];

export async function checkShortages(deps: JobDeps): Promise<JobSummary> {
  const nowMs = deps.clock.now();
  const cutoffMs = nowMs - deps.shortageWaitMinutes * 60_000;

  const rows = await deps.db.queryAll({ index: 'GSI2', pk: k.PARTITION.allRequests });
  const candidates = rows.map(rowToRequest).filter((r) => isAlertable(r, cutoffMs));

  let changed = 0;
  const skipped: string[] = [];

  for (const request of candidates) {
    const alerted = await alertOnce(deps, request);
    if (alerted) changed += 1;
    else skipped.push(`${request.reqId}:already-alerted`);
  }

  deps.metrics.count('ShortagesAlerted', changed);

  return {
    job: CHECK_SHORTAGES,
    examined: candidates.length,
    changed,
    ...(skipped.length > 0 ? { skipped } : {}),
  };
}

function isAlertable(request: Request, cutoffMs: number): boolean {
  if (request.cancelledAt) return false;
  if (request.shortageAlertedAt) return false;
  if (request.remaining <= 0) return false;
  if (!ALERTABLE.includes(request.urgency)) return false;

  const createdMs = new Date(request.createdAt).getTime();
  if (Number.isNaN(createdMs)) return false;
  return createdMs <= cutoffMs;
}

/** Returns true if THIS call was the one that claimed the alert. */
async function alertOnce(deps: JobDeps, request: Request): Promise<boolean> {
  const alertedAt = deps.clock.nowIso();

  try {
    await deps.db.update(
      k.requestKey(request.reqId),
      { set: { shortageAlertedAt: alertedAt } },
      {
        op: 'and',
        conditions: [
          // The whole once-only guarantee, in one line.
          { op: 'attributeNotExists', path: 'shortageAlertedAt' },
          { op: 'attributeNotExists', path: 'cancelledAt' },
          // Do not alert about a shortage that someone covered a moment ago.
          { op: 'gt', path: 'remaining', value: 0 },
        ],
      },
    );
  } catch (err) {
    if (err instanceof ConditionFailedError || err instanceof TransactionConflictError) {
      return false;
    }
    throw err;
  }

  const { shelterName, itemName } = await describe(deps, request);
  const message = `${request.urgency}: ${shelterName} still needs ${countOf(request.remaining, itemName)} for ${request.peopleCount} people. Nobody has claimed them.`;

  const [admins, shelterStaff] = await Promise.all([
    usersWithRole(deps.db, 'admin'),
    usersOfOrg(deps.db, 'shelter', request.shelterId),
  ]);

  const notifications: OutboundNotification[] = [
    // Admins get the email hook: this is the alert that is supposed to leave the
    // building. On AWS the same flag routes it to the SNS email topic.
    ...idsOf(admins).map((userId) => ({
      userId,
      kind: 'SHORTAGE' as const,
      message,
      email: true,
    })),
    ...idsOf(shelterStaff).map((userId) => ({
      userId,
      kind: 'SHORTAGE' as const,
      message: `Your ${request.urgency} request is still short by ${countOf(request.remaining, itemName)}. We have alerted the coordinators.`,
    })),
  ];

  await deps.notifier.sendMany(notifications);

  await writeActivity(
    deps,
    `Shortage alert: ${shelterName} is still short of ${countOf(request.remaining, itemName)}.`,
    'SHORTAGE',
    request.lab === true,
  );

  deps.log?.(`${CHECK_SHORTAGES}: alerted ${notifications.length} people about ${request.reqId}`);

  return true;
}

async function describe(
  deps: JobDeps,
  request: Request,
): Promise<{ shelterName: string; itemName: string }> {
  const rows = await deps.db.batchGet([
    k.orgKey(request.shelterId),
    k.catalogItemKey(request.itemId),
  ]);

  let shelterName = request.shelterId;
  let itemName = request.itemId;
  for (const row of rows) {
    const entity = (row as { entity?: string }).entity;
    if (entity === 'ORG') shelterName = rowToOrg(row).name;
    else if (entity === 'ITEM') itemName = rowToCatalogItem(row).nameEn.toLowerCase();
  }
  return { shelterName, itemName };
}
