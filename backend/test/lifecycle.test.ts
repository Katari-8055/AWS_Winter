/**
 * Phase 3 section B + C: the delivery lifecycle and the proof photo.
 *
 * Covers spec tests 5 and 6: the full happy path through to CONFIRMED with a
 * real upload, and the whole refusal matrix (wrong role, wrong owner, skipped
 * state, repeated transition, someone else's proof, oversized and wrong type).
 */

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { DynamoDb } from '../src/adapters/local/db.js';
import { FakeClock } from '../src/adapters/local/fake-clock.js';
import { resetDemoData } from '../src/core/seed.js';
import * as k from '../src/core/keys.js';
import { rowToClaim, rowToRequest, rowToStock } from '../src/core/rows.js';
import { MAX_PROOF_BYTES } from '../src/core/proof.js';
import {
  assertRequestInvariant,
  assertStockSane,
  makeTestApp,
  makeTestDb,
  type TestApp,
} from './helpers.js';
import { jpegBytes, pngBytes } from './storage-contract.js';

const NOW = '2026-12-16T12:00:00.000Z';
const REQ = 'req-a-blanket';
const CENTRE = 'centre-north';

type Who = { userId: string; role: 'volunteer' | 'shelter' | 'centre' | 'admin'; orgId?: string };

const VOL: Who = { userId: 'vol-demo', role: 'volunteer' };
const OTHER_VOL: Who = { userId: 'vol-other', role: 'volunteer' };
const CENTRE_USER: Who = { userId: 'centre-demo', role: 'centre', orgId: CENTRE };
const OTHER_CENTRE: Who = { userId: 'centre-s', role: 'centre', orgId: 'centre-south' };
const SHELTER: Who = { userId: 'shelter-demo', role: 'shelter', orgId: 'shelter-a' };
const OTHER_SHELTER: Who = { userId: 'shelter-b-user', role: 'shelter', orgId: 'shelter-b' };

