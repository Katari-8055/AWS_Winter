/**
 * Phase 3 section A: request edit and cancel, with reconciliation.
 *
 * Spec tests 1-4. Every test ends with the rule 8 invariant, because the whole
 * point of this code path is that lowering a need can never leave the books
 * disagreeing with the stock room.
 */

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { DynamoDb } from '../src/adapters/local/db.js';
import { FakeClock } from '../src/adapters/local/fake-clock.js';
import { resetDemoData } from '../src/core/seed.js';
import * as k from '../src/core/keys.js';
import { rowToClaim, rowToRequest, rowToStock } from '../src/core/rows.js';
import {
  assertRequestInvariant,
  assertStockSane,
  makeTestApp,
  makeTestDb,
  type TestApp,
} from './helpers.js';
import { jpegBytes } from './storage-contract.js';

const NOW = '2026-12-16T12:00:00.000Z';
const REQ = 'req-a-blanket'; // shelter-a, BLANKET, qtyNeeded 50
const CENTRE = 'centre-north'; // BLANKET: 60 available

type Who = { userId: string; role: 'volunteer' | 'shelter' | 'centre' | 'admin'; orgId?: string };
const VOL: Who = { userId: 'vol-demo', role: 'volunteer' };
const VOL2: Who = { userId: 'vol-two', role: 'volunteer' };
const CENTRE_USER: Who = { userId: 'centre-demo', role: 'centre', orgId: CENTRE };
const SHELTER: Who = { userId: 'shelter-demo', role: 'shelter', orgId: 'shelter-a' };
const OTHER_SHELTER: Who = { userId: 'shelter-b-user', role: 'shelter', orgId: 'shelter-b' };

