/**
 * Phase 3 section D: GET /claims.
 *
 * volunteer = own | shelter = claims on own requests | centre = own centre (GSI4)
 * | admin = all. The interesting part is what each role must NOT see.
 */

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { DynamoDb } from '../src/adapters/local/db.js';
import { FakeClock } from '../src/adapters/local/fake-clock.js';
import { resetDemoData } from '../src/core/seed.js';
import { makeTestApp, makeTestDb, type TestApp } from './helpers.js';

const NOW = '2026-12-16T12:00:00.000Z';

describe('GET /claims', () => {
  let db: DynamoDb;
  let cleanup: () => Promise<void>;
  let t: TestApp;
  let clock: FakeClock;

  beforeAll(async () => {
    const h = await makeTestDb('claims-list');
    db = h.db;
    cleanup = h.cleanup;
    clock = new FakeClock(NOW);
    t = await makeTestApp({ db, clock, tag: 'claims-list' });
  });

  afterAll(async () => {
    await t.close();
    await cleanup();
  });

  beforeEach(async () => {
    clock.set(NOW);
    await resetDemoData(db, { now: NOW });

    //  claim      volunteer  request         centre
    //  l-a1       vol-one    req-a-blanket   centre-north   (shelter-a)
    //  l-a2       vol-two    req-a-blanket   centre-south   (shelter-a)
    //  l-b1       vol-one    req-b-blanket   centre-north   (shelter-b)
    await make('l-a1', 'vol-one', 'req-a-blanket', 'centre-north', 10);
    await make('l-a2', 'vol-two', 'req-a-blanket', 'centre-south', 10);
    await make('l-b1', 'vol-one', 'req-b-blanket', 'centre-north', 10);
  });

  async function make(
    claimId: string,
    volunteer: string,
    requestId: string,
    centreId: string,
    qty: number,
  ) {
    const res = await t.app.inject({
      method: 'POST',
      url: '/claims',
      headers: await t.authHeader(volunteer, 'volunteer'),
      payload: { claimId, requestId, centreId, qty },
    });
    expect(res.statusCode, res.body).toBe(201);
    clock.advanceMinutes(1);
  }

  async function list(
    userId: string,
    role: 'volunteer' | 'shelter' | 'centre' | 'admin',
    orgId?: string,
  ) {
    const res = await t.app.inject({
      method: 'GET',
      url: '/claims',
      headers: await t.authHeader(userId, role, orgId),
    });
    expect(res.statusCode, res.body).toBe(200);
    return (res.json().claims as { claimId: string }[]).map((c) => c.claimId).sort();
  }

  it('a volunteer sees their own claims and nobody else’s', async () => {
    expect(await list('vol-one', 'volunteer')).toEqual(['l-a1', 'l-b1']);
    expect(await list('vol-two', 'volunteer')).toEqual(['l-a2']);
    expect(await list('vol-nothing', 'volunteer')).toEqual([]);
  });

  it('a shelter sees every claim against its own requests, whoever made them', async () => {
    expect(await list('shelter-demo', 'shelter', 'shelter-a')).toEqual(['l-a1', 'l-a2']);
    expect(await list('shelter-b-user', 'shelter', 'shelter-b')).toEqual(['l-b1']);
    expect(await list('shelter-c-user', 'shelter', 'shelter-c')).toEqual([]);
  });

  it('a centre sees the claims on its own stock', async () => {
    expect(await list('centre-demo', 'centre', 'centre-north')).toEqual(['l-a1', 'l-b1']);
    expect(await list('centre-s-user', 'centre', 'centre-south')).toEqual(['l-a2']);
  });

  it('an admin sees everything', async () => {
    expect(await list('admin-demo', 'admin')).toEqual(['l-a1', 'l-a2', 'l-b1']);
  });

  it('the list is newest first', async () => {
    const res = await t.app.inject({
      method: 'GET',
      url: '/claims',
      headers: await t.authHeader('admin-demo', 'admin'),
    });
    const ids = (res.json().claims as { claimId: string }[]).map((c) => c.claimId);
    expect(ids).toEqual(['l-b1', 'l-a2', 'l-a1']);
  });

  it('claims carry their live status, so the board reflects the lifecycle', async () => {
    await t.app.inject({
      method: 'PATCH',
      url: '/claims/l-a1/status',
      headers: await t.authHeader('centre-demo', 'centre', 'centre-north'),
      payload: { status: 'PICKED_UP' },
    });

    const res = await t.app.inject({
      method: 'GET',
      url: '/claims',
      headers: await t.authHeader('vol-one', 'volunteer'),
    });
    const byId = Object.fromEntries(
      (res.json().claims as { claimId: string; status: string }[]).map((c) => [
        c.claimId,
        c.status,
      ]),
    );
    expect(byId['l-a1']).toBe('PICKED_UP');
    expect(byId['l-b1']).toBe('CLAIMED');
  });

  it('an unauthenticated caller gets 401', async () => {
    const res = await t.app.inject({ method: 'GET', url: '/claims' });
    expect(res.statusCode).toBe(401);
  });
});
