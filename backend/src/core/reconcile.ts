/**
 * Reconciliation: ONE code path for "the shelter needs less" and "the shelter
 * cancelled" (AGENTS.md rule 9, Phase 3 section A).
 *
 * Shape of the operation:
 *
 *   1. Read the request and its claims. Work out what has already been delivered.
 *      You may never need less than you have already received.
 *   2. ONE conditional write on the request (qtyNeeded = :old AND remaining = :old),
 *      re-read and retry up to 3 times. For a cancel this also sets `cancelledAt`,
 *      which is what stops new claims arriving: claim op 2 asserts
 *      attribute_not_exists(cancelledAt), so from this instant the board is closed.
 *   3. Trim the newest claims first until the excess is absorbed. Each trim is its
 *      OWN transaction (claim + stock + ledger), returns stock per rule 7, and
 *      tells the volunteer what happened.
 *
 * THE INVARIANT HAS A WINDOW. Rule 8 says
 *   remaining = qtyNeeded - Σ qty of active claims.
 * That holds before step 2 and after step 3, but NOT between the per-claim
 * transactions in step 3, because the spec requires them to be separate. The
 * order is deliberate: closing the door first is worth more than a shorter
 * window, since a claim arriving mid-reconcile is a worse problem than a
 * momentarily low `remaining`. `settleRemaining` re-asserts the invariant at the
 * end, including after a trim lost a race.
 */

import type { Clock } from '../ports/clock.js';
import {
  ConditionFailedError,
  TransactionConflictError,
  type Db,
  type TransactOp,
} from '../ports/db.js';
import type { IdGen } from '../ports/id-gen.js';
import type { Notifier } from '../ports/notifier.js';
import { writeActivity } from './activity.js';
import { DomainError } from './errors.js';
import * as k from './keys.js';
import { countOf } from './text.js';
import { ledgerRowToRow, rowToCatalogItem, rowToClaim, rowToOrg, rowToRequest } from './rows.js';
import {
  type Claim,
  type ClaimStatus,
  type LedgerReason,
  type Request,
  type Urgency,
} from './types.js';

/** How many times step 2 re-reads and retries before giving up. */
export const MAX_STEP1_RETRIES = 3;

/**
 * Both failures mean "try again with fresh data", but for different reasons:
 * a condition failure says the world moved, a transaction conflict says the item
 * was busy. Neither is a business answer, and both are safe to repeat here
 * because every write in this file is conditional on what it believes it is
 * changing.
 */
function isRetryable(err: unknown): boolean {
  return err instanceof ConditionFailedError || err instanceof TransactionConflictError;
}
/** How many times the trim loop re-reads after a claim moved under it. */
export const MAX_TRIM_PASSES = 3;

/** Claims that still hold goods and can still be reduced. Never DELIVERED or CONFIRMED. */
export const TRIMMABLE_STATUSES: readonly ClaimStatus[] = ['CLAIMED', 'PICKED_UP', 'IN_TRANSIT'];

/** Claims whose goods are already with the shelter. These set the floor on qtyNeeded. */
const DELIVERED_STATUSES: readonly ClaimStatus[] = ['DELIVERED', 'CONFIRMED'];

export interface ReconcileDeps {
  db: Db;
  clock: Clock;
  idGen: IdGen;
  notifier: Notifier;
}

export interface RequestEdits {
  urgency?: Urgency;
  peopleCount?: number;
  note?: string;
}

export interface ReconcileInput {
  reqId: string;
  /** The new qtyNeeded. Omit to leave it alone (a metadata-only edit). */
  newNeed?: number;
  /** Plain fields, written in the same conditional step-2 transaction. */
  edits?: RequestEdits;
  /** Cancel instead of edit. Mutually exclusive with newNeed at the HTTP layer. */
  cancel?: boolean;
}

export interface TrimOutcome {
  claimId: string;
  volunteerId: string;
  /** Units taken off this claim. */
  trimmed: number;
  fromStatus: ClaimStatus;
  toStatus: ClaimStatus;
  qtyAfter: number;
  returnedToAvailable: number;
}

export interface ReconcileResult {
  request: Request;
  trims: TrimOutcome[];
  /** True when the request was already cancelled and nothing needed doing. */
  noop: boolean;
}

function sumQty(claims: readonly Claim[], statuses: readonly ClaimStatus[]): number {
  return claims.filter((c) => statuses.includes(c.status)).reduce((total, c) => total + c.qty, 0);
}