describe('PATCH /requests/:id and POST /requests/:id/cancel', () => {
  let db: DynamoDb;
  let cleanup: () => Promise<void>;
  let t: TestApp;
  let clock: FakeClock;

  beforeAll(async () => {
    const h = await makeTestDb('reconcile');
    db = h.db;
    cleanup = h.cleanup;
    clock = new FakeClock(NOW);
    t = await makeTestApp({ db, clock, tag: 'reconcile' });
  });

  afterAll(async () => {
    await t.close();
    await cleanup();
  });

  beforeEach(async () => {
    clock.set(NOW);
    t.notifier.sent.length = 0;
    await resetDemoData(db, { now: NOW });
  });

  /* ------------------------------------------------------------- helpers */

  async function claim(claimId: string, qty: number, who: Who = VOL) {
    const res = await t.app.inject({
      method: 'POST',
      url: '/claims',
      headers: await t.authHeader(who.userId, who.role, who.orgId),
      payload: { claimId, requestId: REQ, centreId: CENTRE, qty },
    });
    expect(res.statusCode, res.body).toBe(201);
    // Separate the claims in time so "newest first" is unambiguous.
    clock.advanceMinutes(1);
    return res.json().claim;
  }

  async function advance(claimId: string, status: string, who: Who, proofKey?: string) {
    const res = await t.app.inject({
      method: 'PATCH',
      url: `/claims/${claimId}/status`,
      headers: await t.authHeader(who.userId, who.role, who.orgId),
      payload: { status, ...(proofKey ? { proofKey } : {}) },
    });
    expect(res.statusCode, `${claimId} -> ${status}: ${res.body}`).toBe(200);
    return res.json();
  }

  /** Takes a claim all the way to DELIVERED, uploading a real photo on the way. */
  async function deliver(claimId: string, who: Who = VOL) {
    await advance(claimId, 'PICKED_UP', CENTRE_USER);
    await advance(claimId, 'IN_TRANSIT', who);

    const urlRes = await t.app.inject({
      method: 'POST',
      url: '/uploads/proof-url',
      headers: await t.authHeader(who.userId, who.role, who.orgId),
      payload: { claimId, contentType: 'image/jpeg' },
    });
    expect(urlRes.statusCode).toBe(201);
    const { url, key } = urlRes.json();

    const put = await t.app.inject({
      method: 'PUT',
      url: url.replace('http://api.test', ''),
      headers: { 'content-type': 'image/jpeg' },
      payload: jpegBytes(1024),
    });
    expect(put.statusCode).toBe(200);
    await advance(claimId, 'DELIVERED', who, key);
  }

  async function patchRequest(body: Record<string, unknown>, who: Who = SHELTER, reqId = REQ) {
    return t.app.inject({
      method: 'PATCH',
      url: `/requests/${reqId}`,
      headers: await t.authHeader(who.userId, who.role, who.orgId),
      payload: body,
    });
  }

  async function cancelRequest(who: Who = SHELTER, reqId = REQ) {
    return t.app.inject({
      method: 'POST',
      url: `/requests/${reqId}/cancel`,
      headers: await t.authHeader(who.userId, who.role, who.orgId),
      payload: {},
    });
  }

  const stockOf = async () => rowToStock(await db.get(k.stockKey(CENTRE, 'BLANKET')));
  const claimOf = async (id: string) => rowToClaim(await db.get(k.claimKey(id)));
  const ledgerOf = async (refId: string) =>
    db.queryAll<{ reason: string; deltaAvailable: number; deltaReserved: number }>({
      index: 'GSI4',
      pk: k.ledgerRefPartition(refId),
    });

  /* ------------------------------------------------------------- test 1 */

  it('1. need 50 > 20 with one IN_TRANSIT claim of 50: 30 returned, claim left at 20', async () => {
    await claim('c1', 50);
    await advance('c1', 'PICKED_UP', CENTRE_USER);
    await advance('c1', 'IN_TRANSIT', VOL);

    // The goods are with the volunteer: 10 left on the shelf, nothing reserved.
    expect(await stockOf()).toMatchObject({ available: 10, reserved: 0 });

    const res = await patchRequest({ qtyNeeded: 20 });
    expect(res.statusCode, res.body).toBe(200);

    const body = res.json();
    expect(body.request).toMatchObject({ qtyNeeded: 20, remaining: 0, status: 'Covered' });
    expect(body.trims).toHaveLength(1);
    expect(body.trims[0]).toMatchObject({
      claimId: 'c1',
      trimmed: 30,
      fromStatus: 'IN_TRANSIT',
      toStatus: 'IN_TRANSIT',
      qtyAfter: 20,
    });

    // The volunteer still delivers 20; 30 went back on the shelf.
    const after = await claimOf('c1');
    expect(after).toMatchObject({ qty: 20, trimmedQty: 30, status: 'IN_TRANSIT' });
    expect(await stockOf()).toMatchObject({ available: 40, reserved: 0 });

    // A ledger row that says where the 30 came from. Reserved does not move:
    // the units had already left `reserved` at pickup (rule 7).
    const ledger = await ledgerOf('c1');
    const trimRows = ledger.filter((l) => l.reason === 'TRIM_AFTER_PICKUP');
    expect(trimRows).toHaveLength(1);
    expect(trimRows[0]).toMatchObject({ deltaAvailable: 30, deltaReserved: 0 });

    // The volunteer is told, in units and words.
    const notes = t.notifier.forUser('vol-demo');
    expect(notes).toHaveLength(1);
    expect(notes[0]?.kind).toBe('TRIM');
    expect(notes[0]?.message).toContain('30 blanket');
    expect(notes[0]?.message).toContain('returned to stock');
    expect(notes[0]?.message).toContain('reduced how many it needs');

    // And it reached the user's inbox as a real row, not just the console.
    const inbox = await db.queryAll({
      pk: k.userKey('vol-demo').PK,
      sk: { op: 'beginsWith', value: k.notifPrefix },
    });
    expect(inbox).toHaveLength(1);

    await assertRequestInvariant(db, REQ);
    await assertStockSane(db, CENTRE, 'BLANKET');
  });

  /* ------------------------------------------------------------- test 2 */

  it('2. two claims (30 then 20), need 50 > 20: the newest is trimmed first', async () => {
    await claim('c-older', 30); // stays CLAIMED: units sit in `reserved`
    await claim('c-newer', 20); // picked up: units are in a volunteer's bag
    await advance('c-newer', 'PICKED_UP', CENTRE_USER);

    expect(await stockOf()).toMatchObject({ available: 10, reserved: 30 });

    const res = await patchRequest({ qtyNeeded: 20 });
    expect(res.statusCode, res.body).toBe(200);
    const trims = res.json().trims;

    // Newest first: c-newer is emptied, then the remainder comes off c-older.
    expect(trims.map((x: { claimId: string }) => x.claimId)).toEqual(['c-newer', 'c-older']);
    expect(trims[0]).toMatchObject({
      claimId: 'c-newer',
      trimmed: 20,
      fromStatus: 'PICKED_UP',
      toStatus: 'TRIMMED',
      qtyAfter: 0,
    });
    expect(trims[1]).toMatchObject({
      claimId: 'c-older',
      trimmed: 10,
      fromStatus: 'CLAIMED',
      toStatus: 'CLAIMED',
      qtyAfter: 20,
    });

    expect(await claimOf('c-newer')).toMatchObject({ qty: 0, trimmedQty: 20, status: 'TRIMMED' });
    expect(await claimOf('c-older')).toMatchObject({ qty: 20, trimmedQty: 10, status: 'CLAIMED' });

    /*
     * Stock, per status (rule 7):
     *   c-newer was PICKED_UP -> available +20, reserved unchanged
     *   c-older is CLAIMED    -> available +10, reserved -10
     * 10 + 20 + 10 = 40 available; 30 - 10 = 20 still reserved for c-older.
     */
    expect(await stockOf()).toMatchObject({ available: 40, reserved: 20 });

    const newerLedger = await ledgerOf('c-newer');
    expect(newerLedger.filter((l) => l.reason === 'TRIM_AFTER_PICKUP')[0]).toMatchObject({
      deltaAvailable: 20,
      deltaReserved: 0,
    });
    const olderLedger = await ledgerOf('c-older');
    expect(olderLedger.filter((l) => l.reason === 'TRIM')[0]).toMatchObject({
      deltaAvailable: 10,
      deltaReserved: -10,
    });

    // A claim trimmed to zero leaves CLAIMED, so its sparse GSI3 keys must go.
    const newerRow = await db.get<Record<string, unknown>>(k.claimKey('c-newer'));
    expect(newerRow?.GSI3PK).toBeUndefined();
    // The partially trimmed claim is still open, so it keeps them.
    const olderRow = await db.get<Record<string, unknown>>(k.claimKey('c-older'));
    expect(olderRow?.GSI3PK).toBe(k.PARTITION.openClaims);

    expect(t.notifier.sent).toHaveLength(2);
    await assertRequestInvariant(db, REQ);
    await assertStockSane(db, CENTRE, 'BLANKET');
  });

  it('2b. the surplus comes out of the uncommitted remainder before any claim is touched', async () => {
    await claim('c-untouched', 20); // remaining 30 of 50

    const res = await patchRequest({ qtyNeeded: 25 });
    expect(res.statusCode).toBe(200);

    // The drop of 25 fits inside the 30 nobody had claimed: no volunteer disturbed.
    expect(res.json().trims).toEqual([]);
    expect(res.json().request).toMatchObject({ qtyNeeded: 25, remaining: 5 });
    expect(await claimOf('c-untouched')).toMatchObject({ qty: 20, trimmedQty: 0 });
    expect(t.notifier.sent).toHaveLength(0);
    await assertRequestInvariant(db, REQ);
  });

  /* ------------------------------------------------------------- test 3 */

  it('3. cancel with mixed statuses trims everything trimmable and closes the request', async () => {
    await claim('m-claimed', 10);
    await claim('m-picked', 10);
    await claim('m-transit', 10);
    await claim('m-delivered', 10);

    await advance('m-picked', 'PICKED_UP', CENTRE_USER);
    await advance('m-transit', 'PICKED_UP', CENTRE_USER);
    await advance('m-transit', 'IN_TRANSIT', VOL);
    await deliver('m-delivered');

    // 60 - 40 claimed = 20 available; only m-claimed is still reserved.
    expect(await stockOf()).toMatchObject({ available: 20, reserved: 10 });

    const res = await cancelRequest();
    expect(res.statusCode, res.body).toBe(200);
    const body = res.json();

    expect(body.request.status).toBe('Cancelled');
    expect(body.request.cancelledAt).toBe(clock.nowIso());
    expect(body.trims).toHaveLength(3);
    expect(body.trims.map((x: { claimId: string }) => x.claimId).sort()).toEqual([
      'm-claimed',
      'm-picked',
      'm-transit',
    ]);

    // The delivered claim is never touched (rule 9).
    expect(await claimOf('m-delivered')).toMatchObject({
      qty: 10,
      trimmedQty: 0,
      status: 'DELIVERED',
    });
    for (const id of ['m-claimed', 'm-picked', 'm-transit']) {
      expect(await claimOf(id), id).toMatchObject({ qty: 0, status: 'TRIMMED' });
    }

    // Everything that was not delivered is back on the shelf: 20 + 30 = 50.
    expect(await stockOf()).toMatchObject({ available: 50, reserved: 0 });

    // Three volunteers told; the one who delivered is left alone.
    expect(t.notifier.sent).toHaveLength(3);
    expect(t.notifier.sent.every((n) => n.message.includes('cancelled this request'))).toBe(true);

    // And the request is closed to new claims.
    const late = await t.app.inject({
      method: 'POST',
      url: '/claims',
      headers: await t.authHeader(VOL2.userId, 'volunteer'),
      payload: { claimId: 'c-too-late', requestId: REQ, centreId: CENTRE, qty: 5 },
    });
    expect(late.statusCode).toBe(409);
    expect(late.json().error).toBe('REQUEST_FULL_OR_CANCELLED');

    await assertRequestInvariant(db, REQ);
    await assertStockSane(db, CENTRE, 'BLANKET');
  });

  it('3b. cancelling twice is harmless', async () => {
    await claim('c-dbl', 20);

    const first = await cancelRequest();
    expect(first.statusCode).toBe(200);
    expect(first.json().noop).toBe(false);
    expect(first.json().trims).toHaveLength(1);

    const stockAfterFirst = await stockOf();

    const second = await cancelRequest();
    expect(second.statusCode).toBe(200);
    expect(second.json().noop).toBe(true);
    expect(second.json().trims).toEqual([]);

    // Nothing moved the second time: stock, claim and notifications unchanged.
    expect(await stockOf()).toEqual(stockAfterFirst);
    expect(await claimOf('c-dbl')).toMatchObject({ qty: 0, trimmedQty: 20, status: 'TRIMMED' });
    expect(t.notifier.sent).toHaveLength(1);
    await assertRequestInvariant(db, REQ);
  });

  it('3c. a cancelled request cannot be edited back to life', async () => {
    await cancelRequest();

    for (const body of [{ qtyNeeded: 80 }, { urgency: 'LOW' }, { note: 'never mind' }]) {
      const res = await patchRequest(body);
      expect(res.statusCode, JSON.stringify(body)).toBe(409);
      expect(res.json().error).toBe('REQUEST_CANCELLED');
    }
    await assertRequestInvariant(db, REQ);
  });

  /* ------------------------------------------------------------- test 4 */

  it('4. a shelter cannot need less than it has already been given', async () => {
    await claim('d-1', 30);
    await deliver('d-1');

    const res = await patchRequest({ qtyNeeded: 20 });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({
      error: 'BELOW_DELIVERED_QTY',
      deliveredQty: 30,
      requested: 20,
    });

    // Refused means refused: nothing changed anywhere.
    expect(rowToRequest(await db.get(k.requestKey(REQ)))).toMatchObject({
      qtyNeeded: 50,
      remaining: 20,
    });
    expect(await claimOf('d-1')).toMatchObject({ qty: 30, trimmedQty: 0, status: 'DELIVERED' });
    expect(t.notifier.sent).toHaveLength(0);
    await assertRequestInvariant(db, REQ);
  });

  it('4b. exactly the delivered quantity is allowed, and confirmed counts too', async () => {
    await claim('d-2', 30);
    await deliver('d-2');
    await advance('d-2', 'CONFIRMED', SHELTER);

    expect((await patchRequest({ qtyNeeded: 29 })).statusCode).toBe(409);

    const ok = await patchRequest({ qtyNeeded: 30 });
    expect(ok.statusCode, ok.body).toBe(200);
    expect(ok.json().request).toMatchObject({ qtyNeeded: 30, remaining: 0, status: 'Completed' });
    await assertRequestInvariant(db, REQ);
  });

  /* ------------------------------------------------- raising, edits, authz */

  it('raising the need reopens the request and trims nothing', async () => {
    await claim('r-1', 50); // remaining 0, request Covered

    const res = await patchRequest({ qtyNeeded: 80 });
    expect(res.statusCode).toBe(200);
    expect(res.json().request).toMatchObject({
      qtyNeeded: 80,
      remaining: 30,
      status: 'Partially covered',
    });
    expect(res.json().trims).toEqual([]);
    expect(await claimOf('r-1')).toMatchObject({ qty: 50, trimmedQty: 0 });
    await assertRequestInvariant(db, REQ);

    // And the reopened units really are claimable.
    const second = await t.app.inject({
      method: 'POST',
      url: '/claims',
      headers: await t.authHeader(VOL2.userId, 'volunteer'),
      payload: { claimId: 'r-2', requestId: REQ, centreId: CENTRE, qty: 10 },
    });
    expect(second.statusCode).toBe(201);
    await assertRequestInvariant(db, REQ);
  });

  it('a metadata-only edit changes nothing about the arithmetic', async () => {
    await claim('m-1', 20);

    const res = await patchRequest({
      urgency: 'LOW',
      peopleCount: 5,
      note: 'Sample data. Milder tonight.',
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().request).toMatchObject({
      urgency: 'LOW',
      peopleCount: 5,
      note: 'Sample data. Milder tonight.',
      qtyNeeded: 50,
      remaining: 30,
    });
    expect(res.json().trims).toEqual([]);
    await assertRequestInvariant(db, REQ);
  });

  it('an empty patch is a 400, not a silent no-op', async () => {
    const res = await patchRequest({});
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toBe('INVALID_INPUT');
  });

  it('another shelter can neither edit nor cancel, and is told nothing exists', async () => {
    await claim('x-1', 20);

    const patched = await patchRequest({ qtyNeeded: 10 }, OTHER_SHELTER);
    expect(patched.statusCode).toBe(404);
    expect(patched.json().error).toBe('REQUEST_NOT_FOUND');

    const cancelled = await cancelRequest(OTHER_SHELTER);
    expect(cancelled.statusCode).toBe(404);

    // A volunteer has the wrong role entirely.
    const byVol = await patchRequest({ qtyNeeded: 10 }, VOL);
    expect(byVol.statusCode).toBe(403);

    expect(await claimOf('x-1')).toMatchObject({ qty: 20, trimmedQty: 0 });
    await assertRequestInvariant(db, REQ);
  });

  it('editing a request that does not exist is a 404', async () => {
    const res = await patchRequest({ qtyNeeded: 10 }, SHELTER, 'req-nope');
    expect(res.statusCode).toBe(404);
  });

  it('an admin may reconcile on a shelter behalf', async () => {
    await claim('a-1', 50);
    const res = await patchRequest({ qtyNeeded: 20 }, { userId: 'admin-demo', role: 'admin' });
    expect(res.statusCode).toBe(200);
    expect(res.json().trims).toHaveLength(1);
    await assertRequestInvariant(db, REQ);
  });

  it('a trimmed-to-zero claim writes a TRIM ledger row and frees its reservation', async () => {
    await claim('z-1', 50);

    const res = await patchRequest({ qtyNeeded: 1 });
    expect(res.statusCode).toBe(200);

    expect(await claimOf('z-1')).toMatchObject({ qty: 1, trimmedQty: 49, status: 'CLAIMED' });
    // 60 - 50 claimed = 10, plus 49 returned = 59 available, 1 still reserved.
    expect(await stockOf()).toMatchObject({ available: 59, reserved: 1 });
    await assertRequestInvariant(db, REQ);
    await assertStockSane(db, CENTRE, 'BLANKET');
  });
});
