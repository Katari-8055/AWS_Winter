/**
 * GSI3 is the sparse index the expiry sweep queries: only a claim that is still
 * CLAIMED may carry GSI3PK/GSI3SK. Phase 1 flagged this as the fragile invariant,
 * because EVERY transition out of CLAIMED has to REMOVE both attributes in the
 * same transaction, and nothing in the type system enforces it.
 *
 * This file is that enforcement: it walks every way a claim can leave CLAIMED
 * and asserts the open-claims partition is left correct.
 */

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { DynamoDb } from '../src/adapters/local/db.js';
import { FakeClock } from '../src/adapters/local/fake-clock.js';
import { resetDemoData } from '../src/core/seed.js';
import * as k from '../src/core/keys.js';
import { rowToClaim } from '../src/core/rows.js';
import { makeTestApp, makeTestDb, type TestApp } from './helpers.js';
import { jpegBytes } from './storage-contract.js';

const NOW = '2026-12-16T12:00:00.000Z';
const REQ = 'req-a-blanket';
const CENTRE = 'centre-north';

describe('GSI3 stays sparse: only CLAIMED claims are in the open-claims partition', () => {
  let db: DynamoDb;
  let cleanup: () => Promise<void>;
  let t: TestApp;
  let clock: FakeClock;

  beforeAll(async () => {
    const h = await makeTestDb('gsi3');
    db = h.db;
    cleanup = h.cleanup;
    clock = new FakeClock(NOW);
    t = await makeTestApp({ db, clock, tag: 'gsi3' });
  });

  afterAll(async () => {
    await t.close();
    await cleanup();
  });

  beforeEach(async () => {
    clock.set(NOW);
    await resetDemoData(db, { now: NOW });
  });

  /** Exactly what the expiry job will query. */
  async function openClaimIds(): Promise<string[]> {
    const rows = await db.queryAll({ index: 'GSI3', pk: k.PARTITION.openClaims });
    return rows.map((r) => rowToClaim(r).claimId).sort();
  }

  /**
   * The assertion that matters: the index and the rows agree. Anything in the
   * partition must be CLAIMED, and anything CLAIMED must be in the partition.
   */
  async function assertIndexAgreesWithRows(reqId = REQ): Promise<void> {
    const rows = await db.queryAll({ index: 'GSI2', pk: k.requestClaimsPartition(reqId) });
    const claims = rows.map(rowToClaim);
    const expected = claims
      .filter((c) => c.status === 'CLAIMED')
      .map((c) => c.claimId)
      .sort();
    expect(await openClaimIds()).toEqual(expected);
  }

  async function claim(claimId: string, qty: number, volunteer = 'vol-demo') {
    const res = await t.app.inject({
      method: 'POST',
      url: '/claims',
      headers: await t.authHeader(volunteer, 'volunteer'),
      payload: { claimId, requestId: REQ, centreId: CENTRE, qty },
    });
    expect(res.statusCode, res.body).toBe(201);
    clock.advanceMinutes(1);
  }

  async function advance(
    claimId: string,
    status: string,
    who: [string, 'volunteer' | 'centre' | 'shelter', string?],
    proofKey?: string,
  ) {
    const res = await t.app.inject({
      method: 'PATCH',
      url: `/claims/${claimId}/status`,
      headers: await t.authHeader(who[0], who[1], who[2]),
      payload: { status, ...(proofKey ? { proofKey } : {}) },
    });
    expect(res.statusCode, `${claimId} -> ${status}: ${res.body}`).toBe(200);
  }

  it('a fresh claim is in the partition', async () => {
    await claim('g-1', 10);
    expect(await openClaimIds()).toEqual(['g-1']);
    await assertIndexAgreesWithRows();
  });

  it('every step of the lifecycle keeps the index honest', async () => {
    await claim('g-a', 10);
    await claim('g-b', 10);
    expect(await openClaimIds()).toEqual(['g-a', 'g-b']);

    await advance('g-a', 'PICKED_UP', ['centre-demo', 'centre', CENTRE]);
    expect(await openClaimIds()).toEqual(['g-b']);
    await assertIndexAgreesWithRows();

    await advance('g-a', 'IN_TRANSIT', ['vol-demo', 'volunteer']);
    await assertIndexAgreesWithRows();

    const urlRes = await t.app.inject({
      method: 'POST',
      url: '/uploads/proof-url',
      headers: await t.authHeader('vol-demo', 'volunteer'),
      payload: { claimId: 'g-a', contentType: 'image/jpeg' },
    });
    const { url, key } = urlRes.json();
    await t.app.inject({
      method: 'PUT',
      url: url.replace('http://api.test', ''),
      headers: { 'content-type': 'image/jpeg' },
      payload: jpegBytes(512),
    });

    await advance('g-a', 'DELIVERED', ['vol-demo', 'volunteer'], key);
    await assertIndexAgreesWithRows();

    await advance('g-a', 'CONFIRMED', ['shelter-demo', 'shelter', 'shelter-a']);
    expect(await openClaimIds()).toEqual(['g-b']);
    await assertIndexAgreesWithRows();
  });

  it('a claim trimmed to zero leaves the partition; a partial trim does not', async () => {
    await claim('g-partial', 30);
    await claim('g-empty', 20); // newest, so trimmed first

    const res = await t.app.inject({
      method: 'PATCH',
      url: `/requests/${REQ}`,
      headers: await t.authHeader('shelter-demo', 'shelter', 'shelter-a'),
      payload: { qtyNeeded: 20 },
    });
    expect(res.statusCode, res.body).toBe(200);

    // g-empty went to TRIMMED and must be gone; g-partial is still open at 20.
    expect(await openClaimIds()).toEqual(['g-partial']);
    await assertIndexAgreesWithRows();
  });

  it('cancelling empties the partition for that request', async () => {
    await claim('g-c1', 10);
    await claim('g-c2', 10);

    const res = await t.app.inject({
      method: 'POST',
      url: `/requests/${REQ}/cancel`,
      headers: await t.authHeader('shelter-demo', 'shelter', 'shelter-a'),
      payload: {},
    });
    expect(res.statusCode).toBe(200);

    expect(await openClaimIds()).toEqual([]);
    await assertIndexAgreesWithRows();
  });

  it('a claim picked up while another is trimmed leaves exactly one open claim', async () => {
    await claim('g-keep', 20);
    await claim('g-go', 30);

    await advance('g-keep', 'PICKED_UP', ['centre-demo', 'centre', CENTRE]);
    expect(await openClaimIds()).toEqual(['g-go']);

    const res = await t.app.inject({
      method: 'PATCH',
      url: `/requests/${REQ}`,
      headers: await t.authHeader('shelter-demo', 'shelter', 'shelter-a'),
      payload: { qtyNeeded: 20 },
    });
    expect(res.statusCode).toBe(200);

    expect(await openClaimIds()).toEqual([]);
    await assertIndexAgreesWithRows();
  });
});
