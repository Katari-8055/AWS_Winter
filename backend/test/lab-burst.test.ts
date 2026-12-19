/**
 * Phase 8 (owner's change B): the server-side Proof Lab burst.
 *
 * POST /admin/lab/burst fires the 20 claims inside ONE process with
 * Promise.all, through the unchanged createClaim, as the lab volunteer. It is
 * the fallback for an AWS account whose Lambda concurrency quota is too low for
 * 20 browser requests to each get their own instance.
 *
 * Also pins SeedOptions.userIds.lab: on AWS the lab volunteer is a Cognito user
 * whose `sub` the seed script passes in.
 */

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildSeedRows, LAB_VOLUNTEER, resetDemoData } from '../src/core/seed.js';
import { findLabVolunteerId, LAB_BURST, labBurst } from '../src/core/lab.js';
import * as k from '../src/core/keys.js';
import { rowToClaim, rowToRequest, rowToStock } from '../src/core/rows.js';
import { FakeClock } from '../src/adapters/local/fake-clock.js';
import { ulidIdGen } from '../src/adapters/local/ulid-id-gen.js';
import type { DynamoDb } from '../src/adapters/local/db.js';
import {
  assertRequestInvariant,
  makeTestApp,
  makeTestDb,
  RecordingMetrics,
  type TestApp,
} from './helpers.js';

const NOW = '2026-12-18T10:00:00.000Z';
const LAB_SUB = '0b9f6a1e-2c3d-4e5f-8a9b-0c1d2e3f4a5b';

describe('SeedOptions.userIds.lab', () => {
  it('defaults the lab volunteer to vol-lab', () => {
    const { rows, summary } = buildSeedRows({ now: NOW });
    const ids = rows.filter((r) => r.kind === 'put').map((r) => (r as { item: { PK: string } }).item.PK);
    expect(ids).toContain(k.userKey('vol-lab').PK);
    expect(summary.userIds.lab).toBe('vol-lab');
  });

  it('uses the given id (a Cognito sub) for the lab volunteer, still lab-flagged', () => {
    const { rows, summary } = buildSeedRows({ now: NOW, userIds: { lab: LAB_SUB } });
    const users = rows
      .filter((r) => r.kind === 'put')
      .map((r) => (r as { item: Record<string, unknown> }).item)
      .filter((i) => i.entity === 'USER');
    const lab = users.find((u) => u.userId === LAB_SUB);
    expect(lab).toMatchObject({ role: 'volunteer', lab: true, sample: true, name: LAB_VOLUNTEER.name });
    expect(users.find((u) => u.userId === 'vol-lab')).toBeUndefined();
    expect(summary.userIds.lab).toBe(LAB_SUB);
  });
});

describe('labBurst (core)', () => {
  let h: { db: DynamoDb; cleanup: () => Promise<void> };
  const clock = new FakeClock(NOW);

  beforeAll(async () => {
    h = await makeTestDb('lab-burst');
  });
  afterAll(async () => {
    await h.cleanup();
  });
  beforeEach(async () => {
    await resetDemoData(h.db, { now: NOW, userIds: { lab: LAB_SUB } });
  });

  it('finds the lab volunteer by its lab flag, whatever its id', async () => {
    expect(await findLabVolunteerId(h.db)).toBe(LAB_SUB);
  });

  it('20 parallel claims of 10 against 10 blankets: exactly 1 wins, 19 lose, books balance', async () => {
    const metrics = new RecordingMetrics();
    const result = await labBurst(
      { db: h.db, clock, idGen: ulidIdGen, metrics, claimTtlSeconds: 900 },
      { volunteerId: LAB_SUB, newId: () => ulidIdGen.next() },
    );

    expect(LAB_BURST).toEqual({ count: 20, qty: 10 });
    expect(result.attempts).toHaveLength(20);
    expect(result.successes).toBe(1);
    expect(result.conflicts).toBe(19);
    expect(result.errors).toBe(0);
    expect(metrics.total('ClaimSuccess')).toBe(1);

    const stock = rowToStock(await h.db.get(k.stockKey('centre-lab', 'BLANKET')));
    expect(stock).toMatchObject({ available: 0, reserved: 10 });
    const request = rowToRequest(await h.db.get(k.requestKey('req-lab-blanket')));
    expect(request.remaining).toBe(10);
    await assertRequestInvariant(h.db, 'req-lab-blanket');

    const winner = result.attempts.find((a) => a.outcome === 'success')!;
    const claim = rowToClaim(await h.db.get(k.claimKey(winner.claimId)));
    expect(claim).toMatchObject({ volunteerId: LAB_SUB, lab: true, status: 'CLAIMED', qty: 10 });
    for (const a of result.attempts.filter((x) => x.outcome === 'conflict')) {
      expect(a.code).toMatch(/INSUFFICIENT_STOCK|REQUEST_FULL_OR_CANCELLED/);
    }
  });
});

