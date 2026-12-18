/**
 * The admin's Stock and Deliveries pages: GET /admin/stock, GET /admin/deliveries.
 *
 * Authz for both lives in the table in admin.test.ts. Here: the figures add up
 * to the seeded stock, they follow a real claim, and Proof Lab rows stay out
 * (AGENTS.md rule 13).
 */

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { DynamoDb } from '../src/adapters/local/db.js';
import { FakeClock } from '../src/adapters/local/fake-clock.js';
import { resetDemoData } from '../src/core/seed.js';
import { DEMO, makeTestApp, makeTestDb, type TestApp } from './helpers.js';
import { jpegBytes } from './storage-contract.js';

const NOW = '2026-12-16T12:00:00.000Z';

type Who = { userId: string; role: 'volunteer' | 'shelter' | 'centre' | 'admin'; orgId?: string };
const VOL: Who = { userId: 'vol-demo', role: 'volunteer' };
const LAB_VOL: Who = { userId: 'vol-lab', role: 'volunteer' };
const CENTRE: Who = { userId: 'centre-demo', role: 'centre', orgId: 'centre-north' };
const SHELTER: Who = { userId: 'shelter-demo', role: 'shelter', orgId: 'shelter-a' };

interface ItemStock {
  itemId: string;
  available: number;
  reserved: number;
}
interface CentreStock extends ItemStock {
  centreId: string;
  items: ItemStock[];
}

