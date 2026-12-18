/**
 * Phase 4 items 1, 2, 6: the admin surface.
 *
 * The brief asks for authz on ALL admin routes, so that is the first block and
 * it is table-driven: a route added later without a role guard fails here rather
 * than at a judge's fingertips. AGENTS.md rule 11 — role comes only from the
 * verified token, never the body.
 */

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { DynamoDb } from '../src/adapters/local/db.js';
import { FakeClock } from '../src/adapters/local/fake-clock.js';
import { resetDemoData } from '../src/core/seed.js';
import * as k from '../src/core/keys.js';
import { rowToAreaWeather, rowToOrg } from '../src/core/rows.js';
import { JOB_NAMES } from '../src/core/jobs/index.js';
import { DEMO, makeTestApp, makeTestDb, type TestApp } from './helpers.js';

const NOW = '2026-12-16T12:00:00.000Z';

/** Every admin-only route, with a body that would be valid if the role were. */
const ADMIN_ROUTES: ReadonlyArray<{
  method: 'GET' | 'POST' | 'PATCH';
  url: string;
  payload?: unknown;
}> = [
  { method: 'GET', url: '/admin/jobs' },
  { method: 'GET', url: '/admin/stock' },
  { method: 'GET', url: '/admin/deliveries' },
  { method: 'POST', url: '/admin/jobs/expireClaims/run' },
  { method: 'POST', url: '/admin/jobs/updateWeather/run' },
  { method: 'POST', url: '/admin/jobs/checkShortages/run' },
  { method: 'POST', url: '/admin/weather/override', payload: { area: 'Okhla', tempC: 1 } },
  { method: 'PATCH', url: '/orgs/shelter-a/verify', payload: { verified: true } },
  { method: 'POST', url: '/admin/reset-demo' },
];

