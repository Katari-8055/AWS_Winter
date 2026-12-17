/**
 * The public KPI figures (Phase 4 item 5).
 *
 * Two of these are stored counters bumped with ADD inside the transactions that
 * earn them (AGENTS.md rule 10: no read-then-write). The other two are COMPUTED
 * ON READ, because they are questions about the current state of requests, and a
 * stored copy would be one more thing to keep in step with reality.
 *
 * Proof Lab rows are excluded from everything here (rule 13).
 */

import type { Db } from '../ports/db.js';
import * as k from './keys.js';
import { deriveRequestStatus } from './request-status.js';
import { rowToRequest, rowToStats } from './rows.js';
import type { Request, Stats } from './types.js';

export interface PublicStats {
  /** Stored. Bumped when a shelter confirms receipt. */
  itemsDelivered: number;
  /** Stored. Bumped when a claim loses a race, which is the point of the demo. */
  conflictsPrevented: number;
  /** Computed: CRITICAL requests still short of what they need. */
  openCritical: number;
  /** Computed: people covered by requests that are fully Completed. */
  peopleHelped: number;
  /** Computed: for the dashboard's sense of scale. */
  openRequests: number;
}

export function isCountable(request: Request): boolean {
  return request.lab !== true;
}

/** CRITICAL, not cancelled, still short. */
export function isOpenCritical(request: Request): boolean {
  return !request.cancelledAt && request.urgency === 'CRITICAL' && request.remaining > 0;
}

/**
 * Only Completed counts (confirmedQty === qtyNeeded). Covered is not enough:
 * "covered" means somebody promised, and a promise has not warmed anybody.
 *
 * Known limitation, accepted for a demo KPI: a shelter with three completed
 * requests contributes its peopleCount three times. Deduplicating by shelter
 * would under-count a genuinely larger second intake, and neither answer is
 * right without a headcount we do not have.
 */
export function peopleHelpedBy(requests: readonly Request[]): number {
  return requests
    .filter((r) => isCountable(r) && deriveRequestStatus(r) === 'Completed')
    .reduce((total, r) => total + r.peopleCount, 0);
}

export async function computeStats(db: Db): Promise<PublicStats> {
  const [statsRow, requestRows] = await Promise.all([
    db.get(k.statsKey()),
    db.queryAll({ index: 'GSI2', pk: k.PARTITION.allRequests }),
  ]);

  const stored: Stats = statsRow
    ? rowToStats(statsRow)
    : { conflictsPrevented: 0, itemsDelivered: 0 };

  const requests = requestRows.map(rowToRequest).filter(isCountable);

  return {
    itemsDelivered: stored.itemsDelivered,
    conflictsPrevented: stored.conflictsPrevented,
    openCritical: requests.filter(isOpenCritical).length,
    peopleHelped: peopleHelpedBy(requests),
    openRequests: requests.filter((r) => !r.cancelledAt && r.remaining > 0).length,
  };
}
