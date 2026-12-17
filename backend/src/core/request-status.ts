/**
 * Request status is DERIVED, never stored (AGENTS.md rule 8).
 *
 *   Cancelled         if cancelledAt
 *   Completed         if confirmedQty === qtyNeeded
 *   Covered           if remaining === 0
 *   Partially covered if remaining < qtyNeeded
 *   Open              otherwise
 *
 * Order matters: a cancelled request is Cancelled even when fully covered.
 */

import type { Request, RequestStatus } from './types.js';

export function deriveRequestStatus(request: Request): RequestStatus {
  if (request.cancelledAt) return 'Cancelled';
  if (request.confirmedQty >= request.qtyNeeded) return 'Completed';
  if (request.remaining === 0) return 'Covered';
  if (request.remaining < request.qtyNeeded) return 'Partially covered';
  return 'Open';
}

/**
 * The invariant from rule 8:
 *   remaining = qtyNeeded - Σ qty of claims in CLAIMED|PICKED_UP|IN_TRANSIT|DELIVERED|CONFIRMED
 * Exported so tests and the reconciliation path in Phase 3 check the same thing.
 */
export function expectedRemaining(
  qtyNeeded: number,
  activeClaimQuantities: readonly number[],
): number {
  const held = activeClaimQuantities.reduce((sum, qty) => sum + qty, 0);
  return qtyNeeded - held;
}