describe('admin routes', () => {
  let db: DynamoDb;
  let cleanup: () => Promise<void>;
  let t: TestApp;
  let clock: FakeClock;

  beforeAll(async () => {
    const h = await makeTestDb('admin');
    db = h.db;
    cleanup = h.cleanup;
    clock = new FakeClock(NOW);
    t = await makeTestApp({ db, clock, tag: 'admin', allowDemoReset: true });
  });

  afterAll(async () => {
    await t.close();
    await cleanup();
  });

  beforeEach(async () => {
    clock.set(NOW);
    await resetDemoData(db, { now: NOW });
  });

  const asAdmin = async () => t.authHeader(DEMO.admin.userId, 'admin');

  /* ------------------------------------------------------------- authz */

  it('refuses every admin route without a token', async () => {
    for (const route of ADMIN_ROUTES) {
      const res = await t.app.inject({
        method: route.method,
        url: route.url,
        ...(route.payload ? { payload: route.payload } : {}),
      });
      expect(res.statusCode, `${route.method} ${route.url}`).toBe(401);
    }
  });

  it('refuses every admin route to a volunteer, a centre and a shelter', async () => {
    const others = [DEMO.volunteer, DEMO.centre, DEMO.shelter];

    for (const principal of others) {
      const orgId = 'orgId' in principal ? principal.orgId : undefined;
      const headers = await t.authHeader(principal.userId, principal.role, orgId);
      for (const route of ADMIN_ROUTES) {
        const res = await t.app.inject({
          method: route.method,
          url: route.url,
          headers,
          ...(route.payload ? { payload: route.payload } : {}),
        });
        expect(res.statusCode, `${principal.role} ${route.method} ${route.url}`).toBe(403);
        expect(res.json().error, `${principal.role} ${route.url}`).toBe('FORBIDDEN');
      }
    }
  });

  it('ignores a role claimed in the body', async () => {
    const res = await t.app.inject({
      method: 'POST',
      url: '/admin/reset-demo',
      headers: await t.authHeader(DEMO.volunteer.userId, 'volunteer'),
      payload: { role: 'admin', userId: 'admin-demo' },
    });
    expect(res.statusCode).toBe(403);
  });

  it('a volunteer cannot reach a wrong-token admin route by guessing an unknown job', async () => {
    // Role is checked before the job name, so a non-admin learns nothing about
    // which jobs exist.
    const res = await t.app.inject({
      method: 'POST',
      url: '/admin/jobs/doesNotExist/run',
      headers: await t.authHeader(DEMO.volunteer.userId, 'volunteer'),
    });
    expect(res.statusCode).toBe(403);
    expect(res.body).not.toContain('expireClaims');
  });

  /* --------------------------------------------------------- job runner */

  it('lists the schedulable jobs', async () => {
    const res = await t.app.inject({ method: 'GET', url: '/admin/jobs', headers: await asAdmin() });

    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.jobs.map((j: { name: string }) => j.name)).toEqual([...JOB_NAMES]);
    for (const job of body.jobs) {
      expect(job.cron, job.name).toMatch(/^[\d*/, -]+$/);
      expect(job.description, job.name).toBeTruthy();
    }
    // Tests never start a timer.
    expect(body.enabled).toBe(false);
  });

  it('runs each job on demand and reports what it did', async () => {
    for (const name of JOB_NAMES) {
      const res = await t.app.inject({
        method: 'POST',
        url: `/admin/jobs/${name}/run`,
        headers: await asAdmin(),
      });

      expect(res.statusCode, name).toBe(200);
      expect(res.json(), name).toMatchObject({ job: name, ranAt: NOW });
      expect(typeof res.json().examined, name).toBe('number');
      expect(typeof res.json().durationMs, name).toBe('number');
    }
  });

  it('answers 404 with the known job names for an unknown job', async () => {
    const res = await t.app.inject({
      method: 'POST',
      url: '/admin/jobs/sweepTheFloor/run',
      headers: await asAdmin(),
    });

    expect(res.statusCode).toBe(404);
    expect(res.json()).toMatchObject({ error: 'JOB_NOT_FOUND', jobs: [...JOB_NAMES] });
  });

  /* ---------------------------------------------------- weather override */

  it('forces a cold snap and rewrites the area row immediately', async () => {
    const res = await t.app.inject({
      method: 'POST',
      url: '/admin/weather/override',
      headers: await asAdmin(),
      payload: { area: 'Dwarka', tempC: -3 },
    });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      applied: true,
      area: { area: 'Dwarka', coldBoost: 20, tempC: -3, reason: 'Cold area -3C', updatedAt: NOW },
    });

    // Written through, not just echoed: the board reads this row.
    expect(await rowToAreaWeather(await db.get(k.areaKey('Dwarka')))).toMatchObject({
      coldBoost: 20,
      tempC: -3,
    });
  });

  it('holds the override so the next scheduled run agrees with it', async () => {
    await t.app.inject({
      method: 'POST',
      url: '/admin/weather/override',
      headers: await asAdmin(),
      payload: { area: 'Dwarka', tempC: -3 },
    });

    await t.app.inject({
      method: 'POST',
      url: '/admin/jobs/updateWeather/run',
      headers: await asAdmin(),
    });

    // Without the mock holding the override, the job would reset Dwarka to 19C.
    expect((await rowToAreaWeather(await db.get(k.areaKey('Dwarka')))).coldBoost).toBe(20);
  });

  it('rejects a nonsense override', async () => {
    const headers = await asAdmin();
    for (const payload of [
      {},
      { area: 'Okhla' },
      { tempC: 3 },
      { area: '', tempC: 3 },
      { area: 'Okhla', tempC: 'cold' },
      { area: 'Okhla', tempC: 900 },
      { area: 'Okhla', tempC: -200 },
      { area: 'Ok#hla', tempC: 3 },
    ]) {
      const res = await t.app.inject({
        method: 'POST',
        url: '/admin/weather/override',
        headers,
        payload,
      });
      expect(res.statusCode, JSON.stringify(payload)).toBe(400);
      expect(res.json().error).toBe('INVALID_INPUT');
    }
  });

  /* ------------------------------------------------------- org verifying */

  it('verifies an org and unverifies it again', async () => {
    const on = await t.app.inject({
      method: 'PATCH',
      url: '/orgs/shelter-a/verify',
      headers: await asAdmin(),
      payload: { verified: true },
    });
    expect(on.statusCode).toBe(200);
    expect(on.json().org).toMatchObject({ orgId: 'shelter-a', verified: true });
    expect(rowToOrg(await db.get(k.orgKey('shelter-a'))).verified).toBe(true);

    const off = await t.app.inject({
      method: 'PATCH',
      url: '/orgs/shelter-a/verify',
      headers: await asAdmin(),
      payload: { verified: false },
    });
    expect(off.json().org.verified).toBe(false);
    expect(rowToOrg(await db.get(k.orgKey('shelter-a'))).verified).toBe(false);
  });

  it('defaults to verifying when the body is empty', async () => {
    const res = await t.app.inject({
      method: 'PATCH',
      url: '/orgs/shelter-b/verify',
      headers: await asAdmin(),
      payload: {},
    });
    expect(res.json().org.verified).toBe(true);
  });

  it('keeps the org readable on the map after verifying', async () => {
    // The rewrite goes through orgToRow, so the GSI2 keys must survive it.
    await t.app.inject({
      method: 'PATCH',
      url: '/orgs/shelter-a/verify',
      headers: await asAdmin(),
      payload: { verified: true },
    });

    const orgs = (
      await t.app.inject({
        method: 'GET',
        url: '/orgs?type=shelter',
        headers: await asAdmin(),
      })
    ).json().orgs;

    const shelterA = orgs.find((o: { orgId: string }) => o.orgId === 'shelter-a');
    expect(shelterA).toMatchObject({ verified: true, type: 'shelter' });
  });

  it('404s for an org that does not exist', async () => {
    const res = await t.app.inject({
      method: 'PATCH',
      url: '/orgs/no-such-org/verify',
      headers: await asAdmin(),
      payload: { verified: true },
    });
    expect(res.statusCode).toBe(404);
    expect(res.json().error).toBe('ORG_NOT_FOUND');
  });

  it('rejects a bad verified value', async () => {
    const res = await t.app.inject({
      method: 'PATCH',
      url: '/orgs/shelter-a/verify',
      headers: await asAdmin(),
      payload: { verified: 'yes' },
    });
    expect(res.statusCode).toBe(400);
  });

  /* ---------------------------------------------------------- reset demo */

  it('resets the demo back to a known-good state, Proof Lab included', async () => {
    // Make a mess first.
    await db.update(k.requestKey('req-a-blanket'), { set: { remaining: 0 } });
    await db.update(k.areaKey('Okhla'), { set: { coldBoost: 20 } });

    const res = await t.app.inject({
      method: 'POST',
      url: '/admin/reset-demo',
      headers: await asAdmin(),
    });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ reset: true, includesLabData: true, at: NOW });
    expect(res.json().rows).toBeGreaterThan(0);
    expect(res.json().byEntity).toBeTruthy();

    const request = await db.get<{ remaining: number }>(k.requestKey('req-a-blanket'));
    expect(request?.remaining).toBe(50);
    expect((await rowToAreaWeather(await db.get(k.areaKey('Okhla')))).coldBoost).toBe(0);
    // The lab fixtures come back too, which is what the Proof Lab needs.
    expect(await db.get(k.requestKey('req-lab-blanket'))).toBeTruthy();
  });
});

