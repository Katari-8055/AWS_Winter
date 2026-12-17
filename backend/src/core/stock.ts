/**
 * Stock adjustment: donations, corrections and write-offs (AGENTS.md rules 2, 7, 10).
 *
 * WHY THIS FILE EXISTS. The first version of this lived in the route and was a
 * read-then-write: read the row, add the delta in JavaScript, then PUT the whole
 * row back. That breaks rule 2 twice over.
 *
 *   1. Two donations landing together both read the same `available` and the
 *      second PUT overwrites the first. Twenty blankets become ten.
 *   2. Far worse, the PUT carried `reserved` from the stale read, so a claim that
 *      landed in the gap had its reservation ERASED - units sitting in a
 *      volunteer's queue returned to `available`, and the ledger no longer
 *      explained the row it was written beside.
 *
 * So: a delta is an atomic ADD whose result does not depend on what we read, and
 * an absolute `setTo` is a conditional SET pinned to the value it was computed
 * from, retried against fresh data when the world moves. Neither ever writes
 * `reserved`: only the claim, pickup, expiry and trim paths move that number.
 */

import type { Clock } from '../ports/clock.js';
import {
  ConditionFailedError,
  TransactionConflictError,
  type Db,
  type TransactOp,
} from '../ports/db.js';
import type { IdGen } from '../ports/id-gen.js';
import { DomainError } from './errors.js';
import * as k from './keys.js';
import { ledgerRowToRow, rowToStock, stockToRow } from './rows.js';
import type { LedgerReason, Stock } from './types.js';

/** How many times an absolute set re-reads before giving up. */
export const MAX_STOCK_RETRIES = 4;

export interface StockDeps {
  db: Db;
  clock: Clock;
  idGen: IdGen;
}

export interface AdjustStockInput {
  centreId: string;
  itemId: string;
  /** Relative change. Exactly one of delta / setTo, enforced by the route schema. */
  delta?: number;
  /** Absolute new value for `available`. */
  setTo?: number;
}

export interface AdjustStockResult {
  /** Re-read after the write, so the caller never reports a figure it assumed. */
  stock: Stock;
  deltaAvailable: number;
}

function reasonFor(deltaAvailable: number): LedgerReason {
  return deltaAvailable > 0 ? 'DONATION' : 'ADJUSTMENT';
}

/**
 * Adjusts `available` for one centre and item, writing the movement to the
 * ledger in the SAME transaction (rule 10: no stored balance, no orphan row).
 */
export async function adjustStock(
  deps: StockDeps,
  input: AdjustStockInput,
): Promise<AdjustStockResult> {
  const { centreId, itemId } = input;
  const key = k.stockKey(centreId, itemId);

  for (let attempt = 0; ; attempt++) {
    const row = await deps.db.get(key);
    const existing = row ? rowToStock(row) : undefined;
    const before = existing?.available ?? 0;

    // The arithmetic the CALLER asked for. For a delta this only decides whether
    // the answer would be negative; the write itself is an unconditional ADD.
    const target = input.setTo ?? before + (input.delta ?? 0);
    if (target < 0) {
      throw new DomainError('INVALID_INPUT', `That would leave available stock at ${target}.`, {
        centreId,
        itemId,
        available: before,
      });
    }

    const deltaAvailable = input.delta ?? target - before;
    const ts = deps.clock.nowIso();
    const ledgerId = deps.idGen.next();

    const ledgerOp: TransactOp = {
      kind: 'put',
      item: ledgerRowToRow({
        ledgerId,
        centreId,
        itemId,
        deltaAvailable,
        deltaReserved: 0,
        reason: reasonFor(deltaAvailable),
        refId: ledgerId,
        ts,
      }),
    };

    let write: TransactOp;
    if (!existing) {
      // No row yet. Create it with reserved: 0, conditional on still being absent
      // so a claim or a parallel donation cannot be overwritten by this create.
      write = {
        kind: 'put',
        item: stockToRow({ centreId, itemId, available: target, reserved: 0 }),
        condition: { op: 'attributeNotExists', path: 'PK' },
      };
    } else if (input.delta !== undefined) {
      // Atomic. Two donations compose; `reserved` is untouched. The condition
      // exists only to stop a withdrawal racing `available` below zero.
      write = {
        kind: 'update',
        key,
        mutation: { add: { available: input.delta } },
        ...(input.delta < 0
          ? { condition: { op: 'gte' as const, path: 'available', value: -input.delta } }
          : {}),
      };
    } else {
      // An absolute figure is only meaningful against the value it was read from,
      // so pin it: if anything moved, the write is rejected and we read again.
      write = {
        kind: 'update',
        key,
        mutation: { set: { available: target } },
        condition: { op: 'eq', path: 'available', value: before },
      };
    }

    try {
      await deps.db.transactWrite([write, ledgerOp]);
    } catch (err) {
      const retryable =
        err instanceof ConditionFailedError || err instanceof TransactionConflictError;
      if (retryable && attempt < MAX_STOCK_RETRIES) continue;
      if (retryable) {
        throw new DomainError(
          'TRANSACTION_CONFLICT',
          'This stock is changing too fast to update safely. Please try again.',
          { centreId, itemId },
        );
      }
      throw err;
    }

    // The truth, not our arithmetic: a parallel claim or donation may have moved
    // the row between the write and now, and the caller should see that.
    const after = await deps.db.get(key);
    const stock: Stock = after
      ? rowToStock(after)
      : { centreId, itemId, available: target, reserved: existing?.reserved ?? 0 };

    return { stock, deltaAvailable };
  }
}
