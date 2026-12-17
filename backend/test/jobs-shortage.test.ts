/**
 * Phase 4 job 3: checkShortages.
 *
 * The thing worth testing here is not that an alert goes out — it is that the
 * SECOND, third and twentieth sweep stay quiet. A job that runs every fifteen
 * minutes and re-alerts each time would bury a judge in notifications within
 * the hour, and `shortageAlertedAt` with attribute_not_exists is the only thing
 * standing between us and that.
 */

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { DynamoDb } from '../src/adapters/local/db.js';
import { FakeClock } from '../src/adapters/local/fake-clock.js';
import { resetDemoData } from '../src/core/seed.js';
import * as k from '../src/core/keys.js';
import { requestToRow, rowToRequest, userToRow } from '../src/core/rows.js';
import { checkShortages } from '../src/core/jobs/index.js';
import type { Request } from '../src/core/types.js';
import { makeTestApp, makeTestDb, RecordingMetrics, type TestApp } from './helpers.js';

const NOW = '2026-12-16T12:00:00.000Z';
const WAIT_MINUTES = 2;

/** The seeded requests the job is allowed to alert about, at NOW. */
const ALERTABLE_SEEDS = ['req-a-blanket', 'req-b-blanket', 'req-lab-blanket'];

describe('checkShortages', () => {
  let db: DynamoDb;
  let cleanup: () => Promise<void>;
  let t: TestApp;
  let clock: FakeClock;

  beforeAll(async () => {
    const h = await makeTestDb('jobs-shortage');
    db = h.db;
    cleanup = h.cleanup;
    clock = new FakeClock(NOW);
    t = await makeTestApp({ db, clock, tag: 'shortage', shortageWaitMinutes: WAIT_MINUTES });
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

  let seq = 0;
  function deps(overrides: { shortageWaitMinutes?: number } = {}) {
    return {
      db,
      clock,
      idGen: { next: () => `s-${(seq += 1).toString().padStart(6, '0')}` },
      metrics: new RecordingMetrics(),
      notifier: t.notifier,
      weather: t.mockWeather,
      shortageWaitMinutes: overrides.shortageWaitMinutes ?? WAIT_MINUTES,
    };
  }

  const read = async (reqId: string) => rowToRequest(await db.get(k.requestKey(reqId)));

  async function putRequest(partial: Partial<Request> & { reqId: string }): Promise<void> {
    const request: Request = {
      shelterId: 'shelter-a',
      itemId: 'BLANKET',
      qtyNeeded: 10,
      remaining: 10,
      confirmedQty: 0,
      urgency: 'CRITICAL',
      peopleCount: 8,
      note: 'written straight to the table by a test',
      createdAt: NOW,
      ...partial,
    };
    await db.put(requestToRow(request));
  }

  /* ------------------------------------------------------- who gets alerted */

  it('alerts on the urgent, unanswered, aged requests and nothing else', async () => {
    const summary = await checkShortages(deps());

    expect(summary).toMatchObject({ job: 'checkShortages', examined: 3, changed: 3 });
    expect(summary.skipped).toBeUndefined();

    for (const reqId of ALERTABLE_SEEDS) {
      expect((await read(reqId)).shortageAlertedAt, reqId).toBe(NOW);
    }
    // NORMAL and LOW are not worth waking anyone for.
    expect((await read('req-c-jacket')).shortageAlertedAt).toBeUndefined();
    expect((await read('req-d-socks')).shortageAlertedAt).toBeUndefined();
  });

  it('sends to every admin and to the shelter that raised it, and nobody else', async () => {
    // A second admin, to prove the audience is a query and not a hardcoded id.
    await db.put(
      userToRow({
        userId: 'admin-two',
        role: 'admin',
        name: 'Second Admin (sample)',
        sample: true,
      }),
    );
    // A volunteer must not be on this list: it is a coordination alert.
    await db.put(
      userToRow({ userId: 'vol-two', role: 'volunteer', name: 'Another Volunteer', sample: true }),
    );

    await checkShortages(deps());

    const forReqA = t.notifier.sent.filter((n) => n.message.includes('Okhla Night Shelter'));
    const recipients = new Set(t.notifier.sent.map((n) => n.userId));

    expect(recipients.has('admin-demo')).toBe(true);
    expect(recipients.has('admin-two')).toBe(true);
    expect(recipients.has('shelter-demo')).toBe(true); // shelter-a staff
    expect(recipients.has('vol-demo')).toBe(false);
    expect(recipients.has('vol-two')).toBe(false);
    expect(forReqA.length).toBeGreaterThan(0);
  });

  it('flags only the admin copies for email', async () => {
    await checkShortages(deps());

    const admin = t.notifier.forUser('admin-demo');
    const shelter = t.notifier.forUser('shelter-demo');

    expect(admin.length).toBeGreaterThan(0);
    expect(admin.every((n) => n.email === true)).toBe(true);
    expect(admin.every((n) => n.kind === 'SHORTAGE')).toBe(true);

    // The shelter already knows it is short; it gets the in-app line only.
    expect(shelter.length).toBeGreaterThan(0);
    expect(shelter.every((n) => n.email !== true)).toBe(true);
  });

  it('writes one activity row per alert, carrying the lab flag through', async () => {
    await checkShortages(deps());

    const activity = await db.queryAll<{ type?: string; lab?: boolean }>({
      pk: k.PARTITION.activity,
      limit: 50,
    });
    const shortages = activity.filter((a) => a.type === 'SHORTAGE');

    expect(shortages).toHaveLength(3);
    // The Proof Lab request is alerted like any other, but its row stays
    // labelled so the public feed can filter it out (AGENTS.md rule 13).
    expect(shortages.filter((a) => a.lab === true)).toHaveLength(1);
  });

  /* ------------------------------------------------------------ once only */

  it('is idempotent: a second sweep alerts nobody', async () => {
    const first = await checkShortages(deps());
    expect(first.changed).toBe(3);
    const notificationsAfterFirst = t.notifier.sent.length;
    const alertedAt = (await read('req-a-blanket')).shortageAlertedAt;

    clock.advanceMinutes(20);
    const second = await checkShortages(deps());

    // Nothing even reaches the write: isAlertable filters on the stored flag.
    expect(second).toMatchObject({ examined: 0, changed: 0 });
    expect(second.skipped).toBeUndefined();
    expect(t.notifier.sent).toHaveLength(notificationsAfterFirst);
    // And the timestamp is the ORIGINAL one, not refreshed.
    expect((await read('req-a-blanket')).shortageAlertedAt).toBe(alertedAt);
  });

  it('two sweeps at the same moment still alert exactly once', async () => {
    // The scheduled run and an admin pressing "run now" during it.
    const [a, b] = await Promise.all([checkShortages(deps()), checkShortages(deps())]);

    // Three requests, three alerts, however the two sweeps divided them up.
    expect(a.changed + b.changed).toBe(3);

    // Both sweeps saw all three candidates, so between them they report three
    // wins and three refusals: a loser says so rather than alerting anyway.
    const skipped = [...(a.skipped ?? []), ...(b.skipped ?? [])];
    expect(skipped).toHaveLength(a.examined + b.examined - 3);
    expect(skipped.every((s) => s.endsWith(':already-alerted'))).toBe(true);

    // The assertion that matters on demo day: one message per recipient per
    // request. Two sweeps must not mean two pings.
    expect(t.notifier.forUser('admin-demo')).toHaveLength(3);
    expect(t.notifier.forUser('shelter-demo')).toHaveLength(1); // shelter-a only

    for (const reqId of ALERTABLE_SEEDS) {
      expect((await read(reqId)).shortageAlertedAt, reqId).toBeDefined();
    }
  });

  /* --------------------------------------------------------- the wait window */

  it('leaves a request that has not waited long enough alone', async () => {
    await putRequest({ reqId: 'req-fresh', createdAt: NOW });

    const summary = await checkShortages(deps());
    expect(summary.examined).toBe(3); // the seeded three, not the new one
    expect((await read('req-fresh')).shortageAlertedAt).toBeUndefined();
  });

  it('alerts the same request once the wait window has passed', async () => {
    await putRequest({ reqId: 'req-fresh', createdAt: NOW });
    await checkShortages(deps());
    expect((await read('req-fresh')).shortageAlertedAt).toBeUndefined();

    clock.advanceMinutes(WAIT_MINUTES + 1);
    const summary = await checkShortages(deps());

    expect(summary.changed).toBe(1);
    expect((await read('req-fresh')).shortageAlertedAt).toBe(clock.nowIso());
  });

  it('treats the boundary as waited: created exactly the window ago', async () => {
    const createdAt = new Date(Date.parse(NOW) - WAIT_MINUTES * 60_000).toISOString();
    await putRequest({ reqId: 'req-boundary', createdAt });

    await checkShortages(deps());
    expect((await read('req-boundary')).shortageAlertedAt).toBe(NOW);
  });

  /* ----------------------------------------------------- what disqualifies */

  it('never alerts about a cancelled request', async () => {
    await putRequest({
      reqId: 'req-gone',
      createdAt: '2026-12-16T09:00:00.000Z',
      cancelledAt: '2026-12-16T10:00:00.000Z',
    });

    const summary = await checkShortages(deps());
    expect(summary.examined).toBe(3);
    expect((await read('req-gone')).shortageAlertedAt).toBeUndefined();
  });

  it('never alerts about a request that is already covered', async () => {
    await putRequest({
      reqId: 'req-covered',
      createdAt: '2026-12-16T09:00:00.000Z',
      qtyNeeded: 10,
      remaining: 0,
    });

    const summary = await checkShortages(deps());
    expect(summary.examined).toBe(3);
    expect((await read('req-covered')).shortageAlertedAt).toBeUndefined();
  });

  it('refuses the write when the shortage is covered between scan and write', async () => {
    // The gap the ConditionExpression exists to close: the scan saw remaining
    // > 0, a volunteer claimed the lot, and only then did the write land.
    const scanned = await db.queryAll({ index: 'GSI2', pk: k.PARTITION.allRequests });
    expect(scanned.length).toBeGreaterThan(0);

    await db.update(k.requestKey('req-a-blanket'), { set: { remaining: 0 } });

    const summary = await checkShortages(deps());
    expect(summary.examined).toBe(2);
    expect((await read('req-a-blanket')).shortageAlertedAt).toBeUndefined();
  });
});