/** Newest first (rule 9): the volunteer who committed last is disturbed first. */
function newestFirst(a: Claim, b: Claim): number {
  if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? 1 : -1;
  return a.claimId < b.claimId ? 1 : -1;
}

async function loadClaims(db: Db, reqId: string): Promise<Claim[]> {
  const rows = await db.queryAll({ index: 'GSI2', pk: k.requestClaimsPartition(reqId) });
  return rows.map(rowToClaim);
}

async function loadRequest(db: Db, reqId: string): Promise<Request> {
  const row = await db.get(k.requestKey(reqId));
  if (!row) {
    throw new DomainError('REQUEST_NOT_FOUND', 'That request no longer exists.', { reqId });
  }
  return rowToRequest(row);
}

/* ------------------------------------------------------------------ step 2 */

interface Step1Result {
  request: Request;
  /** oldNeed - newNeed. Negative when the shelter needs MORE. */
  d: number;
  oldRemaining: number;
  deliveredQty: number;
  claims: Claim[];
}

/**
 * The one conditional write on the request. The condition pins BOTH numbers we
 * based the arithmetic on, so a claim that lands between our read and our write
 * makes this fail rather than silently corrupt `remaining`.
 */
async function applyStep1(
  deps: ReconcileDeps,
  input: ReconcileInput,
  initial: Request,
): Promise<Step1Result> {
  let current = initial;

  for (let attempt = 0; ; attempt++) {
    const claims = await loadClaims(deps.db, input.reqId);
    const deliveredQty = sumQty(claims, DELIVERED_STATUSES);

    const newNeed = input.newNeed ?? current.qtyNeeded;
    if (input.newNeed !== undefined && newNeed < deliveredQty) {
      throw new DomainError(
        'BELOW_DELIVERED_QTY',
        `${deliveredQty} have already been delivered, so this request cannot need fewer than ${deliveredQty}.`,
        { reqId: input.reqId, requested: newNeed, deliveredQty },
      );
    }

    const oldNeed = current.qtyNeeded;
    const oldRemaining = current.remaining;
    const d = oldNeed - newNeed;

    /*
     * Cancelling does not change qtyNeeded (the schema needs it positive, and the
     * history is worth keeping). It drops `remaining` to whatever the already
     * delivered claims leave, which is exactly what the invariant will demand
     * once every trimmable claim has been trimmed to zero.
     */
    const newRemaining = input.cancel
      ? Math.max(0, oldNeed - deliveredQty)
      : Math.max(0, oldRemaining - d);

    const set: Record<string, unknown> = {
      qtyNeeded: newNeed,
      remaining: newRemaining,
      ...(input.edits?.urgency !== undefined ? { urgency: input.edits.urgency } : {}),
      ...(input.edits?.peopleCount !== undefined ? { peopleCount: input.edits.peopleCount } : {}),
      ...(input.edits?.note !== undefined ? { note: input.edits.note } : {}),
      ...(input.cancel ? { cancelledAt: deps.clock.nowIso() } : {}),
    };

    try {
      await deps.db.transactWrite([
        {
          kind: 'update',
          key: k.requestKey(input.reqId),
          mutation: { set },
          condition: {
            op: 'and',
            conditions: [
              { op: 'eq', path: 'qtyNeeded', value: oldNeed },
              { op: 'eq', path: 'remaining', value: oldRemaining },
              // Belt and braces: another cancel must not land on top of this one.
              { op: 'attributeNotExists', path: 'cancelledAt' },
            ],
          },
        },
      ]);

      return {
        request: { ...current, ...(set as Partial<Request>) },
        d,
        oldRemaining,
        deliveredQty,
        claims,
      };
    } catch (err) {
      if (!isRetryable(err) || attempt >= MAX_STEP1_RETRIES) {
        if (isRetryable(err)) {
          throw new DomainError(
            'TRANSACTION_CONFLICT',
            'This request is changing too fast to update safely. Please try again.',
            { reqId: input.reqId },
          );
        }
        throw err;
      }
      // Someone claimed (or cancelled) while we were deciding. Re-read and redo
      // the arithmetic against the truth.
      current = await loadRequest(deps.db, input.reqId);
      if (current.cancelledAt) {
        throw new DomainError('REQUEST_CANCELLED', 'This request has just been cancelled.', {
          reqId: input.reqId,
        });
      }
    }
  }
}

/* ------------------------------------------------------------------ step 3 */

