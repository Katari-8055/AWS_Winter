/**
 * One passing query per row of the access-pattern table in docs/DATA_MODEL.md.
 *
 * If an access pattern cannot be served by a Get or a single-partition Query here,
 * the data model is wrong — that is the point of this file.
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { DynamoDb } from '../src/adapters/local/db.js';
import * as k from '../src/core/keys.js';
import {
  activityToRow,
  claimToRow,
  ledgerRowToRow,
  notificationToRow,
  userToRow,
} from '../src/core/rows.js';
import { idsOf, usersOfOrg, usersWithRole } from '../src/core/audience.js';
import { rowToClaim, rowToOrg, rowToRequest, rowToStats, rowToStock } from '../src/core/rows.js';
import { seedDemoData } from '../src/core/seed.js';
import { makeTestDb } from './helpers.js';
import type { Claim } from '../src/core/types.js';

const NOW = '2026-12-16T12:00:00.000Z';

const claimFixtures: Claim[] = [
  {
    claimId: 'claim-1',
    requestId: 'req-a-blanket',
    centreId: 'centre-north',
    itemId: 'BLANKET',
    qty: 10,
    trimmedQty: 0,
    volunteerId: 'vol-demo',
    status: 'CLAIMED',
    createdAt: '2026-12-16T10:00:00.000Z',
    expiresAt: '2026-12-16T14:00:00.000Z',
  },
  {
    claimId: 'claim-2',
    requestId: 'req-a-blanket',
    centreId: 'centre-north',
    itemId: 'BLANKET',
    qty: 5,
    trimmedQty: 0,
    volunteerId: 'vol-demo',
    status: 'PICKED_UP',
    createdAt: '2026-12-16T11:00:00.000Z',
    expiresAt: '2026-12-16T15:00:00.000Z',
  },
  {
    claimId: 'claim-3',
    requestId: 'req-b-blanket',
    centreId: 'centre-south',
    itemId: 'BLANKET',
    qty: 8,
    trimmedQty: 0,
    volunteerId: 'vol-other',
    status: 'CLAIMED',
    // Already past its expiry at NOW: the sweep must find exactly this one.
    createdAt: '2026-12-16T06:00:00.000Z',
    expiresAt: '2026-12-16T09:00:00.000Z',
  },
];

describe('access patterns', () => {
  let db: DynamoDb;
  let cleanup: () => Promise<void>;

  beforeAll(async () => {
    const t = await makeTestDb('access');
    db = t.db;
    cleanup = t.cleanup;

    await seedDemoData(db, { now: NOW });

    await db.batchWrite([
      ...claimFixtures.map((c) => ({ kind: 'put' as const, item: claimToRow(c) })),
      // Extra staff, so patterns 22 and 23 are not proved by a single row each.
      {
        kind: 'put' as const,
        item: userToRow({ userId: 'admin-two', role: 'admin', name: 'Second Admin' }),
      },
      {
        kind: 'put' as const,
        item: userToRow({
          userId: 'shelter-a-two',
          role: 'shelter',
          name: 'Okhla Night Desk',
          orgId: 'shelter-a',
        }),
      },
      {
        kind: 'put' as const,
        item: userToRow({
          userId: 'shelter-b-one',
          role: 'shelter',
          name: 'Seelampur Desk',
          orgId: 'shelter-b',
        }),
      },
      {
        kind: 'put' as const,
        item: ledgerRowToRow({
          ledgerId: 'l-claim-1',
          centreId: 'centre-north',
          itemId: 'BLANKET',
          deltaAvailable: -10,
          deltaReserved: 10,
          reason: 'CLAIMED',
          refId: 'claim-1',
          ts: '2026-12-16T10:00:00.000Z',
        }),
      },
      {
        kind: 'put' as const,
        item: notificationToRow({
          notifId: 'n1',
          userId: 'vol-demo',
          message: 'Your claim is ready for pickup.',
          kind: 'CLAIM',
          read: false,
          ts: '2026-12-16T10:01:00.000Z',
        }),
      },
      {
        kind: 'put' as const,
        item: notificationToRow({
          notifId: 'n2',
          userId: 'vol-demo',
          message: 'Shelter confirmed delivery.',
          kind: 'DELIVERY',
          read: true,
          ts: '2026-12-16T11:30:00.000Z',
        }),
      },
      {
        kind: 'put' as const,
        item: activityToRow({
          activityId: 'a-recent',
          text: 'Demo Volunteer claimed 10 blankets.',
          type: 'CLAIM',
          ts: '2026-12-16T10:00:00.000Z',
          ttl: 2_000_000_000,
        }),
      },
    ]);
  });

  afterAll(async () => {
    await cleanup();
  });

  it('1. get org profile', async () => {
    const org = rowToOrg(await db.get(k.orgKey('centre-north')));
    expect(org.name).toContain('North Delhi');
    expect(org.type).toBe('centre');
  });

  it('2. list all centres, and all shelters, without a scan', async () => {
    const centres = await db.queryAll({ index: 'GSI2', pk: k.orgsOfTypePartition('centre') });
    const shelters = await db.queryAll({ index: 'GSI2', pk: k.orgsOfTypePartition('shelter') });
    expect(centres.map((c) => c.orgId).sort()).toEqual([
      'centre-lab',
      'centre-north',
      'centre-south',
    ]);
    expect(shelters).toHaveLength(5);
  });

  it('2b. list shelters in one area by sort-key prefix', async () => {
    const okhla = await db.queryAll({
      index: 'GSI2',
      pk: k.orgsOfTypePartition('shelter'),
      sk: { op: 'beginsWith', value: 'Okhla#' },
    });
    expect(okhla.map((o) => o.orgId).sort()).toEqual(['shelter-a', 'shelter-lab']);
  });

  it('3. get user profile', async () => {
    const user = await db.get<{ role: string }>(k.userKey('vol-demo'));
    expect(user?.role).toBe('volunteer');
  });

  it('4. list catalog items', async () => {
    const items = await db.queryAll({
      pk: 'CATALOG',
      sk: { op: 'beginsWith', value: k.catalogItemPrefix },
    });
    expect(items.map((i) => i.itemId).sort()).toEqual([
      'BLANKET',
      'JACKET-L',
      'SOCKS',
      'SWEATER-M',
    ]);
    expect(items.find((i) => i.itemId === 'BLANKET')?.nameHi).toBe('कंबल');
  });

  it('5. centre stock, all items', async () => {
    const stock = await db.queryAll({
      pk: k.orgKey('centre-north').PK,
      sk: { op: 'beginsWith', value: k.stockPrefix },
    });
    expect(stock).toHaveLength(4);
    expect(rowToStock(stock.find((s) => s.itemId === 'BLANKET')).available).toBe(60);
  });

  it('6. get one stock row', async () => {
    const stock = rowToStock(await db.get(k.stockKey('centre-south', 'SOCKS')));
    expect(stock.available).toBe(80);
  });

  it('7. which centres hold a given item', async () => {
    const holders = await db.queryAll({
      index: 'GSI1',
      pk: k.itemHoldersPartition('BLANKET'),
    });
    expect(holders.map((h) => h.centreId).sort()).toEqual([
      'centre-lab',
      'centre-north',
      'centre-south',
    ]);
  });

  it('8. list a shelter requests, newest first', async () => {
    const reqs = await db.queryAll({
      index: 'GSI1',
      pk: k.shelterRequestsPartition('shelter-a'),
      ascending: false,
    });
    expect(reqs).toHaveLength(1);
    expect(rowToRequest(reqs[0]).urgency).toBe('CRITICAL');
  });

  it('9. list all requests', async () => {
    const reqs = await db.queryAll({ index: 'GSI2', pk: 'REQ_ALL' });
    expect(reqs).toHaveLength(5);
  });

  it('9b. lab requests are identifiable so the board can hide them', async () => {
    const reqs = await db.queryAll({ index: 'GSI2', pk: 'REQ_ALL' });
    const visible = reqs.filter((r) => r.lab !== true);
    expect(visible).toHaveLength(4);
  });

  it('10. get one request', async () => {
    const req = rowToRequest(await db.get(k.requestKey('req-d-socks')));
    expect(req.qtyNeeded).toBe(100);
    expect(req.remaining).toBe(100);
  });

  it('11. get one claim', async () => {
    const claim = rowToClaim(await db.get(k.claimKey('claim-1')));
    expect(claim.qty).toBe(10);
  });

  it('12. list a volunteer claims', async () => {
    const claims = await db.queryAll({
      index: 'GSI1',
      pk: k.volunteerClaimsPartition('vol-demo'),
    });
    expect(claims.map((c) => c.claimId).sort()).toEqual(['claim-1', 'claim-2']);
  });

  it('13. list claims of a request', async () => {
    const claims = await db.queryAll({
      index: 'GSI2',
      pk: k.requestClaimsPartition('req-a-blanket'),
    });
    expect(claims).toHaveLength(2);
  });

  it('14. list claims of a centre', async () => {
    const claims = await db.queryAll({
      index: 'GSI4',
      pk: k.centreClaimsPartition('centre-north'),
    });
    expect(claims.map((c) => c.claimId).sort()).toEqual(['claim-1', 'claim-2']);
  });

  it('15. find expired CLAIMED claims, and only those', async () => {
    const due = await db.queryAll({
      index: 'GSI3',
      pk: 'OPEN_CLAIM',
      sk: { op: 'lt', value: NOW },
    });
    expect(due.map((c) => c.claimId)).toEqual(['claim-3']);
  });

  it('15b. a claim past CLAIMED is absent from the sparse index', async () => {
    const open = await db.queryAll({ index: 'GSI3', pk: 'OPEN_CLAIM' });
    expect(open.map((c) => c.claimId).sort()).toEqual(['claim-1', 'claim-3']);
    expect(open.map((c) => c.claimId)).not.toContain('claim-2');
  });

  it('16. centre ledger, newest first', async () => {
    const ledger = await db.queryAll({
      pk: k.orgKey('centre-north').PK,
      sk: { op: 'beginsWith', value: k.ledgerPrefix },
      ascending: false,
    });
    expect(ledger).toHaveLength(5);
    expect(ledger[0]?.refId).toBe('claim-1');
  });

  it('17. ledger rows for one claim, the proof trail', async () => {
    const trail = await db.queryAll({ index: 'GSI4', pk: k.ledgerRefPartition('claim-1') });
    expect(trail).toHaveLength(1);
    expect(trail[0]?.deltaReserved).toBe(10);
  });

  it('18. user notifications, newest first', async () => {
    const notifs = await db.queryAll({
      pk: k.userKey('vol-demo').PK,
      sk: { op: 'beginsWith', value: k.notifPrefix },
      ascending: false,
    });
    expect(notifs.map((n) => n.notifId)).toEqual(['n2', 'n1']);
  });

  it('19. recent activity, newest first with a limit', async () => {
    const recent = await db.queryAll({ pk: 'ACTIVITY', ascending: false, limit: 1 });
    expect(recent).toHaveLength(1);
    expect(recent[0]?.activityId).toBe('a-recent');
  });

  it('20. area weather', async () => {
    const weather = await db.get<{ coldBoost: number }>(k.areaKey('Okhla'));
    expect(weather?.coldBoost).toBe(0);
  });

  it('21. stats', async () => {
    const stats = rowToStats(await db.get(k.statsKey()));
    expect(stats).toEqual({ conflictsPrevented: 0, itemsDelivered: 0 });
  });

  it('22. every user holding a role, for "tell the admins"', async () => {
    const admins = await usersWithRole(db, 'admin');

    expect(idsOf(admins).sort()).toEqual(['admin-demo', 'admin-two']);
    // One partition, no scan, and nobody else's role leaks in.
    expect(admins.every((u) => u.role === 'admin')).toBe(true);
  });

  it('23. the users of one org, for "tell this shelter"', async () => {
    const staff = await usersOfOrg(db, 'shelter', 'shelter-a');

    // The org id leads the sort key, so this is a begins_with on the same
    // partition as pattern 22 rather than a second index.
    expect(idsOf(staff).sort()).toEqual(['shelter-a-two', 'shelter-demo']);
    expect(staff.every((u) => u.orgId === 'shelter-a')).toBe(true);

    // And a neighbouring org's staff are not swept up by the prefix.
    expect(idsOf(await usersOfOrg(db, 'shelter', 'shelter-b'))).toEqual(['shelter-b-one']);
    expect(await usersOfOrg(db, 'shelter', 'shelter-zzz')).toEqual([]);
  });
});
