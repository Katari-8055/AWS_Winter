import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { DynamoDb } from '../src/adapters/local/db.js';
import { resetDemoData } from '../src/core/seed.js';
import { FakeClock } from '../src/adapters/local/fake-clock.js';
import * as k from '../src/core/keys.js';
import { rowToLedgerRow, rowToRequest, rowToStock } from '../src/core/rows.js';
import { conflictsPrevented, makeTestApp, makeTestDb, type TestApp } from './helpers.js';

const NOW = '2026-12-16T12:00:00.000Z';

describe('POST /claims', () => {
  let db: DynamoDb;
  let cleanup: () => Promise<void>;
  let t: TestApp;

  beforeAll(async () => {
    const h = await makeTestDb('claim');
    db = h.db;
    cleanup = h.cleanup;
    t = await makeTestApp({ db, clock: new FakeClock(NOW), claimTtlSeconds: 900 });
  });

  afterAll(async () => {
    await t.close();
    await cleanup();
  });

  beforeEach(async () => {
    await resetDemoData(db, { now: NOW });
  });

  async function claim(
    payload: Record<string, unknown>,
    who: { userId: string; role: 'volunteer' | 'shelter' | 'centre' | 'admin'; orgId?: string } = {
      userId: 'vol-demo',
      role: 'volunteer',
    },
  ) {
    return t.app.inject({
      method: 'POST',
      url: '/claims',
      headers: await t.authHeader(who.userId, who.role, who.orgId),
      payload,
    });
  }

  const stock = async (centreId: string, itemId: string) =>
    rowToStock(await db.get(k.stockKey(centreId, itemId)));
  const request = async (reqId: string) => rowToRequest(await db.get(k.requestKey(reqId)));

  it('1. happy path: claim 50 of 60 leaves available 10 and reserved 50', async () => {
    const res = await claim({
      claimId: 'c-happy',
      requestId: 'req-a-blanket',
      centreId: 'centre-north',
      qty: 50,
    });

    expect(res.statusCode).toBe(201);
    const body = res.json();
    expect(body.replay).toBe(false);
    expect(body.claim).toMatchObject({
      claimId: 'c-happy',
      status: 'CLAIMED',
      qty: 50,
      volunteerId: 'vol-demo',
      itemId: 'BLANKET',
      trimmedQty: 0,
    });
    // expiresAt = now + CLAIM_TTL_SECONDS
    expect(body.claim.expiresAt).toBe('2026-12-16T12:15:00.000Z');

    const after = await stock('centre-north', 'BLANKET');
    expect(after.available).toBe(10);
    expect(after.reserved).toBe(50);

    expect((await request('req-a-blanket')).remaining).toBe(0);

    const claims = await db.queryAll({
      index: 'GSI2',
      pk: k.requestClaimsPartition('req-a-blanket'),
    });
    expect(claims).toHaveLength(1);

    const trail = (await db.queryAll({ index: 'GSI4', pk: k.ledgerRefPartition('c-happy') })).map(
      rowToLedgerRow,
    );
    expect(trail).toHaveLength(1);
    expect(trail[0]).toMatchObject({
      deltaAvailable: -50,
      deltaReserved: 50,
      reason: 'CLAIMED',
      refId: 'c-happy',
    });
    expect(trail[0]).not.toHaveProperty('balance');
  });

  it('1b. the claim appears in the sparse open-claim index while CLAIMED', async () => {
    await claim({
      claimId: 'c-sparse',
      requestId: 'req-a-blanket',
      centreId: 'centre-north',
      qty: 5,
    });
    const open = await db.queryAll({ index: 'GSI3', pk: k.PARTITION.openClaims });
    expect(open.map((c) => c.claimId)).toContain('c-sparse');
  });

  it('2. partial claims draw the request down to zero across two volunteers', async () => {
    const first = await claim({
      claimId: 'c-part-1',
      requestId: 'req-a-blanket',
      centreId: 'centre-north',
      qty: 20,
    });
    expect(first.statusCode).toBe(201);
    expect((await request('req-a-blanket')).remaining).toBe(30);

    const second = await claim(
      { claimId: 'c-part-2', requestId: 'req-a-blanket', centreId: 'centre-north', qty: 30 },
      { userId: 'vol-second', role: 'volunteer' },
    );
    expect(second.statusCode).toBe(201);
    expect((await request('req-a-blanket')).remaining).toBe(0);

    const after = await stock('centre-north', 'BLANKET');
    expect(after.available).toBe(10);
    expect(after.reserved).toBe(50);
  });

  it('2b. a claim beyond what remains is rejected without touching stock', async () => {
    await claim({
      claimId: 'c-fill',
      requestId: 'req-a-blanket',
      centreId: 'centre-north',
      qty: 50,
    });
    const before = await stock('centre-north', 'BLANKET');

    const res = await claim(
      { claimId: 'c-over', requestId: 'req-a-blanket', centreId: 'centre-north', qty: 5 },
      { userId: 'vol-late', role: 'volunteer' },
    );
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toBe('REQUEST_FULL_OR_CANCELLED');

    const after = await stock('centre-north', 'BLANKET');
    expect(after).toEqual(before);
  });

  it('3. the same claimId twice, sequentially, applies once', async () => {
    const payload = {
      claimId: 'c-idem',
      requestId: 'req-a-blanket',
      centreId: 'centre-north',
      qty: 10,
    };
    const conflictsBefore = await conflictsPrevented(db);

    const first = await claim(payload);
    const second = await claim(payload);

    expect(first.statusCode).toBe(201);
    expect(first.json().replay).toBe(false);
    expect(second.statusCode).toBe(200);
    expect(second.json().replay).toBe(true);
    expect(second.json().claim).toEqual(first.json().claim);

    const after = await stock('centre-north', 'BLANKET');
    expect(after.available).toBe(50);
    expect(after.reserved).toBe(10);
    expect((await request('req-a-blanket')).remaining).toBe(40);

    // A replay is not a lost race.
    expect(await conflictsPrevented(db)).toBe(conflictsBefore);
  });

  it('3b. the same claimId twice, in parallel, applies once', async () => {
    const payload = {
      claimId: 'c-idem-par',
      requestId: 'req-a-blanket',
      centreId: 'centre-north',
      qty: 10,
    };
    const conflictsBefore = await conflictsPrevented(db);

    const [a, b] = await Promise.all([claim(payload), claim(payload)]);

    const statuses = [a.statusCode, b.statusCode].sort();
    expect(statuses).toEqual([200, 201]);

    expect(a.json().claim.claimId).toBe('c-idem-par');
    expect(b.json().claim.claimId).toBe('c-idem-par');
    expect(a.json().claim.createdAt).toBe(b.json().claim.createdAt);

    const after = await stock('centre-north', 'BLANKET');
    expect(after.available).toBe(50);
    expect(after.reserved).toBe(10);

    const claims = await db.queryAll({
      index: 'GSI2',
      pk: k.requestClaimsPartition('req-a-blanket'),
    });
    expect(claims).toHaveLength(1);
    expect(await conflictsPrevented(db)).toBe(conflictsBefore);
  });

  it('3c. someone else reusing your claimId is a 409, not a replay', async () => {
    const payload = {
      claimId: 'c-shared',
      requestId: 'req-a-blanket',
      centreId: 'centre-north',
      qty: 10,
    };
    expect((await claim(payload)).statusCode).toBe(201);

    const other = await claim(payload, { userId: 'vol-thief', role: 'volunteer' });
    expect(other.statusCode).toBe(409);
    expect(other.json().error).toBe('CLAIM_OWNED_BY_ANOTHER_VOLUNTEER');
  });

  it('6. claiming against a cancelled request is a 409', async () => {
    await db.update(k.requestKey('req-b-blanket'), {
      set: { cancelledAt: '2026-12-16T11:00:00.000Z' },
    });
    const before = await stock('centre-north', 'BLANKET');

    const res = await claim({
      claimId: 'c-cancelled',
      requestId: 'req-b-blanket',
      centreId: 'centre-north',
      qty: 5,
    });

    expect(res.statusCode).toBe(409);
    expect(res.json().error).toBe('REQUEST_FULL_OR_CANCELLED');
    expect(await stock('centre-north', 'BLANKET')).toEqual(before);
    expect(await db.get(k.claimKey('c-cancelled'))).toBeUndefined();
  });

  it('404s an unknown request', async () => {
    const res = await claim({
      claimId: 'c-ghost',
      requestId: 'req-does-not-exist',
      centreId: 'centre-north',
      qty: 1,
    });
    expect(res.statusCode).toBe(404);
    expect(res.json().error).toBe('REQUEST_NOT_FOUND');
  });

  it('409s a centre that does not stock the item', async () => {
    const res = await claim({
      claimId: 'c-nostock',
      requestId: 'req-c-jacket',
      centreId: 'centre-lab',
      qty: 1,
    });
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toBe('INSUFFICIENT_STOCK');
    // The missing stock row must NOT have been created with a negative balance.
    expect(await db.get(k.stockKey('centre-lab', 'JACKET-L'))).toBeUndefined();
  });

  it('rejects a bad payload before touching the database', async () => {
    for (const payload of [
      { claimId: '', requestId: 'req-a-blanket', centreId: 'centre-north', qty: 1 },
      { claimId: 'x', requestId: 'req-a-blanket', centreId: 'centre-north', qty: 0 },
      { claimId: 'x', requestId: 'req-a-blanket', centreId: 'centre-north', qty: 1.5 },
      { claimId: 'x', requestId: 'req-a-blanket', centreId: 'centre-north', qty: -3 },
      { claimId: 'x', requestId: 'req-a-blanket', centreId: 'centre-north' },
    ]) {
      const res = await claim(payload);
      expect(res.statusCode).toBe(400);
      expect(res.json().error).toBe('INVALID_INPUT');
    }
  });

  it('takes the volunteer id from the token, ignoring any in the body', async () => {
    const res = await claim({
      claimId: 'c-spoof',
      requestId: 'req-a-blanket',
      centreId: 'centre-north',
      qty: 1,
      volunteerId: 'someone-else',
      userId: 'someone-else',
      role: 'admin',
    });
    expect(res.statusCode).toBe(201);
    expect(res.json().claim.volunteerId).toBe('vol-demo');
  });

  it('8. a lost race suggests a different task as nextBest', async () => {
    await claim({
      claimId: 'c-take-all',
      requestId: 'req-a-blanket',
      centreId: 'centre-north',
      qty: 50,
    });

    const res = await claim(
      { claimId: 'c-loser', requestId: 'req-a-blanket', centreId: 'centre-north', qty: 10 },
      { userId: 'vol-loser', role: 'volunteer' },
    );

    expect(res.statusCode).toBe(409);
    const body = res.json();
    expect(body.nextBest).not.toBeNull();
    expect(
      body.nextBest.requestId === 'req-a-blanket' && body.nextBest.centreId === 'centre-north',
    ).toBe(false);
    expect(body.nextBest.score).toBeGreaterThan(0);
    expect(body.nextBest.suggestedQty).toBeGreaterThan(0);
  });

  it('emits ClaimSuccess and ClaimConflict metrics', async () => {
    const before = {
      success: t.metrics.total('ClaimSuccess'),
      conflict: t.metrics.total('ClaimConflict'),
    };

    await claim({
      claimId: 'c-metric-ok',
      requestId: 'req-a-blanket',
      centreId: 'centre-north',
      qty: 50,
    });
    await claim(
      { claimId: 'c-metric-bad', requestId: 'req-a-blanket', centreId: 'centre-north', qty: 10 },
      { userId: 'vol-x', role: 'volunteer' },
    );

    expect(t.metrics.total('ClaimSuccess')).toBe(before.success + 1);
    expect(t.metrics.total('ClaimConflict')).toBe(before.conflict + 1);
  });

  it('writes an activity row naming the volunteer, quantity and shelter', async () => {
    await claim({
      claimId: 'c-activity',
      requestId: 'req-a-blanket',
      centreId: 'centre-north',
      qty: 50,
    });
    const activity = await db.queryAll({ pk: k.PARTITION.activity, ascending: false });
    const text = String(activity[0]?.text ?? '');
    expect(text).toContain('50');
    expect(text.toLowerCase()).toContain('blanket');
    expect(text).toContain('Okhla Night Shelter (sample)');
  });

  it('7. a shelter or centre token cannot claim', async () => {
    for (const who of [
      { userId: 'shelter-demo', role: 'shelter' as const, orgId: 'shelter-a' },
      { userId: 'centre-demo', role: 'centre' as const, orgId: 'centre-north' },
      { userId: 'admin-demo', role: 'admin' as const },
    ]) {
      const res = await claim(
        {
          claimId: `c-role-${who.role}`,
          requestId: 'req-a-blanket',
          centreId: 'centre-north',
          qty: 1,
        },
        who,
      );
      expect(res.statusCode).toBe(403);
      expect(res.json().error).toBe('FORBIDDEN');
    }
  });
});
