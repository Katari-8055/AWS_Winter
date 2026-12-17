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
 * It is not a read-then-write of stock (AGENTS.md rule 2). The lab stock is
 * restored to a CONSTANT from the seed, in one transaction, not computed from
 * what it currently holds. The read beforehand only finds which claim rows to
 * delete and what the ledger should record.
 */

import type { Clock } from '../ports/clock.js';
import type { Db, TransactOp } from '../ports/db.js';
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

/**
 * Puts the Proof Lab back to its starting position.
 *
 * Idempotent: running it on an untouched lab writes the same rows again and
 * reports nothing cleared. Safe to press twice, which a nervous presenter will.
 */
export async function resetLab(db: Db, clock: Clock): Promise<LabResetSummary> {
  const at = clock.nowIso();
  const centreId = LAB_CENTRE.orgId;

  const [claimRows, stockRows] = await Promise.all([
    db.queryAll({ index: 'GSI2', pk: k.requestClaimsPartition(LAB_REQUEST.reqId) }),
    db.queryAll({
      pk: k.orgKey(centreId).PK,
      sk: { op: 'beginsWith', value: k.stockPrefix },
    }),
  ]);

  const claims: Claim[] = claimRows.map(rowToClaim);
  const current = new Map(stockRows.map(rowToStock).map((s) => [s.itemId, s] as const));

  const ops: TransactOp[] = [];
  const stockRestored: LabResetSummary['stockRestored'] = [];

  for (const [itemId, available] of Object.entries(LAB_FIXTURE)) {
    const before = current.get(itemId);
    const deltaAvailable = available - (before?.available ?? 0);
    const deltaReserved = 0 - (before?.reserved ?? 0);

    ops.push({
      kind: 'put',
      item: stockToRow({ centreId, itemId, available, reserved: 0, lab: true }),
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
   * returning stock that this reset has already returned.
   */
  for (const claim of claims) {
    ops.push({ kind: 'delete', key: k.claimKey(claim.claimId) });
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

  await db.transactWrite(ops);

  return { claimsCleared: claims.length, stockRestored, at };
}