describe('POST /admin/lab/burst', () => {
  let h: { db: DynamoDb; cleanup: () => Promise<void> };
  let t: TestApp;

  beforeAll(async () => {
    h = await makeTestDb('lab-burst-route');
    t = await makeTestApp({ db: h.db, clock: new FakeClock(NOW), tag: 'lab-burst-route' });
  });
  afterAll(async () => {
    await t.close();
    await h.cleanup();
  });
  beforeEach(async () => {
    await resetDemoData(h.db, { now: NOW });
  });

  it('runs the burst as the lab volunteer and reports 1 win, 19 refused', async () => {
    const res = await t.app.inject({
      method: 'POST',
      url: '/admin/lab/burst',
      headers: await t.authHeader('admin-demo', 'admin'),
    });
    expect(res.statusCode, res.body).toBe(200);
    const body = res.json();
    expect(body).toMatchObject({ successes: 1, conflicts: 19, errors: 0, lab: true, sampleData: true });
    expect(body.attempts).toHaveLength(20);
    expect(body.volunteerId).toBe('vol-lab');
    await assertRequestInvariant(h.db, 'req-lab-blanket');
  });

  /*
   * Phase 9 (owner decision): the Proof Lab page on AWS fires the burst
   * server-side so a judge never sees Lambda-throttling 503s, and that page is
   * open to volunteers as well as admins - the same callers as /lab/reset and
   * /lab/state. Was "is admin only" (Phase 8).
   */
  it('lets a volunteer run it, still AS THE LAB VOLUNTEER, never as the caller', async () => {
    const res = await t.app.inject({
      method: 'POST',
      url: '/admin/lab/burst',
      headers: await t.authHeader('vol-demo', 'volunteer'),
    });
    expect(res.statusCode, res.body).toBe(200);
    const body = res.json();
    expect(body).toMatchObject({ successes: 1, conflicts: 19, errors: 0, lab: true });
    expect(body.volunteerId).toBe('vol-lab');
    await assertRequestInvariant(h.db, 'req-lab-blanket');
  });

  it('refuses shelter and centre (403) and anonymous (401)', async () => {
    for (const [userId, role, orgId] of [
      ['shelter-demo', 'shelter', 'shelter-a'],
      ['centre-demo', 'centre', 'centre-north'],
    ] as const) {
      const res = await t.app.inject({
        method: 'POST',
        url: '/admin/lab/burst',
        headers: await t.authHeader(userId, role, orgId),
      });
      expect(res.statusCode, role).toBe(403);
    }
    expect((await t.app.inject({ method: 'POST', url: '/admin/lab/burst' })).statusCode).toBe(401);
  });

  it('answers 409 LAB_NOT_SEEDED when there is no lab volunteer', async () => {
    await resetDemoData(h.db, { now: NOW, includeLab: false });
    const res = await t.app.inject({
      method: 'POST',
      url: '/admin/lab/burst',
      headers: await t.authHeader('admin-demo', 'admin'),
    });
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toBe('LAB_NOT_SEEDED');
  });
});