interface TrimContext {
  itemName: string;
  shelterName: string;
  reasonText: string;
  lab: boolean;
}

/**
 * One claim, one transaction: claim row, stock row, ledger row.
 *
 * Stock follows rule 7 exactly, and the status it was in when the goods moved is
 * what decides: a claim still CLAIMED has units sitting in `reserved`, while a
 * claim already picked up has them in a volunteer's bag, so returning those is a
 * pure `available` increase.
 */
async function trimOne(
  deps: ReconcileDeps,
  claim: Claim,
  take: number,
  ctx: TrimContext,
): Promise<TrimOutcome> {
  const qtyAfter = claim.qty - take;
  const emptied = qtyAfter === 0;
  const wasReserved = claim.status === 'CLAIMED';
  const ts = deps.clock.nowIso();
  const ledgerId = deps.idGen.next();

  const deltaReserved = wasReserved ? -take : 0;
  const reason: LedgerReason = wasReserved ? 'TRIM' : 'TRIM_AFTER_PICKUP';

  const claimMutation = {
    add: { qty: -take, trimmedQty: take },
    ...(emptied ? { set: { status: 'TRIMMED' as const } } : {}),
    // Only a CLAIMED row carries the sparse GSI3 keys, and only a claim that has
    // reached zero leaves the CLAIMED state here.
    ...(emptied && wasReserved ? { remove: [...k.CLAIM_GSI3_ATTRS] } : {}),
  };

  const ops: TransactOp[] = [
    {
      kind: 'update',
      key: k.claimKey(claim.claimId),
      mutation: claimMutation,
      // Pins both the status and the quantity: a claim that moved on, or was
      // already trimmed by a parallel reconcile, rejects this write.
      condition: {
        op: 'and',
        conditions: [
          { op: 'eq', path: 'status', value: claim.status },
          { op: 'eq', path: 'qty', value: claim.qty },
        ],
      },
    },
    {
      kind: 'update',
      key: k.stockKey(claim.centreId, claim.itemId),
      mutation: {
        add: wasReserved ? { available: take, reserved: -take } : { available: take },
      },
      ...(wasReserved ? { condition: { op: 'gte' as const, path: 'reserved', value: take } } : {}),
    },
    {
      kind: 'put',
      item: ledgerRowToRow({
        ledgerId,
        centreId: claim.centreId,
        itemId: claim.itemId,
        deltaAvailable: take,
        deltaReserved,
        reason,
        refId: claim.claimId,
        ts,
      }),
    },
  ];

  await deps.db.transactWrite(ops);

  const toStatus: ClaimStatus = emptied ? 'TRIMMED' : claim.status;

  // Outside the transaction: a failed notification must not undo returned stock.
  await deps.notifier.send({
    userId: claim.volunteerId,
    kind: 'TRIM',
    message: emptied
      ? `Your delivery of ${countOf(take, ctx.itemName)} is cancelled: ${ctx.reasonText} ${take} returned to stock.`
      : `${countOf(take, ctx.itemName)} returned to stock: ${ctx.reasonText} You are now delivering ${qtyAfter}.`,
  });

  await writeActivity(
    deps,
    `${countOf(take, ctx.itemName)} returned to stock after ${ctx.shelterName} ${
      emptied ? 'changed its request' : 'reduced its need'
    }.`,
    'TRIM',
    ctx.lab,
  );

  return {
    claimId: claim.claimId,
    volunteerId: claim.volunteerId,
    trimmed: take,
    fromStatus: claim.status,
    toStatus,
    qtyAfter,
    returnedToAvailable: take,
  };
}

async function trimClaims(
  deps: ReconcileDeps,
  reqId: string,
  excess: number,
  ctx: TrimContext,
): Promise<TrimOutcome[]> {
  const trims: TrimOutcome[] = [];
  let outstanding = excess;

  for (let pass = 0; pass < MAX_TRIM_PASSES && outstanding > 0; pass++) {
    const claims = (await loadClaims(deps.db, reqId))
      .filter((c) => TRIMMABLE_STATUSES.includes(c.status) && c.qty > 0)
      .sort(newestFirst);
    if (claims.length === 0) break;

    let raced = false;
    for (const claim of claims) {
      if (outstanding <= 0) break;
      const take = Math.min(outstanding, claim.qty);
      try {
        trims.push(await trimOne(deps, claim, take, ctx));
        outstanding -= take;
      } catch (err) {
        // The claim moved under us (picked up, delivered, trimmed by someone
        // else), or the row was simply busy. Leave it and re-read next pass.
        if (isRetryable(err)) {
          raced = true;
          continue;
        }
        throw err;
      }
    }
    if (!raced) break;
  }

  return trims;
}

