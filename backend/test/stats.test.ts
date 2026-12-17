/**
 * Phase 4 item 5: the dashboard reads — /stats, /activity and /orgs.
 *
 * The KPI the brief is strictest about is peopleHelped: it counts Completed
 * requests ONLY. A "Covered" request means a volunteer promised, and a promise
 * has not warmed anybody, so counting it would overstate the impact number a
 * judge is being shown.
 */

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { DynamoDb } from '../src/adapters/local/db.js';
import { FakeClock } from '../src/adapters/local/fake-clock.js';
import { resetDemoData } from '../src/core/seed.js';
import * as k from '../src/core/keys.js';
import { activityToRow, requestToRow } from '../src/core/rows.js';
import { deriveRequestStatus } from '../src/core/request-status.js';
import { isOpenCritical, peopleHelpedBy } from '../src/core/stats.js';
import type { Request } from '../src/core/types.js';
import { DEMO, makeTestApp, makeTestDb, type TestApp } from './helpers.js';

const NOW = '2026-12-16T12:00:00.000Z';

function req(partial: Partial<Request> & { reqId: string }): Request {
  return {
    shelterId: 'shelter-a',
    itemId: 'BLANKET',
    qtyNeeded: 10,
    remaining: 10,
    confirmedQty: 0,
    urgency: 'NORMAL',
    peopleCount: 7,
    note: 'fixture',
    createdAt: NOW,
    ...partial,
  };
}

describe('peopleHelpedBy', () => {
  it('counts a Completed request and nothing else', () => {
    const completed = req({
      reqId: 'done',
      qtyNeeded: 10,
      remaining: 0,
      confirmedQty: 10,
      peopleCount: 7,
    });
    const covered = req({
      reqId: 'covered',
      qtyNeeded: 10,
      remaining: 0,
      confirmedQty: 4,
      peopleCount: 100,
    });
    const partial = req({
      reqId: 'partial',
      qtyNeeded: 10,
      remaining: 6,
      confirmedQty: 0,
      peopleCount: 100,
    });
    const open = req({ reqId: 'open', peopleCount: 100 });
    const cancelled = req({
      reqId: 'cancelled',
      qtyNeeded: 10,
      remaining: 0,
      confirmedQty: 10,
      peopleCount: 100,
      cancelledAt: NOW,
    });

    // Sanity on the statuses first, so a failure below points at the right file.
    expect(deriveRequestStatus(completed)).toBe('Completed');
    expect(deriveRequestStatus(covered)).toBe('Covered');
    expect(deriveRequestStatus(partial)).toBe('Partially covered');
    expect(deriveRequestStatus(open)).toBe('Open');
    expect(deriveRequestStatus(cancelled)).toBe('Cancelled');

    expect(peopleHelpedBy([completed, covered, partial, open, cancelled])).toBe(7);
  });

  it('ignores Proof Lab requests however complete they are', () => {
    const labDone = req({
      reqId: 'lab',
      qtyNeeded: 10,
      remaining: 0,
      confirmedQty: 10,
      peopleCount: 999,
      lab: true,
    });
    expect(peopleHelpedBy([labDone])).toBe(0);
  });

  it('sums several completed requests, double-counting shelters as documented', () => {
    const a = req({ reqId: 'a', qtyNeeded: 5, remaining: 0, confirmedQty: 5, peopleCount: 10 });
    const b = req({ reqId: 'b', qtyNeeded: 5, remaining: 0, confirmedQty: 5, peopleCount: 20 });
    expect(peopleHelpedBy([a, b])).toBe(30);
  });
});

describe('isOpenCritical', () => {
  it('needs CRITICAL, uncancelled and still short, all three', () => {
    expect(isOpenCritical(req({ reqId: '1', urgency: 'CRITICAL', remaining: 3 }))).toBe(true);
    expect(isOpenCritical(req({ reqId: '2', urgency: 'HIGH', remaining: 3 }))).toBe(false);
    expect(isOpenCritical(req({ reqId: '3', urgency: 'CRITICAL', remaining: 0 }))).toBe(false);
    expect(
      isOpenCritical(req({ reqId: '4', urgency: 'CRITICAL', remaining: 3, cancelledAt: NOW })),
    ).toBe(false);
  });
});

