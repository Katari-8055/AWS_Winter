/**
 * The Proof Lab reset (Phase 6 item 1).
 *
 * The Proof Lab fires 20 parallel claims at a centre holding exactly 10
 * blankets so a judge can watch 1 succeed and 19 be refused. Running it twice
 * needs the fixture put back, and `resetDemoData` is far too blunt for that:
 * it wipes the WHOLE table, which mid-demo would destroy the request the
 * shelter just posted and the delivery a volunteer is halfway through.
 *
 * So this is a narrow reset. It touches the Proof Lab fixtures and nothing
 * else: the lab centre's stock, the lab request, and the claims against it.
 *
 * Stock is restored to a CONSTANT from the seed, in one transaction pinned to
 * the values it was read at (see resetLab), so a write that raced it is never
 * overwritten. The read also finds which claim rows to delete and what the
 * ledger should record.
 */

import type { Clock } from '../ports/clock.js';
import {
  ConditionFailedError,
  TransactionConflictError,
  type Db,
  type TransactOp,
} from '../ports/db.js';
import { DomainError } from './errors.js';
import * as k from './keys.js';
import { ledgerRowToRow, rowToClaim, rowToStock, stockToRow } from './rows.js';
import { LAB_CENTRE, LAB_REQUEST, LAB_STOCK } from './seed.js';
import type { Claim } from './types.js';

export interface LabResetSummary {
  /** Lab claim rows deleted. */
  claimsCleared: number;
  /** itemId -> units the stock row moved by, as the ledger records it. */
  stockRestored: { itemId: string; available: number; reserved: number }[];
  at: string;
}

/** The fixture the lab always returns to: centre-lab holds exactly 10 blankets. */
export const LAB_FIXTURE = LAB_STOCK[LAB_CENTRE.orgId] ?? {};

/** Attempts before the reset gives up and asks the caller to try again. */
const MAX_LAB_RESET_ATTEMPTS = 4;
/** DynamoDB's TransactWriteItems ceiling. */
const MAX_TRANSACTION_OPS = 100;

/**
 * Puts the Proof Lab back to its starting position.
 *
 * Who may call it: admin and volunteer (POST /lab/reset; a deliberate,
 * documented exception in docs/AUTH_MATRIX.md, because the volunteer Proof Lab
 * page has a reset button). It takes no input and addresses only constants.
 *
 * Pre-flight BLOCKER 2: the old version `put` the stock row back with no
 * condition, deleting only the claims GSI2 happened to show. A claim landing
 * in between, or one the index had not caught up with, was orphaned: CLAIMED
 * with nothing reserved behind it. Now:
 *
 *   - the stock is read consistently and the write is PINNED to what was read
 *     (and to `lab = true`, so a real centre's stock can never be overwritten);
 *   - every claim delete is pinned to the status it was read in;
 *   - if the CLAIMED claims the index shows do not add up to `reserved`, the
 *     index is behind: wait and read again rather than orphan the missing one.
 *
 * A rejected write is re-read and rebuilt, never resent. Idempotent: running it
 * on an untouched lab writes the same rows again and reports nothing cleared.
 */
export async function resetLab(
  db: Db,
  clock: Clock,
  options: { sleep?: (ms: number) => Promise<void> } = {},
): Promise<LabResetSummary> {
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));

  for (let attempt = 1; ; attempt++) {
    const outcome = await tryResetLab(db, clock);
    if (outcome !== 'retry') return outcome;
    if (attempt >= MAX_LAB_RESET_ATTEMPTS) {
      throw new DomainError(
        'TRANSACTION_CONFLICT',
        'The Proof Lab is busy (claims are still landing). Please reset again in a moment.',
        { centreId: LAB_CENTRE.orgId },
      );
    }
    await sleep(100 * attempt);
  }
}