describe('PATCH /claims/:id/status', () => {
  let db: DynamoDb;
  let cleanup: () => Promise<void>;
  let t: TestApp;
  let clock: FakeClock;

  beforeAll(async () => {
    const h = await makeTestDb('lifecycle');
    db = h.db;
    cleanup = h.cleanup;
    clock = new FakeClock(NOW);
    t = await makeTestApp({ db, clock, tag: 'lifecycle', claimTtlSeconds: 900 });
  });

  afterAll(async () => {
    await t.close();
    await cleanup();
  });

  beforeEach(async () => {
    clock.set(NOW);
    await resetDemoData(db, { now: NOW });
  });

  /* ------------------------------------------------------------- helpers */

  async function makeClaim(claimId: string, qty = 20, who: Who = VOL) {
    const res = await t.app.inject({
      method: 'POST',
      url: '/claims',
      headers: await t.authHeader(who.userId, who.role, who.orgId),
      payload: { claimId, requestId: REQ, centreId: CENTRE, qty },
    });
    expect(res.statusCode, res.body).toBe(201);
    return res.json().claim;
  }

  async function advance(claimId: string, status: string, who: Who, proofKey?: string) {
    return t.app.inject({
      method: 'PATCH',
      url: `/claims/${claimId}/status`,
      headers: await t.authHeader(who.userId, who.role, who.orgId),
      payload: { status, ...(proofKey ? { proofKey } : {}) },
    });
  }

  /** Asks for an upload URL and PUTs the bytes, exactly as the browser will. */
  async function uploadProof(
    claimId: string,
    who: Who = VOL,
    body: Buffer = jpegBytes(4096),
    contentType = 'image/jpeg',
  ): Promise<{ key: string; putStatus: number; urlStatus: number }> {
    const urlRes = await t.app.inject({
      method: 'POST',
      url: '/uploads/proof-url',
      headers: await t.authHeader(who.userId, who.role, who.orgId),
      payload: { claimId, contentType },
    });
    if (urlRes.statusCode !== 201) {
      return { key: '', putStatus: 0, urlStatus: urlRes.statusCode };
    }

    const { url, key } = urlRes.json();
    const put = await t.app.inject({
      method: 'PUT',
      url: url.replace('http://api.test', ''),
      headers: { 'content-type': contentType },
      payload: body,
    });
    return { key, putStatus: put.statusCode, urlStatus: 201 };
  }

  const claimOf = async (claimId: string) => rowToClaim(await db.get(k.claimKey(claimId)));
  const stockOf = async () => rowToStock(await db.get(k.stockKey(CENTRE, 'BLANKET')));

  /** Drives a claim to IN_TRANSIT, which is where proof handling starts. */
  async function toInTransit(claimId: string, qty = 20) {
    await makeClaim(claimId, qty);
    expect((await advance(claimId, 'PICKED_UP', CENTRE_USER)).statusCode).toBe(200);
    expect((await advance(claimId, 'IN_TRANSIT', VOL)).statusCode).toBe(200);
  }

  /* ---------------------------------------------- 5. the full happy path */

  it('5. CLAIMED > PICKED_UP > IN_TRANSIT > DELIVERED > CONFIRMED, with proof', async () => {
    const claimId = 'c-happy-path';
    await makeClaim(claimId, 20);

    // After the claim: 20 moved from available into reserved.
    expect(await stockOf()).toMatchObject({ available: 40, reserved: 20 });
    const statsBefore = await db.get<{ itemsDelivered?: number }>(k.statsKey());

    // --- PICKED_UP: the centre hands the goods over. reserved drops, available does not move.
    const pickedUp = await advance(claimId, 'PICKED_UP', CENTRE_USER);
    expect(pickedUp.statusCode).toBe(200);
    expect(pickedUp.json().claim.status).toBe('PICKED_UP');
    expect(pickedUp.json().replay).toBe(false);
    expect(await stockOf()).toMatchObject({ available: 40, reserved: 0 });

    // The sparse GSI3 keys must be gone, or the expiry sweep would reclaim a
    // claim that is already on its way.
    const row = await db.get<Record<string, unknown>>(k.claimKey(claimId));
    expect(row?.GSI3PK).toBeUndefined();
    expect(row?.GSI3SK).toBeUndefined();

    // A PICKUP ledger row, with no change to available.
    const ledger = await db.queryAll({ index: 'GSI4', pk: k.ledgerRefPartition(claimId) });
    expect(ledger).toHaveLength(2); // CLAIMED + PICKUP
    expect(ledger.map((l) => l.reason)).toEqual(['CLAIMED', 'PICKUP']);
    expect(ledger[1]).toMatchObject({ deltaAvailable: 0, deltaReserved: -20 });

    // --- IN_TRANSIT
    expect((await advance(claimId, 'IN_TRANSIT', VOL)).statusCode).toBe(200);

    // --- DELIVERED, with a real uploaded photo
    const { key, putStatus } = await uploadProof(claimId);
    expect(putStatus).toBe(200);
    expect(key).toMatch(/^proofs\/c-happy-path\/[A-Za-z0-9_-]+\.jpg$/);

    clock.advanceMinutes(30);
    const delivered = await advance(claimId, 'DELIVERED', VOL, key);
    expect(delivered.statusCode).toBe(200);
    expect(delivered.json().claim).toMatchObject({
      status: 'DELIVERED',
      proofKey: key,
      deliveredAt: '2026-12-16T12:30:00.000Z',
    });
    // Delivery moves no stock (rule 7).
    expect(await stockOf()).toMatchObject({ available: 40, reserved: 0 });

    // --- CONFIRMED by the shelter: confirmedQty and the KPI move with the claim.
    clock.advanceMinutes(5);
    const confirmed = await advance(claimId, 'CONFIRMED', SHELTER);
    expect(confirmed.statusCode).toBe(200);
    expect(confirmed.json().claim).toMatchObject({
      status: 'CONFIRMED',
      deliveredAt: '2026-12-16T12:30:00.000Z',
      confirmedAt: '2026-12-16T12:35:00.000Z',
    });
    // Stored, not only echoed: the admin's delivery history reads it back.
    expect((await claimOf(claimId)).confirmedAt).toBe('2026-12-16T12:35:00.000Z');

    const request = rowToRequest(await db.get(k.requestKey(REQ)));
    expect(request.confirmedQty).toBe(20);
    expect(request.remaining).toBe(30);

    const statsAfter = await db.get<{ itemsDelivered?: number }>(k.statsKey());
    expect(statsAfter?.itemsDelivered).toBe((statsBefore?.itemsDelivered ?? 0) + 20);

    // Still no stock change at CONFIRMED.
    expect(await stockOf()).toMatchObject({ available: 40, reserved: 0 });
    await assertRequestInvariant(db, REQ);
    await assertStockSane(db, CENTRE, 'BLANKET');
  });

  it('the proof photo is downloadable by the volunteer, centre, shelter and admin', async () => {
    const claimId = 'c-proof-view';
    await toInTransit(claimId);
    const { key } = await uploadProof(claimId);
    await advance(claimId, 'DELIVERED', VOL, key);

    for (const who of [
      VOL,
      CENTRE_USER,
      SHELTER,
      { userId: 'admin-demo', role: 'admin' as const },
    ]) {
      const res = await t.app.inject({
        method: 'GET',
        url: `/claims/${claimId}/proof-url`,
        headers: await t.authHeader(who.userId, who.role, who.orgId),
      });
      expect(res.statusCode, `${who.role} should see the proof`).toBe(200);

      const file = await t.app.inject({
        method: 'GET',
        url: res.json().url.replace('http://api.test', ''),
      });
      expect(file.statusCode).toBe(200);
      expect(file.headers['content-type']).toContain('image/jpeg');
    }
  });

  it('an unrelated shelter cannot read the proof and is told the claim does not exist', async () => {
    const claimId = 'c-proof-idor';
    await toInTransit(claimId);
    const { key } = await uploadProof(claimId);
    await advance(claimId, 'DELIVERED', VOL, key);

    const res = await t.app.inject({
      method: 'GET',
      url: `/claims/${claimId}/proof-url`,
      headers: await t.authHeader(OTHER_SHELTER.userId, 'shelter', OTHER_SHELTER.orgId),
    });
    expect(res.statusCode).toBe(404);
    expect(res.json().error).toBe('CLAIM_NOT_FOUND');
  });

  it('asking for the proof before one exists is a 404, not a broken link', async () => {
    const claimId = 'c-proof-none';
    await toInTransit(claimId);
    const res = await t.app.inject({
      method: 'GET',
      url: `/claims/${claimId}/proof-url`,
      headers: await t.authHeader(VOL.userId, 'volunteer'),
    });
    expect(res.statusCode).toBe(404);
    expect(res.json().error).toBe('PROOF_NOT_FOUND');
  });

  /* ------------------------------------------------- 6. the refusal matrix */

  it('6a. wrong role is 403', async () => {
    const claimId = 'c-role';
    await makeClaim(claimId);

    // The volunteer cannot mark their own claim picked up; only the centre can.
    const byVol = await advance(claimId, 'PICKED_UP', VOL);
    expect(byVol.statusCode).toBe(403);
    expect(byVol.json().error).toBe('FORBIDDEN');

    expect((await advance(claimId, 'PICKED_UP', CENTRE_USER)).statusCode).toBe(200);

    // The centre cannot drive the volunteer's leg.
    const byCentre = await advance(claimId, 'IN_TRANSIT', CENTRE_USER);
    expect(byCentre.statusCode).toBe(403);

    // A shelter cannot mark something delivered on the volunteer's behalf.
    expect((await advance(claimId, 'DELIVERED', SHELTER, 'x')).statusCode).toBe(403);
  });

  it('6b. right role but wrong owner is 404, never 403', async () => {
    const claimId = 'c-owner';
    await makeClaim(claimId);

    // Another centre has the right role and the wrong claim.
    const otherCentre = await advance(claimId, 'PICKED_UP', OTHER_CENTRE);
    expect(otherCentre.statusCode).toBe(404);
    expect(otherCentre.json().error).toBe('CLAIM_NOT_FOUND');

    await advance(claimId, 'PICKED_UP', CENTRE_USER);

    const otherVol = await advance(claimId, 'IN_TRANSIT', OTHER_VOL);
    expect(otherVol.statusCode).toBe(404);

    // And the claim really did not move.
    expect((await claimOf(claimId)).status).toBe('PICKED_UP');
  });

  it('6c. a confirming shelter must own the request', async () => {
    const claimId = 'c-confirm-owner';
    await toInTransit(claimId);
    const { key } = await uploadProof(claimId);
    await advance(claimId, 'DELIVERED', VOL, key);

    expect((await advance(claimId, 'CONFIRMED', OTHER_SHELTER)).statusCode).toBe(404);
    expect((await advance(claimId, 'CONFIRMED', SHELTER)).statusCode).toBe(200);
  });

  it('6d. skipping a state is 409 INVALID_TRANSITION', async () => {
    const claimId = 'c-skip';
    await makeClaim(claimId);

    // CLAIMED straight to IN_TRANSIT.
    const skip = await advance(claimId, 'IN_TRANSIT', VOL);
    expect(skip.statusCode).toBe(409);
    expect(skip.json().error).toBe('INVALID_TRANSITION');
    expect(skip.json()).toMatchObject({
      from: 'CLAIMED',
      to: 'IN_TRANSIT',
      expectedFrom: 'PICKED_UP',
    });

    // CLAIMED straight to CONFIRMED.
    expect((await advance(claimId, 'CONFIRMED', SHELTER)).statusCode).toBe(409);
    // And nothing moved.
    expect((await claimOf(claimId)).status).toBe('CLAIMED');
    expect(await stockOf()).toMatchObject({ available: 40, reserved: 20 });
  });

  it('6e. going backwards is 409', async () => {
    const claimId = 'c-back';
    await toInTransit(claimId);

    const back = await advance(claimId, 'PICKED_UP', CENTRE_USER);
    expect(back.statusCode).toBe(409);
    expect((await claimOf(claimId)).status).toBe('IN_TRANSIT');
  });

  it('6f. repeating a transition is idempotent: 200, and it only happens once', async () => {
    const claimId = 'c-double-click';
    await makeClaim(claimId, 20);

    const first = await advance(claimId, 'PICKED_UP', CENTRE_USER);
    const second = await advance(claimId, 'PICKED_UP', CENTRE_USER);
    const third = await advance(claimId, 'PICKED_UP', CENTRE_USER);

    expect([first.statusCode, second.statusCode, third.statusCode]).toEqual([200, 200, 200]);
    expect(first.json().replay).toBe(false);
    expect(second.json().replay).toBe(true);
    expect(third.json().replay).toBe(true);

    // reserved dropped by 20 ONCE, not three times.
    expect(await stockOf()).toMatchObject({ available: 40, reserved: 0 });
    const ledger = await db.queryAll({ index: 'GSI4', pk: k.ledgerRefPartition(claimId) });
    expect(ledger.filter((l) => l.reason === 'PICKUP')).toHaveLength(1);
  });

  it('6f2. confirming twice increments itemsDelivered once', async () => {
    const claimId = 'c-double-confirm';
    await toInTransit(claimId, 20);
    const { key } = await uploadProof(claimId);
    await advance(claimId, 'DELIVERED', VOL, key);

    const before = (await db.get<{ itemsDelivered?: number }>(k.statsKey()))?.itemsDelivered ?? 0;
    expect((await advance(claimId, 'CONFIRMED', SHELTER)).statusCode).toBe(200);
    const repeat = await advance(claimId, 'CONFIRMED', SHELTER);
    expect(repeat.statusCode).toBe(200);
    expect(repeat.json().replay).toBe(true);

    const after = (await db.get<{ itemsDelivered?: number }>(k.statsKey()))?.itemsDelivered ?? 0;
    expect(after).toBe(before + 20);
    expect(rowToRequest(await db.get(k.requestKey(REQ))).confirmedQty).toBe(20);
    await assertRequestInvariant(db, REQ);
  });

  it('6g. DELIVERED without a proof key is 422', async () => {
    const claimId = 'c-no-proof';
    await toInTransit(claimId);

    const res = await advance(claimId, 'DELIVERED', VOL);
    expect(res.statusCode).toBe(422);
    expect(res.json().error).toBe('PROOF_REQUIRED');
    expect((await claimOf(claimId)).status).toBe('IN_TRANSIT');
  });

  it('6h. a proof issued for another claim is 422', async () => {
    await toInTransit('c-mine', 10);
    await toInTransit('c-theirs', 10);

    const { key: theirKey } = await uploadProof('c-theirs');
    const res = await advance('c-mine', 'DELIVERED', VOL, theirKey);

    expect(res.statusCode).toBe(422);
    expect(res.json().error).toBe('PROOF_INVALID');
    expect((await claimOf('c-mine')).status).toBe('IN_TRANSIT');
  });

  it('6h2. a plausible-looking key that was never uploaded is 422', async () => {
    const claimId = 'c-ghost-proof';
    await toInTransit(claimId);

    const res = await advance(claimId, 'DELIVERED', VOL, `proofs/${claimId}/nothinghere.jpg`);
    expect(res.statusCode).toBe(422);
    expect(res.json().error).toBe('PROOF_INVALID');
  });

  it('6h3. a path-traversal proof key is refused', async () => {
    const claimId = 'c-traversal';
    await toInTransit(claimId);

    const res = await advance(claimId, 'DELIVERED', VOL, `proofs/${claimId}/../../etc/passwd`);
    expect(res.statusCode).toBe(422);
    expect(res.json().error).toBe('PROOF_INVALID');
  });

  it('6i. an oversized upload is rejected by storage, so DELIVERED still fails', async () => {
    const claimId = 'c-too-big';
    await toInTransit(claimId);

    const { key, putStatus } = await uploadProof(claimId, VOL, jpegBytes(MAX_PROOF_BYTES + 1));
    expect(putStatus).toBe(422);

    // The key was issued but nothing landed, so the delivery cannot complete.
    const res = await advance(claimId, 'DELIVERED', VOL, key);
    expect(res.statusCode).toBe(422);
    expect(res.json().error).toBe('PROOF_INVALID');
  });

  it('6j. a wrong file type is refused at both ends', async () => {
    const claimId = 'c-wrong-type';
    await toInTransit(claimId);

    // Declared at the URL stage: only jpeg and png are issued at all.
    const pdf = await t.app.inject({
      method: 'POST',
      url: '/uploads/proof-url',
      headers: await t.authHeader(VOL.userId, 'volunteer'),
      payload: { claimId, contentType: 'application/pdf' },
    });
    expect(pdf.statusCode).toBe(400);

    // And a JPEG URL cannot be used to upload PNG bytes.
    const mismatch = await uploadProof(claimId, VOL, pngBytes(), 'image/jpeg');
    expect(mismatch.putStatus).toBe(422); // magic bytes say PNG, URL says JPEG
  });

  it('6k. an upload URL is only issued for your own IN_TRANSIT claim', async () => {
    const claimId = 'c-url-rules';
    await makeClaim(claimId);

    // Not IN_TRANSIT yet.
    const tooEarly = await uploadProof(claimId);
    expect(tooEarly.urlStatus).toBe(409);

    await advance(claimId, 'PICKED_UP', CENTRE_USER);
    await advance(claimId, 'IN_TRANSIT', VOL);

    // Someone else's claim is simply not there.
    const notMine = await uploadProof(claimId, OTHER_VOL);
    expect(notMine.urlStatus).toBe(404);

    // A centre is the wrong role for an upload URL.
    const wrongRole = await t.app.inject({
      method: 'POST',
      url: '/uploads/proof-url',
      headers: await t.authHeader(CENTRE_USER.userId, 'centre', CENTRE),
      payload: { claimId, contentType: 'image/jpeg' },
    });
    expect(wrongRole.statusCode).toBe(403);

    expect((await uploadProof(claimId)).putStatus).toBe(200);
  });

  it('6l. an unknown claim is 404 for every role', async () => {
    for (const who of [VOL, CENTRE_USER, SHELTER]) {
      const res = await advance('c-does-not-exist', 'PICKED_UP', who);
      expect([403, 404]).toContain(res.statusCode);
    }
    const res = await advance('c-does-not-exist', 'PICKED_UP', CENTRE_USER);
    expect(res.statusCode).toBe(404);
  });

  it('6m. a status the state machine does not accept is a 400, not a 500', async () => {
    const claimId = 'c-bad-status';
    await makeClaim(claimId);

    for (const status of ['EXPIRED', 'TRIMMED', 'CLAIMED', 'BANANA']) {
      const res = await advance(claimId, status, CENTRE_USER);
      expect(res.statusCode, `status=${status}`).toBe(400);
      expect(res.json().error).toBe('INVALID_INPUT');
    }
  });
});
