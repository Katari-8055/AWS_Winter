/**
 * The claim transaction (AGENTS.md rules 2, 3, 4).
 *
 * ONE TransactWriteItems with four operations, in a FIXED order. The order is
 * load-bearing: DynamoDB returns CancellationReasons positionally, and Step C
 * classifies the failure by index. Reordering these silently breaks the mapping
 * from "which condition failed" to "what the volunteer is told".
 *
 *   [0] stock    available >= qty        -> available -= qty, reserved += qty
 *   [1] request  remaining >= qty AND not cancelled -> remaining -= qty
 *   [2] claim    attribute_not_exists(PK)
 *   [3] ledger   immutable movement row, no balance
 *
 * claimId is a client-generated idempotency key: the same claimId always yields
 * the same claim and is never applied twice.
 */

import {
  ConditionFailedError,
  TransactionConflictError,
  type Db,
  type TransactOp,
} from '../ports/db.js';
import type { Clock } from '../ports/clock.js';
import type { IdGen } from '../ports/id-gen.js';
import type { Metrics } from '../ports/metrics.js';
import { writeActivity } from './activity.js';
import { countOf } from './text.js';
import { DomainError } from './errors.js';
import * as k from './keys.js';
import {
  claimToRow,
  ledgerRowToRow,
  rowToCatalogItem,
  rowToClaim,
  rowToOrg,
  rowToRequest,
  rowToUser,
} from './rows.js';
import type { Claim, Request } from './types.js';

export const MAX_TRANSACTION_RETRIES = 4;
export const RETRY_BASE_MS = 20;

/** Positional indexes into the transaction. Named so the mapping is explicit. */
const OP_STOCK = 0;
const OP_REQUEST = 1;
const OP_CLAIM = 2;

export interface ClaimDeps {
  db: Db;
  clock: Clock;
  idGen: IdGen;
  metrics: Metrics;
  claimTtlSeconds: number;
  /** Injectable so the retry test does not actually wait. */
  sleep?: (ms: number) => Promise<void>;
  /** Injectable so backoff jitter is deterministic under test. */
  random?: () => number;
}

export interface ClaimInput {
  claimId: string;
  requestId: string;
  centreId: string;
  qty: number;
  /** From the verified token, never the body (AGENTS.md rule 11). */
  volunteerId: string;
}

export interface ClaimOutcome {
  claim: Claim;
  /** True when this was an idempotent replay: respond 200, not 201. */
  replay: boolean;
}

const defaultSleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

function backoffMs(attempt: number, random: () => number): number {
  const ceiling = RETRY_BASE_MS * 2 ** attempt;
  // Full jitter over [0.5, 1.0) of the ceiling: enough spread to break a lockstep
  // retry storm without letting a claim wait pointlessly long.
  return Math.round(ceiling * (0.5 + random() * 0.5));
}

function failedAt(reasons: (string | null)[], index: number): boolean {
  return reasons[index] === 'ConditionalCheckFailed';
}

/**
 * Step A. Returns the existing claim's outcome, or undefined if there is none.
 * Re-run before every retry: another in-flight attempt may have won meanwhile.
 */
async function checkExisting(
  db: Db,
  claimId: string,
  volunteerId: string,
): Promise<ClaimOutcome | undefined> {
  const row = await db.get(k.claimKey(claimId));
  if (!row) return undefined;

  const existing = rowToClaim(row);
  if (existing.volunteerId !== volunteerId) {
    throw new DomainError(
      'CLAIM_OWNED_BY_ANOTHER_VOLUNTEER',
      'That claim id already belongs to another volunteer.',
      { claimId },
    );
  }
  return { claim: existing, replay: true };
}

/** Names for the activity feed. One round trip; missing rows degrade to ids. */
async function loadNames(
  db: Db,
  volunteerId: string,
  request: Request,
): Promise<{ volunteerName: string; shelterName: string; itemName: string }> {
  const rows = await db.batchGet([
    k.userKey(volunteerId),
    k.orgKey(request.shelterId),
    k.catalogItemKey(request.itemId),
  ]);

  let volunteerName = volunteerId;
  let shelterName = request.shelterId;
  let itemName = request.itemId;

  for (const row of rows) {
    const entity = (row as { entity?: string }).entity;
    if (entity === 'USER') volunteerName = rowToUser(row).name;
    else if (entity === 'ORG') shelterName = rowToOrg(row).name;
    else if (entity === 'ITEM') itemName = rowToCatalogItem(row).nameEn.toLowerCase();
  }

  return { volunteerName, shelterName, itemName };
}

/**
 * Records a genuinely lost race: a counter bump and a feed row.
 * ADD, never read-then-write, so 19 simultaneous losers all land.
 */
async function recordConflict(
  deps: ClaimDeps,
  input: ClaimInput,
  request: Request | undefined,
  code: string,
): Promise<void> {
  deps.metrics.count('ClaimConflict', 1, { code });

  await deps.db.update(k.statsKey(), { add: { conflictsPrevented: 1 } });

  if (!request) return;
  const { volunteerName, itemName } = await loadNames(deps.db, input.volunteerId, request);
  await writeActivity(
    deps,
    `${volunteerName} missed ${countOf(input.qty, itemName)}: another volunteer claimed them first.`,
    'CLAIM',
    request.lab === true,
  );
}

