/**
 * Expire claims nobody acted on (AGENTS.md rules 6 and 7).
 *
 * The sweep is ONE query, not a scan, because GSI3 only carries claims that are
 * still CLAIMED: `GSI3PK = OPEN_CLAIM, GSI3SK <= <now>#`. That sparseness is the
 * whole reason the job is cheap, and it is also why every transition out of
 * CLAIMED must remove those keys (see docs/DATA_MODEL.md).
 *
 * EXPIRED is reachable only from CLAIMED, so a claim the centre has already
 * handed over cannot be expired out from under a volunteer who is mid-delivery.
 * That is enforced by the transaction's condition, not by the order of the
 * query: the expiry sweep and a centre pressing "picked up" can land in the same
 * millisecond, and exactly one of them wins.
 */

import { ConditionFailedError, TransactionConflictError, type TransactOp } from '../../ports/db.js';
import { writeActivity } from '../activity.js';
import * as k from '../keys.js';
import { ledgerRowToRow, rowToCatalogItem, rowToClaim, rowToRequest } from '../rows.js';
import { countOf } from '../text.js';
import type { Claim } from '../types.js';
import type { JobDeps, JobSummary } from './types.js';

export const EXPIRE_CLAIMS = 'expireClaims';
/** Every minute: a claim held past its TTL is stock nobody can use. */
export const EXPIRE_CLAIMS_CRON = '* * * * *';

export interface ExpireClaimsOptions {
  /** Safety valve so one sweep cannot run forever on a bad day. */
  limit?: number;
}

const DEFAULT_LIMIT = 100;

/**
 * The sort key is `<expiresAt>#<claimId>`, so the upper bound has to be
 * `<now>#` + the highest character, or a claim expiring exactly now would be
 * missed: "2026-01-01T00:00:00.000Z#abc" sorts after "2026-01-01T00:00:00.000Z".
 */
function dueUpperBound(nowIso: string): string {
  return `${nowIso}${k.DELIM}\uffff`;
}

export async function expireClaims(
  deps: JobDeps,
  options: ExpireClaimsOptions = {},
): Promise<JobSummary> {
  const nowIso = deps.clock.nowIso();
  const limit = options.limit ?? DEFAULT_LIMIT;

  const rows = await deps.db.queryAll({
    index: 'GSI3',
    pk: k.PARTITION.openClaims,
    sk: { op: 'lte', value: dueUpperBound(nowIso) },
    limit,
  });

  const due = rows.map(rowToClaim);
  const skipped: string[] = [];
  let changed = 0;

  for (const claim of due) {
    const outcome = await expireOne(deps, claim, nowIso);
    if (outcome === 'expired') changed += 1;
    else skipped.push(`${claim.claimId}:${outcome}`);
  }

  deps.metrics.count('ClaimsExpired', changed);

  return {
    job: EXPIRE_CLAIMS,
    examined: due.length,
    changed,
    ...(skipped.length > 0 ? { skipped } : {}),
  };
}

type ExpireOutcome = 'expired' | 'raced' | 'no-request';

/** How many times a pinned expiry may re-read and retry before leaving it to the next sweep. */
const MAX_EXPIRY_RETRIES = 3;

/**
 * GSI3 only NOMINATES a claim; the index is eventually consistent and its copy
 * of `qty` may predate a trim. What gets written is always built from the
 * base-table row, read consistently, and pinned on its status and qty. If that
 * write is rejected, read again and rebuild; never resend an old quantity.
 */
async function expireOne(
  deps: JobDeps,
  candidate: Claim,
  nowIso: string,
): Promise<ExpireOutcome> {
  for (let attempt = 0; ; attempt++) {
    const row = await deps.db.get(k.claimKey(candidate.claimId));
    if (!row) return 'raced';
    const claim = rowToClaim(row);
    // Picked up, trimmed to zero or already expired: correct outcome, not an error.
    if (claim.status !== 'CLAIMED' || claim.expiresAt > nowIso) return 'raced';

    const outcome = await tryExpire(deps, claim, nowIso);
    if (outcome !== 'conflict') return outcome;
    // Still contended after the retries: the next sweep picks it up.
    if (attempt >= MAX_EXPIRY_RETRIES) return 'raced';
  }
}

async function tryExpire(
  deps: JobDeps,
  claim: Claim,
  nowIso: string,
): Promise<'expired' | 'conflict' | 'no-request'> {
  const requestRow = await deps.db.get(k.requestKey(claim.requestId));
  if (!requestRow) return 'no-request';
  const request = rowToRequest(requestRow);

  const ledgerId = deps.idGen.next();

  /*
   * Rule 7: an expired claim puts its units straight back on the shelf.
   * `remaining` goes up even when the request is cancelled. The Phase 4 brief
   * said to skip that, but rule 8 is marked do-not-change and says
   * remaining = qtyNeeded - Σ active claims; a claim that just stopped being
   * active has to come out of that sum or the invariant is simply false.
   * Nothing can re-fill the request either way, because claim op 2 asserts
   * attribute_not_exists(cancelledAt).
   */
  const ops: TransactOp[] = [
    {
      kind: 'update',
      key: k.claimKey(claim.claimId),
      mutation: {
        set: { status: 'EXPIRED' },
        remove: [...k.CLAIM_GSI3_ATTRS],
      },
      // Status makes expiry and pickup mutually exclusive. Qty (BLOCKER 2) stops a
      // partial trim that landed after our read from being returned twice: the
      // stock and `remaining` legs below move exactly this many units.
      condition: {
        op: 'and',
        conditions: [
          { op: 'eq', path: 'status', value: 'CLAIMED' },
          { op: 'eq', path: 'qty', value: claim.qty },
        ],
      },
    },
    {
      kind: 'update',
      key: k.stockKey(claim.centreId, claim.itemId),
      mutation: { add: { available: claim.qty, reserved: -claim.qty } },
      condition: { op: 'gte', path: 'reserved', value: claim.qty },
    },
    {
      kind: 'update',
      key: k.requestKey(claim.requestId),
      mutation: { add: { remaining: claim.qty } },
    },
    {
      kind: 'put',
      item: ledgerRowToRow({
        ledgerId,
        centreId: claim.centreId,
        itemId: claim.itemId,
        deltaAvailable: claim.qty,
        deltaReserved: -claim.qty,
        reason: 'EXPIRY',
        refId: claim.claimId,
        ts: nowIso,
      }),
    },
  ];

  try {
    await deps.db.transactWrite(ops);
  } catch (err) {
    // Someone moved the claim first. That is the correct outcome, not an error:
    // the centre handed the goods over, or a reconcile trimmed it to zero.
    if (err instanceof ConditionFailedError || err instanceof TransactionConflictError) {
      deps.metrics.count('ClaimExpiryRaced', 1);
      return 'conflict';
    }
    throw err;
  }

  const itemName = await itemNameFor(deps, claim.itemId);

  await deps.notifier.send({
    userId: claim.volunteerId,
    kind: 'EXPIRY',
    message: `Your claim for ${countOf(claim.qty, itemName)} expired and the items went back to stock. You can claim again from the board.`,
  });

  await writeActivity(
    deps,
    `A claim for ${countOf(claim.qty, itemName)} expired; the items are back on the board.`,
    'EXPIRY',
    claim.lab === true || request.lab === true,
  );

  return 'expired';
}

async function itemNameFor(deps: JobDeps, itemId: string): Promise<string> {
  const row = await deps.db.get(k.catalogItemKey(itemId));
  return row ? rowToCatalogItem(row).nameEn.toLowerCase() : itemId;
}