async function tryResetLab(db: Db, clock: Clock): Promise<LabResetSummary | 'retry'> {
  const at = clock.nowIso();
  const centreId = LAB_CENTRE.orgId;

  const [claimRows, stockRows] = await Promise.all([
    db.queryAll({ index: 'GSI2', pk: k.requestClaimsPartition(LAB_REQUEST.reqId) }),
    db.queryAll({
      pk: k.orgKey(centreId).PK,
      sk: { op: 'beginsWith', value: k.stockPrefix },
      consistent: true,
    }),
  ]);

  const claims: Claim[] = claimRows.map(rowToClaim);
  const current = new Map(stockRows.map(rowToStock).map((s) => [s.itemId, s] as const));

  const ops: TransactOp[] = [];
  const stockRestored: LabResetSummary['stockRestored'] = [];

  for (const [itemId, available] of Object.entries(LAB_FIXTURE)) {
    const before = current.get(itemId);

    if (before && before.lab !== true) {
      // Never overwrite stock that is not a lab fixture, whatever the constants say.
      throw new Error(`Refusing to reset ${centreId}/${itemId}: the stock row is not flagged lab.`);
    }

    // The index lags: units are reserved for a claim it cannot show us yet.
    const heldByVisibleClaims = claims
      .filter((c) => c.status === 'CLAIMED' && c.centreId === centreId && c.itemId === itemId)
      .reduce((total, c) => total + c.qty, 0);
    if (before && before.reserved !== heldByVisibleClaims) return 'retry';

    const deltaAvailable = available - (before?.available ?? 0);
    const deltaReserved = 0 - (before?.reserved ?? 0);

    ops.push({
      kind: 'put',
      item: stockToRow({ centreId, itemId, available, reserved: 0, lab: true }),
      condition: before
        ? {
            op: 'and',
            conditions: [
              { op: 'eq', path: 'lab', value: true },
              { op: 'eq', path: 'available', value: before.available },
              { op: 'eq', path: 'reserved', value: before.reserved },
            ],
          }
        : { op: 'attributeNotExists', path: 'PK' },
    });

    // Rule 10: no stock movement without a ledger row, the lab included. The
    // id is derived from the timestamp so two resets never collide.
    if (deltaAvailable !== 0 || deltaReserved !== 0) {
      ops.push({
        kind: 'put',
        item: ledgerRowToRow({
          ledgerId: `lab-reset-${itemId}-${at}`,
          centreId,
          itemId,
          deltaAvailable,
          deltaReserved,
          reason: 'ADJUSTMENT',
          refId: `lab-reset-${at}`,
          ts: at,
          sample: true,
        }),
      });
    }
    stockRestored.push({ itemId, available: deltaAvailable, reserved: deltaReserved });
  }

  /*
   * The claims go, they are not expired. A CLAIMED lab row left behind sits in
   * the sparse OPEN_CLAIM index and the expiry sweep would later "expire" it,
   * returning stock that this reset has already returned. Each delete is pinned
   * to the status it was read in, so a claim that moved meanwhile forces a re-read.
   */
  for (const claim of claims) {
    ops.push({
      kind: 'delete',
      key: k.claimKey(claim.claimId),
      condition: { op: 'eq', path: 'status', value: claim.status },
    });
  }

  ops.push({
    kind: 'update',
    key: k.requestKey(LAB_REQUEST.reqId),
    mutation: {
      set: {
        qtyNeeded: LAB_REQUEST.qtyNeeded,
        remaining: LAB_REQUEST.qtyNeeded,
        confirmedQty: 0,
      },
      // A cancelled lab request would refuse every claim; the alert marker is
      // cleared so the shortage job can demonstrate itself again.
      remove: ['cancelledAt', 'shortageAlertedAt'],
    },
  });

  if (ops.length > MAX_TRANSACTION_OPS) {
    // Unreachable in practice (a burst leaves at most one claim behind), but a
    // clear message beats DynamoDB's validation error if it ever happens.
    throw new Error(
      `Proof Lab reset needs ${ops.length} operations; DynamoDB allows ${MAX_TRANSACTION_OPS} per transaction.`,
    );
  }

  try {
    await db.transactWrite(ops);
  } catch (err) {
    if (err instanceof ConditionFailedError || err instanceof TransactionConflictError) {
      return 'retry';
    }
    throw err;
  }

  return { claimsCleared: claims.length, stockRestored, at };
}