/* ------------------------------------------------------- invariant fix-up */

/**
 * Puts back the part of the drop that the trim loop could not absorb.
 *
 * Step 2 lowered `remaining` on the promise that `excess` units would come off
 * existing claims. Usually they do. When a claim is delivered in the gap and so
 * cannot be trimmed, `outstanding` units of that promise are unmet and
 * `remaining` is that much too low — for a cancel, too high — so the invariant
 * needs the difference handed back.
 *
 * Deliberately READ-FREE. The obvious implementation recomputes `remaining` from
 * the claim list and writes the answer, but that list comes from GSI2, and a
 * global secondary index is ALWAYS eventually consistent: a claim written a
 * moment ago may not be in it yet. Computing a balance from a stale index and
 * then overwriting the real one corrupts exactly the number this whole file
 * exists to protect. `outstanding` is arithmetic we already did, so no read is
 * needed, and ADD composes correctly with a claim landing at the same instant.
 */
async function returnUnabsorbed(
  deps: ReconcileDeps,
  reqId: string,
  outstanding: number,
): Promise<void> {
  if (outstanding <= 0) return;

  try {
    await deps.db.update(
      k.requestKey(reqId),
      { add: { remaining: -outstanding } },
      // remaining is a counter and must never go negative. If it is already
      // below the correction, the units were delivered rather than returned and
      // `remaining` is correctly sitting at its floor.
      { op: 'gte', path: 'remaining', value: outstanding },
    );
  } catch (err) {
    if (!isRetryable(err)) throw err;
  }
}

/* ------------------------------------------------------------------ entry */

/**
 * Edit or cancel a request, returning stock and trimming claims as needed.
 * Ownership is checked by the caller; this function trusts the shelterId it is given.
 */
export async function reconcileRequest(
  deps: ReconcileDeps,
  input: ReconcileInput,
): Promise<ReconcileResult> {
  const existing = await loadRequest(deps.db, input.reqId);

  if (existing.cancelledAt) {
    // Cancelling twice is a double click, not an error. Editing a cancelled
    // request is a mistake worth saying out loud.
    if (input.cancel) {
      return { request: existing, trims: [], noop: true };
    }
    throw new DomainError(
      'REQUEST_CANCELLED',
      'This request was cancelled and can no longer be changed.',
      { reqId: input.reqId, cancelledAt: existing.cancelledAt },
    );
  }

  const step1 = await applyStep1(deps, input, existing);

  /*
   * How much has to come off existing claims.
   *   edit:   whatever the drop could not take out of the uncommitted remainder.
   *   cancel: every unit still on a trimmable claim.
   */
  const excess = input.cancel
    ? sumQty(step1.claims, TRIMMABLE_STATUSES)
    : Math.max(0, step1.d - step1.oldRemaining);

  let trims: TrimOutcome[] = [];
  if (excess > 0) {
    const ctx = await trimContext(deps, step1.request, input.cancel === true);
    trims = await trimClaims(deps, input.reqId, excess, ctx);
  }

  /*
   * Almost always zero. When it is not, a claim escaped the trim loop by being
   * delivered, so its units are held rather than returned, and `remaining` must
   * come down by that much. See returnUnabsorbed.
   */
  const absorbed = trims.reduce((total, t) => total + t.trimmed, 0);
  await returnUnabsorbed(deps, input.reqId, excess - absorbed);

  const request = await loadRequest(deps.db, input.reqId);
  return { request, trims, noop: false };
}

async function trimContext(
  deps: ReconcileDeps,
  request: Request,
  cancelled: boolean,
): Promise<TrimContext> {
  const rows = await deps.db.batchGet([
    k.catalogItemKey(request.itemId),
    k.orgKey(request.shelterId),
  ]);

  let itemName = request.itemId;
  let shelterName = request.shelterId;
  for (const row of rows) {
    const entity = (row as { entity?: string }).entity;
    if (entity === 'ITEM') itemName = rowToCatalogItem(row).nameEn.toLowerCase();
    else if (entity === 'ORG') shelterName = rowToOrg(row).name;
  }

  return {
    itemName,
    shelterName,
    reasonText: cancelled
      ? `${shelterName} cancelled this request.`
      : `${shelterName} reduced how many it needs.`,
    lab: request.lab === true,
  };
}