describe('admin read views', () => {
  let db: DynamoDb;
  let cleanup: () => Promise<void>;
  let t: TestApp;
  let clock: FakeClock;

  beforeAll(async () => {
    const h = await makeTestDb('admin-views');
    db = h.db;
    cleanup = h.cleanup;
    clock = new FakeClock(NOW);
    t = await makeTestApp({ db, clock, tag: 'admin-views', claimTtlSeconds: 900 });
  });

  afterAll(async () => {
    await t.close();
    await cleanup();
  });

  beforeEach(async () => {
    clock.set(NOW);
    await resetDemoData(db, { now: NOW });
  });

  const get = async (url: string) =>
    t.app.inject({ method: 'GET', url, headers: await t.authHeader(DEMO.admin.userId, 'admin') });

  async function claim(
    who: Who,
    claimId: string,
    requestId: string,
    centreId: string,
    qty: number,
  ) {
    const res = await t.app.inject({
      method: 'POST',
      url: '/claims',
      headers: await t.authHeader(who.userId, who.role, who.orgId),
      payload: { claimId, requestId, centreId, qty },
    });
    expect(res.statusCode, res.body).toBe(201);
  }

  async function advance(claimId: string, status: string, who: Who, proofKey?: string) {
    const res = await t.app.inject({
      method: 'PATCH',
      url: `/claims/${claimId}/status`,
      headers: await t.authHeader(who.userId, who.role, who.orgId),
      payload: { status, ...(proofKey ? { proofKey } : {}) },
    });
    expect(res.statusCode, res.body).toBe(200);
  }

  async function uploadProof(claimId: string): Promise<string> {
    const urlRes = await t.app.inject({
      method: 'POST',
      url: '/uploads/proof-url',
      headers: await t.authHeader(VOL.userId, VOL.role),
      payload: { claimId, contentType: 'image/jpeg' },
    });
    expect(urlRes.statusCode, urlRes.body).toBe(201);
    const { url, key } = urlRes.json();
    const put = await t.app.inject({
      method: 'PUT',
      url: url.replace('http://api.test', ''),
      headers: { 'content-type': 'image/jpeg' },
      payload: jpegBytes(4096),
    });
    expect(put.statusCode).toBe(200);
    return key;
  }

  /* ---------------------------------------------------------------- stock */

  it('lists every real centre, and the totals are the sum of the centres', async () => {
    const res = await get('/admin/stock');
    expect(res.statusCode).toBe(200);
    const body = res.json();

    const ids = body.centres.map((c: CentreStock) => c.centreId).sort();
    expect(ids).toEqual(['centre-north', 'centre-south']);

    const north = body.centres.find((c: CentreStock) => c.centreId === 'centre-north');
    expect(north.items).toEqual([
      { itemId: 'BLANKET', available: 60, reserved: 0 },
      { itemId: 'JACKET-L', available: 40, reserved: 0 },
      { itemId: 'SOCKS', available: 100, reserved: 0 },
      { itemId: 'SWEATER-M', available: 30, reserved: 0 },
    ]);
    expect(north.available).toBe(230);

    expect(body.byItem).toEqual([
      { itemId: 'BLANKET', available: 105, reserved: 0 },
      { itemId: 'JACKET-L', available: 75, reserved: 0 },
      { itemId: 'SOCKS', available: 180, reserved: 0 },
      { itemId: 'SWEATER-M', available: 55, reserved: 0 },
    ]);
    // 230 north + 185 south; the lab centre's 10 blankets are not in it.
    expect(body.available).toBe(415);
    expect(body.reserved).toBe(0);
    expect(body.sampleData).toBe(true);
  });

  it('follows a claim: available moves into reserved, the total does not change', async () => {
    await claim(VOL, 'av-stock', 'req-a-blanket', 'centre-north', 10);

    const body = (await get('/admin/stock')).json();
    const north = body.centres.find((c: CentreStock) => c.centreId === 'centre-north');
    expect(north.items.find((i: ItemStock) => i.itemId === 'BLANKET')).toEqual({
      itemId: 'BLANKET',
      available: 50,
      reserved: 10,
    });
    expect(body.byItem.find((i: ItemStock) => i.itemId === 'BLANKET')).toEqual({
      itemId: 'BLANKET',
      available: 95,
      reserved: 10,
    });
    expect(body.available + body.reserved).toBe(415);
  });

  /* ----------------------------------------------------------- deliveries */

  it('is empty before anyone has claimed anything', async () => {
    const res = await get('/admin/deliveries');
    expect(res.statusCode).toBe(200);
    expect(res.json().deliveries).toEqual([]);
  });

  it('shows from, to, who, status and every timestamp of a confirmed delivery', async () => {
    await claim(VOL, 'av-full', 'req-a-blanket', 'centre-north', 20);
    await advance('av-full', 'PICKED_UP', CENTRE);
    await advance('av-full', 'IN_TRANSIT', VOL);
    const key = await uploadProof('av-full');
    clock.advanceMinutes(30);
    await advance('av-full', 'DELIVERED', VOL, key);
    clock.advanceMinutes(10);
    await advance('av-full', 'CONFIRMED', SHELTER);

    const [row] = (await get('/admin/deliveries')).json().deliveries;
    expect(row).toEqual({
      claimId: 'av-full',
      requestId: 'req-a-blanket',
      itemId: 'BLANKET',
      qty: 20,
      status: 'CONFIRMED',
      urgency: 'CRITICAL',
      centreId: 'centre-north',
      centreName: 'North Delhi Donation Centre (sample)',
      shelterId: 'shelter-a',
      shelterName: expect.any(String),
      volunteerId: 'vol-demo',
      volunteerName: 'Demo Volunteer (sample)',
      claimedAt: NOW,
      deliveredAt: '2026-12-16T12:30:00.000Z',
      confirmedAt: '2026-12-16T12:40:00.000Z',
      hasProof: true,
    });
    expect(row.shelterName).not.toBe('shelter-a');
  });

  it('lists newest movement first and leaves Proof Lab claims out', async () => {
    await claim(VOL, 'av-old', 'req-a-blanket', 'centre-north', 5);
    clock.advanceMinutes(5);
    await claim(VOL, 'av-new', 'req-b-blanket', 'centre-south', 5);
    await claim(LAB_VOL, 'av-lab', 'req-lab-blanket', 'centre-lab', 1);

    const rows = (await get('/admin/deliveries')).json().deliveries;
    expect(rows.map((r: { claimId: string }) => r.claimId)).toEqual(['av-new', 'av-old']);
    expect(rows.every((r: { status: string }) => r.status === 'CLAIMED')).toBe(true);
    expect(rows[0].deliveredAt).toBeUndefined();
    expect(rows[0].confirmedAt).toBeUndefined();
  });
});