export async function createClaim(deps: ClaimDeps, input: ClaimInput): Promise<ClaimOutcome> {
  const { db, clock, idGen, metrics } = deps;
  const sleep = deps.sleep ?? defaultSleep;
  const random = deps.random ?? Math.random;

  // ---- Step A: idempotency ----
  const replayed = await checkExisting(db, input.claimId, input.volunteerId);
  if (replayed) {
    metrics.count('ClaimReplay', 1);
    return replayed;
  }

  // ---- Step B: read the request, then build ONE transaction ----
  const requestRow = await db.get(k.requestKey(input.requestId));
  if (!requestRow) {
    throw new DomainError('REQUEST_NOT_FOUND', 'That request no longer exists.', {
      requestId: input.requestId,
    });
  }
  const request = rowToRequest(requestRow);

  if (request.cancelledAt) {
    await recordConflict(deps, input, request, 'REQUEST_FULL_OR_CANCELLED');
    throw new DomainError('REQUEST_FULL_OR_CANCELLED', 'The shelter cancelled this request.', {
      requestId: input.requestId,
    });
  }

  // Built ONCE, outside the retry loop: a retry must replay the identical
  // transaction, not a new claim with a fresh timestamp or ledger id.
  const createdAt = clock.nowIso();
  const expiresAt = new Date(clock.now() + deps.claimTtlSeconds * 1000).toISOString();
  const ledgerId = idGen.next();
  const isLab = request.lab === true;

  const claim: Claim = {
    claimId: input.claimId,
    requestId: input.requestId,
    centreId: input.centreId,
    itemId: request.itemId,
    qty: input.qty,
    trimmedQty: 0,
    volunteerId: input.volunteerId,
    status: 'CLAIMED',
    createdAt,
    expiresAt,
    ...(isLab ? { lab: true } : {}),
  };

  const ops: TransactOp[] = [
    {
      kind: 'update',
      key: k.stockKey(input.centreId, request.itemId),
      mutation: { add: { available: -input.qty, reserved: input.qty } },
      condition: { op: 'gte', path: 'available', value: input.qty },
    },
    {
      kind: 'update',
      key: k.requestKey(input.requestId),
      mutation: { add: { remaining: -input.qty } },
      condition: {
        op: 'and',
        conditions: [
          { op: 'gte', path: 'remaining', value: input.qty },
          { op: 'attributeNotExists', path: 'cancelledAt' },
        ],
      },
    },
    {
      kind: 'put',
      item: claimToRow(claim),
      condition: { op: 'attributeNotExists', path: 'PK' },
    },
    {
      kind: 'put',
      item: ledgerRowToRow({
        ledgerId,
        centreId: input.centreId,
        itemId: request.itemId,
        deltaAvailable: -input.qty,
        deltaReserved: input.qty,
        reason: 'CLAIMED',
        refId: input.claimId,
        ts: createdAt,
      }),
    },
  ];

  // ---- Step C: execute, classify, retry ----
  for (let attempt = 0; ; attempt++) {
    if (attempt > 0) {
      // Another attempt of OUR OWN claim may have landed while we backed off.
      const landed = await checkExisting(db, input.claimId, input.volunteerId);
      if (landed) {
        metrics.count('ClaimReplay', 1);
        return landed;
      }
    }

    try {
      await db.transactWrite(ops);

      metrics.count('ClaimSuccess', 1);
      const { volunteerName, shelterName, itemName } = await loadNames(
        db,
        input.volunteerId,
        request,
      );
      await writeActivity(
        deps,
        `${volunteerName} claimed ${countOf(input.qty, itemName)} for ${shelterName}.`,
        'CLAIM',
        isLab,
      );
      return { claim, replay: false };
    } catch (err) {
      // Retryable: the item was busy, not out of stock. Same transaction, again.
      if (err instanceof TransactionConflictError) {
        if (attempt < MAX_TRANSACTION_RETRIES) {
          metrics.count('ClaimRetries', 1);
          await sleep(backoffMs(attempt, random));
          continue;
        }
        await recordConflict(deps, input, request, 'TRANSACTION_CONFLICT');
        throw new DomainError(
          'TRANSACTION_CONFLICT',
          'That centre is very busy right now. Please try again.',
          { requestId: input.requestId, centreId: input.centreId },
        );
      }

      if (err instanceof ConditionFailedError) {
        const reasons = err.reasons;

        // Operation 3 (index 2) first: our own claim id landed in a parallel
        // attempt, so this is an idempotent replay, not a lost race.
        if (failedAt(reasons, OP_CLAIM)) {
          const landed = await checkExisting(db, input.claimId, input.volunteerId);
          if (landed) {
            metrics.count('ClaimReplay', 1);
            return landed;
          }
        }

        if (failedAt(reasons, OP_STOCK)) {
          await recordConflict(deps, input, request, 'INSUFFICIENT_STOCK');
          throw new DomainError(
            'INSUFFICIENT_STOCK',
            'Another volunteer claimed those items first.',
            { requestId: input.requestId, centreId: input.centreId, qty: input.qty },
          );
        }

        if (failedAt(reasons, OP_REQUEST)) {
          await recordConflict(deps, input, request, 'REQUEST_FULL_OR_CANCELLED');
          throw new DomainError(
            'REQUEST_FULL_OR_CANCELLED',
            'This request has already been covered or cancelled.',
            { requestId: input.requestId },
          );
        }

        await recordConflict(deps, input, request, 'TRANSACTION_CONFLICT');
        throw new DomainError(
          'TRANSACTION_CONFLICT',
          'The claim could not be completed. Please try again.',
          { reasons },
        );
      }

      throw err;
    }
  }
}
