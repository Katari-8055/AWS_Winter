/**
 * Phase 4 job 1: expireClaims.
 *
 * The important test here is the race at the bottom: the expiry sweep and a
 * centre pressing "picked up" land at the same instant, and exactly one wins.
 * Both paths condition on `status = CLAIMED`, which is what makes that true;
 * without it, stock would be returned AND handed over.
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

const NOW = '2026-12-16T12:00:00.000Z';
const REQ = 'req-a-blanket'; // qtyNeeded 50
const CENTRE = 'centre-north'; // BLANKET 60 available

describe('expireClaims', () => {
  let db: DynamoDb;
  let cleanup: () => Promise<void>;
  let t: TestApp;
  let clock: FakeClock;

  beforeAll(async () => {
    const h = await makeTestDb('jobs-expire');
    db = h.db;
    cleanup = h.cleanup;
    clock = new FakeClock(NOW);
    // 15 minutes, the config default, so expiry is a clock advance away.
    t = await makeTestApp({ db, clock, tag: 'expire', claimTtlSeconds: 900 });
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

  async function claim(claimId: string, qty: number, volunteer = 'vol-demo') {
    const res = await t.app.inject({
      method: 'POST',
      url: '/claims',
      headers: await t.authHeader(volunteer, 'volunteer'),
      payload: { claimId, requestId: REQ, centreId: CENTRE, qty },
    });
    expect(res.statusCode, res.body).toBe(201);
    return res.json().claim;
  }

  /** Through the admin trigger, which is the same code path cron calls. */
  async function runExpiry() {
    const res = await t.app.inject({
      method: 'POST',
      url: '/admin/jobs/expireClaims/run',
      headers: await t.authHeader('admin-demo', 'admin'),
      payload: {},
    });
    expect(res.statusCode, res.body).toBe(200);
    return res.json();
  }

  const claimOf = async (id: string) => rowToClaim(await db.get(k.claimKey(id)));
  const stockOf = async () => rowToStock(await db.get(k.stockKey(CENTRE, 'BLANKET')));
  const openClaims = async () =>
    (await db.queryAll({ index: 'GSI3', pk: k.PARTITION.openClaims })).map(
      (r) => rowToClaim(r).claimId,
    );

  it('leaves a claim that has not reached its TTL alone', async () => {
    await claim('e-fresh', 20);
    clock.advanceMinutes(14); // TTL is 15

    const summary = await runExpiry();
    expect(summary).toMatchObject({ job: 'expireClaims', examined: 0, changed: 0 });
    expect((await claimOf('e-fresh')).status).toBe('CLAIMED');
    expect(await stockOf()).toMatchObject({ available: 40, reserved: 20 });
    await assertRequestInvariant(db, REQ);
  });

  it('expires a claim at its TTL and puts the stock back', async () => {
    await claim('e-due', 20);
    expect(await stockOf()).toMatchObject({ available: 40, reserved: 20 });
    expect(await openClaims()).toEqual(['e-due']);

    clock.advanceMinutes(15);
    const summary = await runExpiry();

    expect(summary).toMatchObject({ examined: 1, changed: 1 });
    expect((await claimOf('e-due')).status).toBe('EXPIRED');

    // Rule 7: available +qty, reserved -qty.
    expect(await stockOf()).toMatchObject({ available: 60, reserved: 0 });
    // And the request can be claimed again.
    expect(rowToRequest(await db.get(k.requestKey(REQ))).remaining).toBe(50);

    // The sparse index must not still list it, or the next sweep picks it up again.
    expect(await openClaims()).toEqual([]);

    const ledger = await db.queryAll<{
      reason: string;
      deltaAvailable: number;
      deltaReserved: number;
    }>({
      index: 'GSI4',
      pk: k.ledgerRefPartition('e-due'),
    });
    const expiry = ledger.filter((l) => l.reason === 'EXPIRY');
    expect(expiry).toHaveLength(1);
    expect(expiry[0]).toMatchObject({ deltaAvailable: 20, deltaReserved: -20 });

    const notes = t.notifier.forUser('vol-demo');
    expect(notes).toHaveLength(1);
    expect(notes[0]?.kind).toBe('EXPIRY');
    expect(notes[0]?.message).toContain('20 blankets');

    const activity = await db.queryAll({ pk: k.PARTITION.activity, ascending: false, limit: 5 });
    expect(activity.some((a) => (a as { type?: string }).type === 'EXPIRY')).toBe(true);

    await assertRequestInvariant(db, REQ);
    await assertStockSane(db, CENTRE, 'BLANKET');
  });

  it('is idempotent: a second run changes nothing', async () => {
    await claim('e-twice', 20);
    clock.advanceMinutes(20);

    const first = await runExpiry();
    expect(first).toMatchObject({ examined: 1, changed: 1 });
    const stockAfterFirst = await stockOf();
    const notesAfterFirst = t.notifier.sent.length;

    const second = await runExpiry();
    expect(second).toMatchObject({ examined: 0, changed: 0 });

    expect(await stockOf()).toEqual(stockAfterFirst);
    expect(t.notifier.sent).toHaveLength(notesAfterFirst);
    expect(rowToRequest(await db.get(k.requestKey(REQ))).remaining).toBe(50);

    // Exactly one EXPIRY ledger row, not two.
    const ledger = await db.queryAll<{ reason: string }>({
      index: 'GSI4',
      pk: k.ledgerRefPartition('e-twice'),
    });
    expect(ledger.filter((l) => l.reason === 'EXPIRY')).toHaveLength(1);
    await assertRequestInvariant(db, REQ);
  });

  it('expires several due claims in one sweep and ignores the ones in flight', async () => {
    await claim('e-a', 10);
    await claim('e-b', 10, 'vol-two');
    await claim('e-c', 10, 'vol-three');

    // c gets picked up, so it is out of the sparse index before the sweep.
    const pickup = await t.app.inject({
      method: 'PATCH',
      url: '/claims/e-c/status',
      headers: await t.authHeader('centre-demo', 'centre', CENTRE),
      payload: { status: 'PICKED_UP' },
    });
    expect(pickup.statusCode).toBe(200);

    clock.advanceMinutes(16);
    const summary = await runExpiry();

    expect(summary).toMatchObject({ examined: 2, changed: 2 });
    expect((await claimOf('e-a')).status).toBe('EXPIRED');
    expect((await claimOf('e-b')).status).toBe('EXPIRED');
    expect((await claimOf('e-c')).status).toBe('PICKED_UP');

    // 60 - 30 claimed = 30; a and b return 20; c's 10 are with the volunteer.
    expect(await stockOf()).toMatchObject({ available: 50, reserved: 0 });
    expect(t.notifier.forUser('vol-demo')).toHaveLength(1);
    expect(t.notifier.forUser('vol-two')).toHaveLength(1);
    expect(t.notifier.forUser('vol-three')).toHaveLength(0);
    await assertRequestInvariant(db, REQ);
  });

  it('never expires a claim that has moved on, whatever the index once said', async () => {
    await claim('e-moved', 20);
    await t.app.inject({
      method: 'PATCH',
      url: '/claims/e-moved/status',
      headers: await t.authHeader('centre-demo', 'centre', CENTRE),
      payload: { status: 'PICKED_UP' },
    });

    clock.advanceMinutes(60);
    const summary = await runExpiry();

    expect(summary).toMatchObject({ examined: 0, changed: 0 });
    expect((await claimOf('e-moved')).status).toBe('PICKED_UP');
    await assertRequestInvariant(db, REQ);
  });

  it('restores remaining even on a cancelled request, so rule 8 still holds', async () => {
    /*
     * A claim can land just after a cancel's trim pass has read the claim list,
     * leaving an active claim on a cancelled request. When that claim expires,
     * its units must come out of the held total or `remaining` is simply wrong.
     * The Phase 4 brief said to skip the request update here; rule 8 is marked
     * do-not-change, so the invariant wins. Nothing can re-fill the request
     * either way, because claim op 2 asserts attribute_not_exists(cancelledAt).
     */
    await claim('e-straggler', 20);

    // Cancel, then put the claim back into CLAIMED to recreate the straggler.
    await db.update(k.requestKey(REQ), { set: { cancelledAt: clock.nowIso() } });
    const before = rowToRequest(await db.get(k.requestKey(REQ)));
    expect(before.cancelledAt).toBeDefined();
    expect((await claimOf('e-straggler')).status).toBe('CLAIMED');

    clock.advanceMinutes(16);
    const summary = await runExpiry();
    expect(summary).toMatchObject({ examined: 1, changed: 1 });

    expect((await claimOf('e-straggler')).status).toBe('EXPIRED');
    expect(await stockOf()).toMatchObject({ available: 60, reserved: 0 });
    expect(rowToRequest(await db.get(k.requestKey(REQ))).remaining).toBe(before.remaining + 20);
    await assertRequestInvariant(db, REQ);
    await assertStockSane(db, CENTRE, 'BLANKET');
  });

  /* --------------------------------------------------------------- the race */

  /**
   * Three shapes, because "fire both and hope" only ever exercised one branch:
   * on this machine the sweep won all six rounds, so every assertion about the
   * pickup winning was dead code. A deliberate head start forces each outcome;
   * the simultaneous rounds then test what they are actually for, which is that
   * the two cannot BOTH apply.
   */
  async function raceRound(
    claimId: string,
    headStart: 'expiry' | 'pickup' | 'none',
  ): Promise<{ status: string; expiry: { changed: number }; pickupStatus: number }> {
    await resetDemoData(db, { now: NOW });
    clock.set(NOW);
    await claim(claimId, 20);
    clock.advanceMinutes(16); // due for expiry

    const pickupHeader = await t.authHeader('centre-demo', 'centre', CENTRE);
    const doPickup = () =>
      t.app.inject({
        method: 'PATCH',
        url: `/claims/${claimId}/status`,
        headers: pickupHeader,
        payload: { status: 'PICKED_UP' },
      });

    let expiry: { changed: number };
    let pickupStatus: number;

    if (headStart === 'expiry') {
      expiry = await runExpiry();
      pickupStatus = (await doPickup()).statusCode;
    } else if (headStart === 'pickup') {
      pickupStatus = (await doPickup()).statusCode;
      expiry = await runExpiry();
    } else {
      const [e, p] = await Promise.all([runExpiry(), doPickup()]);
      expiry = e;
      pickupStatus = p.statusCode;
    }

    return { status: (await claimOf(claimId)).status, expiry, pickupStatus };
  }

  /** The books must balance whoever won. */
  async function assertRaceSettled(status: string): Promise<void> {
    if (status === 'EXPIRED') {
      // Back on the shelf.
      expect(await stockOf()).toMatchObject({ available: 60, reserved: 0 });
    } else {
      // With the volunteer: reserved released, available untouched.
      expect(await stockOf()).toMatchObject({ available: 40, reserved: 0 });
    }
    await assertStockSane(db, CENTRE, 'BLANKET');
    await assertRequestInvariant(db, REQ);
    // Out of the sparse open-claims index either way.
    expect(await openClaims()).toEqual([]);
  }

  it('expiry wins when it gets there first, and the pickup is refused', async () => {
    const { status, expiry, pickupStatus } = await raceRound('race-expiry', 'expiry');

    expect(status).toBe('EXPIRED');
    expect(expiry.changed).toBe(1);
    // A claim that no longer exists as CLAIMED cannot be picked up.
    expect(pickupStatus).toBe(409);
    await assertRaceSettled(status);
  });

  it('pickup wins when it gets there first, and the sweep passes over it', async () => {
    const { status, expiry, pickupStatus } = await raceRound('race-pickup', 'pickup');

    expect(status).toBe('PICKED_UP');
    expect(pickupStatus).toBe(200);
    // The pickup removed the GSI3 keys, so the sweep never even sees it.
    expect(expiry.changed).toBe(0);
    expect(expiry).toMatchObject({ examined: 0 });
    await assertRaceSettled(status);
  });

  it('fired at the same moment, exactly one applies and never both', async () => {
    const rounds = 6;
    const outcomes: string[] = [];

    for (let round = 0; round < rounds; round++) {
      const { status, expiry, pickupStatus } = await raceRound(`race-sim-${round}`, 'none');

      const expired = status === 'EXPIRED';
      const pickedUp = status === 'PICKED_UP';
      expect(expired !== pickedUp, `round ${round}: status ${status}`).toBe(true);

      // The two outcomes are mutually exclusive, and each side agrees it lost.
      if (expired) {
        expect(expiry.changed, `round ${round}`).toBe(1);
        expect(pickupStatus, `round ${round}`).toBe(409);
      } else {
        expect(expiry.changed, `round ${round}`).toBe(0);
        expect(pickupStatus, `round ${round}`).toBe(200);
      }

      await assertRaceSettled(status);
      outcomes.push(status);
    }

    // A record of which way it actually fell, not an assertion about fairness.
    console.log(`[expiry vs pickup, simultaneous] ${rounds} rounds: ${outcomes.join(', ')}`);
  }, 180_000);
});
