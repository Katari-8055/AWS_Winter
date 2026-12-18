/**
 * Read models for the admin's Stock and Deliveries pages.
 *
 * Both are computed on read from the rows that already exist; nothing new is
 * stored. Proof Lab rows (lab=true) are left out of both (AGENTS.md rule 13),
 * because these pages are the network's real figures.
 *
 * Scale note: the delivery history fans out one query per request, the same
 * way GET /claims does for an admin. Fine for a demo-sized network; a real one
 * would want an "all claims" index.
 */

import type { Db } from '../ports/db.js';
import * as k from './keys.js';
import { rowToClaim, rowToOrg, rowToRequest, rowToStock, rowToUser } from './rows.js';
import type { ClaimStatus, Org, Urgency } from './types.js';

/* ------------------------------------------------------------------ stock */

export interface ItemStock {
  itemId: string;
  available: number;
  reserved: number;
}

export interface CentreStock {
  centreId: string;
  name: string;
  area: string;
  verified: boolean;
  items: ItemStock[];
  available: number;
  reserved: number;
}

export interface StockOverview {
  centres: CentreStock[];
  /** Every centre added together, per item. */
  byItem: ItemStock[];
  available: number;
  reserved: number;
}

const byItemId = (a: ItemStock, b: ItemStock) => a.itemId.localeCompare(b.itemId);

export async function stockOverview(db: Db): Promise<StockOverview> {
  const centreRows = await db.queryAll({ index: 'GSI2', pk: k.orgsOfTypePartition('centre') });
  const centreOrgs = centreRows.map(rowToOrg).filter((o) => o.lab !== true);

  const centres = await Promise.all(
    centreOrgs.map(async (org): Promise<CentreStock> => {
      const rows = await db.queryAll({
        pk: k.orgKey(org.orgId).PK,
        sk: { op: 'beginsWith', value: k.stockPrefix },
      });
      const items = rows
        .map(rowToStock)
        .filter((s) => s.lab !== true)
        .map((s) => ({ itemId: s.itemId, available: s.available, reserved: s.reserved }))
        .sort(byItemId);
      return {
        centreId: org.orgId,
        name: org.name,
        area: org.area,
        verified: org.verified,
        items,
        available: items.reduce((n, i) => n + i.available, 0),
        reserved: items.reduce((n, i) => n + i.reserved, 0),
      };
    }),
  );

  const totals = new Map<string, ItemStock>();
  for (const centre of centres) {
    for (const item of centre.items) {
      const t = totals.get(item.itemId) ?? { itemId: item.itemId, available: 0, reserved: 0 };
      t.available += item.available;
      t.reserved += item.reserved;
      totals.set(item.itemId, t);
    }
  }

  return {
    centres: centres.sort((a, b) => a.name.localeCompare(b.name)),
    byItem: [...totals.values()].sort(byItemId),
    available: centres.reduce((n, c) => n + c.available, 0),
    reserved: centres.reduce((n, c) => n + c.reserved, 0),
  };
}

/* ------------------------------------------------------------- deliveries */

export interface DeliveryRow {
  claimId: string;
  requestId: string;
  itemId: string;
  qty: number;
  status: ClaimStatus;
  urgency: Urgency;
  centreId: string;
  centreName: string;
  shelterId: string;
  shelterName: string;
  volunteerId: string;
  volunteerName: string;
  claimedAt: string;
  deliveredAt?: string;
  confirmedAt?: string;
  hasProof: boolean;
}

export async function deliveryHistory(db: Db): Promise<DeliveryRow[]> {
  const [requestRows, centreRows, shelterRows] = await Promise.all([
    db.queryAll({ index: 'GSI2', pk: k.PARTITION.allRequests }),
    db.queryAll({ index: 'GSI2', pk: k.orgsOfTypePartition('centre') }),
    db.queryAll({ index: 'GSI2', pk: k.orgsOfTypePartition('shelter') }),
  ]);

  const requests = requestRows.map(rowToRequest).filter((r) => r.lab !== true);
  const orgs = new Map<string, Org>(
    [...centreRows, ...shelterRows].map(rowToOrg).map((o) => [o.orgId, o] as const),
  );

  const perRequest = await Promise.all(
    requests.map(async (request) => {
      const rows = await db.queryAll({
        index: 'GSI2',
        pk: k.requestClaimsPartition(request.reqId),
      });
      return rows
        .map(rowToClaim)
        .filter((c) => c.lab !== true)
        .map((claim) => ({ claim, request }));
    }),
  );
  const pairs = perRequest.flat();

  const volunteerIds = [...new Set(pairs.map((p) => p.claim.volunteerId))];
  const userRows = await db.batchGet(volunteerIds.map((id) => k.userKey(id)));
  const volunteerNames = new Map(userRows.map(rowToUser).map((u) => [u.userId, u.name] as const));

  return (
    pairs
      .map(({ claim, request }): DeliveryRow => ({
        claimId: claim.claimId,
        requestId: claim.requestId,
        itemId: claim.itemId,
        // A trimmed claim's qty is 0; show what was originally promised.
        qty: claim.status === 'TRIMMED' ? claim.trimmedQty : claim.qty,
        status: claim.status,
        urgency: request.urgency,
        centreId: claim.centreId,
        centreName: orgs.get(claim.centreId)?.name ?? claim.centreId,
        shelterId: request.shelterId,
        shelterName: orgs.get(request.shelterId)?.name ?? request.shelterId,
        volunteerId: claim.volunteerId,
        volunteerName: volunteerNames.get(claim.volunteerId) ?? claim.volunteerId,
        claimedAt: claim.createdAt,
        ...(claim.deliveredAt ? { deliveredAt: claim.deliveredAt } : {}),
        ...(claim.confirmedAt ? { confirmedAt: claim.confirmedAt } : {}),
        hasProof: Boolean(claim.proofKey),
      }))
      // Newest movement first: confirmed, else delivered, else claimed.
      .sort((a, b) => {
        const ta = a.confirmedAt ?? a.deliveredAt ?? a.claimedAt;
        const tb = b.confirmedAt ?? b.deliveredAt ?? b.claimedAt;
        return ta < tb ? 1 : ta > tb ? -1 : 0;
      })
  );
}