/* ------------------------------------------------------------------------ */

describe('admin routes with the demo reset turned off', () => {
  let db: DynamoDb;
  let cleanup: () => Promise<void>;
  let t: TestApp;

  beforeAll(async () => {
    const h = await makeTestDb('admin-locked');
    db = h.db;
    cleanup = h.cleanup;
    t = await makeTestApp({ db, clock: new FakeClock(NOW), tag: 'admin-locked' });
    await resetDemoData(db, { now: NOW });
  });

  afterAll(async () => {
    await t.close();
    await cleanup();
  });

  it('hides reset-demo behind a 404 rather than a 403', async () => {
    const res = await t.app.inject({
      method: 'POST',
      url: '/admin/reset-demo',
      headers: await t.authHeader(DEMO.admin.userId, 'admin'),
    });

    // An endpoint that can delete every row should not confirm it exists in an
    // environment where it is switched off, not even to an admin.
    expect(res.statusCode).toBe(404);
    expect(res.json()).toMatchObject({ error: 'NOT_FOUND' });
    // And it really did nothing.
    expect(await db.get(k.requestKey('req-a-blanket'))).toBeTruthy();
  });

  it('still refuses a non-admin with 403, not 404', async () => {
    const res = await t.app.inject({
      method: 'POST',
      url: '/admin/reset-demo',
      headers: await t.authHeader(DEMO.volunteer.userId, 'volunteer'),
    });
    expect(res.statusCode).toBe(403);
  });
});