describe('dashboard reads', () => {
  let db: DynamoDb;
  let cleanup: () => Promise<void>;
  let t: TestApp;
  let clock: FakeClock;

  beforeAll(async () => {
    const h = await makeTestDb('stats');
    db = h.db;
    cleanup = h.cleanup;
    clock = new FakeClock(NOW);
    t = await makeTestApp({ db, clock, tag: 'stats' });
  });

  afterAll(async () => {
    await t.close();
    await cleanup();
  });

  beforeEach(async () => {
    clock.set(NOW);
    await resetDemoData(db, { now: NOW });
  });

  const asRole = async (
    p: { userId: string; role: 'volunteer' | 'shelter' | 'centre' | 'admin' },
    url: string,
  ) => t.app.inject({ method: 'GET', url, headers: await t.authHeader(p.userId, p.role) });

  /* ------------------------------------------------------------- /stats */

  it('needs a token on every dashboard read', async () => {
    for (const url of ['/stats', '/activity', '/orgs']) {
      expect((await t.app.inject({ method: 'GET', url })).statusCode, url).toBe(401);
    }
  });

  it('reports the seeded figures to any role', async () => {
    for (const principal of [DEMO.volunteer, DEMO.shelter, DEMO.centre, DEMO.admin]) {
      const res = await asRole(principal, '/stats');
      expect(res.statusCode, principal.role).toBe(200);
      expect(res.json(), principal.role).toMatchObject({
        itemsDelivered: 0,
        conflictsPrevented: 0,
        // req-a CRITICAL; req-lab-blanket is CRITICAL too but is Proof Lab.
        openCritical: 1,
        peopleHelped: 0,
        openRequests: 4,
        weatherMode: 'mock',
        generatedAt: NOW,
        sampleData: true,
      });
    }
  });

  it('counts peopleHelped only once a request is Completed', async () => {
    // Covered: remaining is 0, but nothing has been confirmed received.
    await db.put(
      requestToRow(req({ reqId: 'req-covered', qtyNeeded: 10, remaining: 0, peopleCount: 50 })),
    );
    expect((await asRole(DEMO.admin, '/stats')).json().peopleHelped).toBe(0);

    // Completed: the shelter confirmed the lot.
    await db.update(k.requestKey('req-covered'), { set: { confirmedQty: 10 } });
    expect((await asRole(DEMO.admin, '/stats')).json().peopleHelped).toBe(50);
  });

  it('excludes Proof Lab requests from every computed figure', async () => {
    await db.put(
      requestToRow(
        req({
          reqId: 'req-lab-done',
          urgency: 'CRITICAL',
          qtyNeeded: 10,
          remaining: 0,
          confirmedQty: 10,
          peopleCount: 999,
          lab: true,
        }),
      ),
    );

    const body = (await asRole(DEMO.admin, '/stats')).json();
    expect(body.peopleHelped).toBe(0);
    expect(body.openCritical).toBe(1);
  });

  /* ---------------------------------------------------------- /activity */

  it('hides Proof Lab activity from everyone but an admin', async () => {
    await db.put(
      activityToRow({
        activityId: 'lab-row',
        text: 'Proof Lab: a claim was forced to lose a race.',
        type: 'CLAIM',
        ts: '2026-12-16T11:59:00.000Z',
        ttl: 4102444800,
        lab: true,
      }),
    );

    const volunteerFeed = (await asRole(DEMO.volunteer, '/activity')).json().activity;
    const adminFeed = (await asRole(DEMO.admin, '/activity')).json().activity;

    expect(volunteerFeed.some((a: { activityId: string }) => a.activityId === 'lab-row')).toBe(
      false,
    );
    expect(adminFeed.some((a: { activityId: string }) => a.activityId === 'lab-row')).toBe(true);
  });

  it('gives a non-admin a full page even when the Proof Lab has been busy', async () => {
    for (let i = 0; i < 8; i += 1) {
      await db.put(
        activityToRow({
          activityId: `lab-${i}`,
          text: `Proof Lab row ${i}`,
          type: 'CLAIM',
          ts: `2026-12-16T11:5${i}:00.000Z`,
          ttl: 4102444800,
          lab: true,
        }),
      );
      await db.put(
        activityToRow({
          activityId: `real-${i}`,
          text: `Real row ${i}`,
          type: 'CLAIM',
          ts: `2026-12-16T10:5${i}:00.000Z`,
          ttl: 4102444800,
        }),
      );
    }

    const feed = (await asRole(DEMO.volunteer, '/activity?limit=5')).json().activity;
    // Five real rows, not five minus however many lab rows were in the way.
    expect(feed).toHaveLength(5);
    expect(feed.every((a: { lab?: boolean }) => a.lab !== true)).toBe(true);
  });

  it('returns the feed newest first and honours limit', async () => {
    const feed = (await asRole(DEMO.admin, '/activity?limit=1')).json().activity;
    expect(feed).toHaveLength(1);
    expect(feed[0].activityId).toBe('seed-welcome');
  });

  it('rejects a nonsense activity limit', async () => {
    for (const qs of ['?limit=0', '?limit=-3', '?limit=nope', '?limit=201']) {
      const res = await asRole(DEMO.volunteer, `/activity${qs}`);
      expect(res.statusCode, qs).toBe(400);
      expect(res.json().error).toBe('INVALID_INPUT');
    }
  });

  /* -------------------------------------------------------------- /orgs */

  it('returns centres and shelters with coordinates for the map', async () => {
    const body = (await asRole(DEMO.volunteer, '/orgs')).json();

    expect(body.sampleData).toBe(true);
    const ids = body.orgs.map((o: { orgId: string }) => o.orgId);
    expect(ids).toContain('centre-north');
    expect(ids).toContain('shelter-a');

    for (const org of body.orgs) {
      expect(typeof org.lat, org.orgId).toBe('number');
      expect(typeof org.lng, org.orgId).toBe('number');
      expect(org.area, org.orgId).toBeTruthy();
    }
  });

  it('keeps Proof Lab pins off the map for a non-admin', async () => {
    const volunteerIds = (await asRole(DEMO.volunteer, '/orgs'))
      .json()
      .orgs.map((o: { orgId: string }) => o.orgId);
    const adminIds = (await asRole(DEMO.admin, '/orgs'))
      .json()
      .orgs.map((o: { orgId: string }) => o.orgId);

    expect(volunteerIds).not.toContain('centre-lab');
    expect(volunteerIds).not.toContain('shelter-lab');
    expect(adminIds).toContain('centre-lab');
    expect(adminIds).toContain('shelter-lab');
  });

  it('filters by type', async () => {
    const centres = (await asRole(DEMO.volunteer, '/orgs?type=centre')).json().orgs;
    const shelters = (await asRole(DEMO.volunteer, '/orgs?type=shelter')).json().orgs;

    expect(centres.length).toBeGreaterThan(0);
    expect(centres.every((o: { type: string }) => o.type === 'centre')).toBe(true);
    expect(shelters.every((o: { type: string }) => o.type === 'shelter')).toBe(true);
  });

  it('rejects an unknown type', async () => {
    const res = await asRole(DEMO.volunteer, '/orgs?type=warehouse');
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toBe('INVALID_INPUT');
  });
});
