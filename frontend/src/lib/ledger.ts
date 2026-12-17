/**
 * The running balance, computed from the deltas (AGENTS.md rule 10: the ledger
 * stores no balance, and the UI computes it when reading).
 *
 * The rows arrive newest-first. A balance only means anything in the order the
 * events happened, so this walks them oldest-first and then flips the result
 * back for display.
 *
 * The API also sends its own `runningAvailable` per row, but it walks every
 * row for the centre without grouping by item, so on a mixed-item ledger that
 * figure adds blankets to socks. This function groups by item first, which is
 * the reading rule 10 actually asks for. For a single-item ledger the two
 * agree, and ledger.test.ts pins that down.
 */

import type { LedgerRow } from '../api/types.js';

export interface LedgerEntry extends LedgerRow {
  /** available after this row, for this item, computed here from the deltas. */
  availableAfter: number;
  /** reserved after this row, for this item, computed here from the deltas. */
  reservedAfter: number;
}

/**
 * Takes rows for ONE centre and item, in any order, and returns them
 * newest-first with a running balance attached.
 */
export function withRunningBalance(rows: readonly LedgerRow[]): LedgerEntry[] {
  const oldestFirst = [...rows].sort((a, b) => {
    if (a.ts !== b.ts) return a.ts < b.ts ? -1 : 1;
    // Same timestamp: the ledger id is a ULID, so it breaks the tie in the
    // order the rows were written.
    return a.ledgerId < b.ledgerId ? -1 : 1;
  });

  let available = 0;
  let reserved = 0;
  const walked = oldestFirst.map((row) => {
    available += row.deltaAvailable;
    reserved += row.deltaReserved;
    return { ...row, availableAfter: available, reservedAfter: reserved };
  });

  return walked.reverse();
}

/** Groups mixed rows by item, since a balance is per item, never per centre. */
export function byItem(rows: readonly LedgerRow[]): Map<string, LedgerEntry[]> {
  const groups = new Map<string, LedgerRow[]>();
  for (const row of rows) {
    const existing = groups.get(row.itemId);
    if (existing) existing.push(row);
    else groups.set(row.itemId, [row]);
  }

  const result = new Map<string, LedgerEntry[]>();
  for (const [itemId, itemRows] of groups) {
    result.set(itemId, withRunningBalance(itemRows));
  }
  return result;
}

/** Plain-English reason, for people who do not read enum names. */
export const REASON_LABEL: Record<string, string> = {
  DONATION: 'Donation received',
  CLAIMED: 'Claimed by a volunteer',
  PICKUP: 'Collected by the volunteer',
  EXPIRY: 'Claim expired, stock returned',
  TRIM: 'Need lowered, stock returned',
  TRIM_AFTER_PICKUP: 'Need lowered, goods brought back',
  ADJUSTMENT: 'Manual adjustment',
};
