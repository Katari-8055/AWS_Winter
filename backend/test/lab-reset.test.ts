/**
 * Phase 6 item 1: POST /lab/reset.
 *
 * The Proof Lab is the signature demo, and a presenter will press this button
 * between runs and sometimes twice by accident. What matters is that it puts
 * the lab back EXACTLY and touches nothing else: a reset that quietly wiped
 * the request a shelter had just posted would lose the demo, not save it.
 */

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { DynamoDb } from '../src/adapters/local/db.js';
import { FakeClock } from '../src/adapters/local/fake-clock.js';
import { resetDemoData } from '../src/core/seed.js';
import * as k from '../src/core/keys.js';
import { rowToClaim, rowToRequest, rowToStock } from '../src/core/rows.js';
import { DEMO, makeTestApp, makeTestDb, type TestApp } from './helpers.js';

const NOW = '2026-12-16T12:00:00.000Z';
const LAB_CENTRE = 'centre-lab';
const LAB_REQ = 'req-lab-blanket';

describe('POST /lab/reset', () => {
  let db: DynamoDb;
  let cleanup: () => Promise<void>;
  let t: TestApp;
  let clock: FakeClock;

  beforeAll(async () => {
    const h = await makeTestDb('labreset');
    db = h.db;
    cleanup = h.cleanup;
    clock = new FakeClock(NOW);
    t = await makeTestApp({ db, clock, tag: 'labreset' });
  });

  afterAll(async () => {
    await t.close();
    await cleanup();
  });

  beforeEach(async () => {
    clock.set(NOW);
    await resetDemoData(db, { now: NOW });
  });

  const asAdmin = () => t.authHeader(DEMO.admin.userId, 'admin');
  const asLabVolunteer = () => t.authHeader('vol-lab', 'volunteer');

  const labStock = async () => {
    const rows = await db.queryAll({
      pk: k.orgKey(LAB_CENTRE).PK,
      sk: { op: 'beginsWith', value: k.stockPrefix },
    });
    return rows.map(rowToStock);
  };

  const labClaims = async () => {
    const rows = await db.queryAll({ index: 'GSI2', pk: k.requestClaimsPartition(LAB_REQ) });
    return rows.map(rowToClaim);
  };

  const labRequest = async () => {
    const row = await db.get(k.requestKey(LAB_REQ));
    return rowToRequest(row);
  };

  /** Claims the whole lab stock, which is what the Proof Lab's winner does. */
  const winTheLabRace = async () => {
    const res = await t.app.inject({
      method: 'POST',
      url: '/claims',
      headers: await asLabVolunteer(),
      payload: { claimId: crypto.randomUUID(), requestId: LAB_REQ, centreId: LAB_CENTRE, qty: 10 },
    });
    expect(res.statusCode).toBe(201);
    return res.json().claim.claimId as string;
  };

  it('restores stock and clears the claim after a race has been run', async () => {
    await winTheLabRace();

    const spent = await labStock();
    expect(spent).toEqual([
      expect.objectContaining({ itemId: 'BLANKET', available: 0, reserved: 10 }),
    ]);
    expect(await labClaims()).toHaveLength(1);

    const res = await t.app.inject({
      method: 'POST',
      url: '/lab/reset',
      headers: await asAdmin(),
    });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ claimsCleared: 1, lab: true, sampleData: true });

    expect(await labStock()).toEqual([
      expect.objectContaining({ itemId: 'BLANKET', available: 10, reserved: 0, lab: true }),
    ]);
    expect(await labClaims()).toHaveLength(0);
    expect(await labRequest()).toMatchObject({ qtyNeeded: 20, remaining: 20, confirmedQty: 0 });
  });

  it('is idempotent: resetting an untouched lab changes nothing', async () => {
    const before = await labStock();

    const first = await t.app.inject({
      method: 'POST',
      url: '/lab/reset',
      headers: await asAdmin(),
    });
    expect(first.json().claimsCleared).toBe(0);

    clock.set('2026-12-16T12:00:05.000Z');
    const second = await t.app.inject({
      method: 'POST',
      url: '/lab/reset',
      headers: await asAdmin(),
    });
    expect(second.json().claimsCleared).toBe(0);

    expect(await labStock()).toEqual(before);
    expect(await labClaims()).toHaveLength(0);
  });

  it('lets the same race be run again straight afterwards', async () => {
    await winTheLabRace();
    await t.app.inject({ method: 'POST', url: '/lab/reset', headers: await asAdmin() });

    // The whole point: a second run must behave exactly like the first.
    await winTheLabRace();
    expect(await labStock()).toEqual([
      expect.objectContaining({ itemId: 'BLANKET', available: 0, reserved: 10 }),
    ]);
  });

  it('writes a ledger row for the stock it returns, and none when nothing moved', async () => {
    await winTheLabRace();
    clock.set('2026-12-16T12:01:00.000Z');
    await t.app.inject({ method: 'POST', url: '/lab/reset', headers: await asAdmin() });

    const ledger = await db.queryAll({
      pk: k.orgKey(LAB_CENTRE).PK,
      sk: { op: 'beginsWith', value: k.ledgerPrefix },
    });
    const adjustments = ledger
      .map((r) => r as { reason?: string; deltaAvailable?: number; deltaReserved?: number })
      .filter((r) => r.reason === 'ADJUSTMENT');

    // Rule 10: the movement is recorded, not silently applied.
    expect(adjustments).toHaveLength(1);
    expect(adjustments[0]).toMatchObject({ deltaAvailable: 10, deltaReserved: -10 });

    // A reset that moves nothing must not add a row.
    clock.set('2026-12-16T12:02:00.000Z');
    await t.app.inject({ method: 'POST', url: '/lab/reset', headers: await asAdmin() });
    const after = await db.queryAll({
      pk: k.orgKey(LAB_CENTRE).PK,
      sk: { op: 'beginsWith', value: k.ledgerPrefix },
    });
    expect(after.filter((r) => (r as { reason?: string }).reason === 'ADJUSTMENT')).toHaveLength(1);
  });

  it('reopens a lab request that was cancelled', async () => {
    await t.app.inject({
      method: 'POST',
      url: `/requests/${LAB_REQ}/cancel`,
      headers: await asAdmin(),
    });
    expect((await labRequest()).cancelledAt).toBeTruthy();

    await t.app.inject({ method: 'POST', url: '/lab/reset', headers: await asAdmin() });

    const reopened = await labRequest();
    expect(reopened.cancelledAt).toBeUndefined();
    expect(reopened.remaining).toBe(20);
    // And it is claimable again, which cancelledAt would otherwise block.
    await winTheLabRace();
  });

  it('leaves real centres, requests and claims completely alone', async () => {
    const realStockBefore = await db.queryAll({
      pk: k.orgKey('centre-north').PK,
      sk: { op: 'beginsWith', value: k.stockPrefix },
    });
    const realRequestBefore = await db.get(k.requestKey('req-a-blanket'));

    const claimed = await t.app.inject({
      method: 'POST',
      url: '/claims',
      headers: await t.authHeader(DEMO.volunteer.userId, 'volunteer'),
      payload: {
        claimId: crypto.randomUUID(),
        requestId: 'req-a-blanket',
        centreId: 'centre-north',
        qty: 5,
      },
    });
    expect(claimed.statusCode).toBe(201);
    const realClaimId = claimed.json().claim.claimId as string;

    await t.app.inject({ method: 'POST', url: '/lab/reset', headers: await asAdmin() });

    // The volunteer's real delivery survived.
    expect(await db.get(k.claimKey(realClaimId))).toBeTruthy();
    const realStockAfter = await db.queryAll({
      pk: k.orgKey('centre-north').PK,
      sk: { op: 'beginsWith', value: k.stockPrefix },
    });
    expect(realStockAfter).toEqual(realStockBefore.map(() => expect.anything()));
    expect(
      realStockAfter.map((r) => rowToStock(r)).find((s) => s.itemId === 'BLANKET'),
    ).toMatchObject({ available: 55, reserved: 5 });
    expect(await db.get(k.requestKey('req-a-blanket'))).not.toEqual(realRequestBefore);
  });

  it('is open to a volunteer, who is the person the guarantee protects', async () => {
    /*
     * Deliberate: a volunteer who could fire the burst but not reset it would
     * get exactly one run. The route takes no input, so there is nothing to
     * steer at real data.
     */
    await winTheLabRace();
    const res = await t.app.inject({
      method: 'POST',
      url: '/lab/reset',
      headers: await asLabVolunteer(),
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().claimsCleared).toBe(1);
    expect(await labStock()).toEqual([
      expect.objectContaining({ itemId: 'BLANKET', available: 10, reserved: 0 }),
    ]);
  });

  it('is closed to a centre, a shelter and an anonymous caller', async () => {
    for (const principal of [DEMO.centre, DEMO.shelter]) {
      const orgId = 'orgId' in principal ? principal.orgId : undefined;
      for (const url of ['/lab/reset', '/lab/state']) {
        const res = await t.app.inject({
          method: url === '/lab/state' ? 'GET' : 'POST',
          url,
          headers: await t.authHeader(principal.userId, principal.role, orgId),
        });
        expect(res.statusCode, `${principal.role} ${url}`).toBe(403);
      }
    }

    expect((await t.app.inject({ method: 'POST', url: '/lab/reset' })).statusCode).toBe(401);
    expect((await t.app.inject({ method: 'GET', url: '/lab/state' })).statusCode).toBe(401);
  });

  it('reports the lab state to a volunteer without exposing a real centre', async () => {
    await winTheLabRace();

    const res = await t.app.inject({
      method: 'GET',
      url: '/lab/state',
      headers: await asLabVolunteer(),
    });

    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body).toMatchObject({ centreId: LAB_CENTRE, lab: true, sampleData: true });
    expect(body.stock).toEqual([
      expect.objectContaining({ itemId: 'BLANKET', available: 0, reserved: 10 }),
    ]);
    expect(body.request).toMatchObject({ reqId: LAB_REQ, qtyNeeded: 20 });

    // Only the lab centre is ever reported, whatever else the table holds.
    expect(body.stock.every((s: { centreId: string }) => s.centreId === LAB_CENTRE)).toBe(true);
  });

  it('works even when the whole-table demo reset is turned off', async () => {
    // /admin/reset-demo is 404 without the flag; the Proof Lab must not be.
    const guarded = await makeTestApp({ db, clock, tag: 'labreset2', allowDemoReset: false });
    try {
      const res = await guarded.app.inject({
        method: 'POST',
        url: '/lab/reset',
        headers: await guarded.authHeader(DEMO.admin.userId, 'admin'),
      });
      expect(res.statusCode).toBe(200);

      const off = await guarded.app.inject({
        method: 'POST',
        url: '/admin/reset-demo',
        headers: await guarded.authHeader(DEMO.admin.userId, 'admin'),
      });
      expect(off.statusCode).toBe(404);
    } finally {
      await guarded.close();
    }
  });
});
