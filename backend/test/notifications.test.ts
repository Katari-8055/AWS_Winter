/**
 * Phase 4 item 4: the in-app inbox the UI polls every five seconds.
 *
 * AGENTS.md rule 11: a user must never read or change another org's data. Here
 * the partition key IS the verified user id, so the test that matters is the
 * one proving a notification id from someone else's inbox does nothing at all.
 */

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { DynamoDb } from '../src/adapters/local/db.js';
import { FakeClock } from '../src/adapters/local/fake-clock.js';
import { LocalNotifier } from '../src/adapters/local/notifier.js';
import type { NotificationKind } from '../src/ports/notifier.js';
import { resetDemoData } from '../src/core/seed.js';
import { DEMO, makeTestApp, makeTestDb, type TestApp } from './helpers.js';

const NOW = '2026-12-16T12:00:00.000Z';

describe('notifications', () => {
  let db: DynamoDb;
  let cleanup: () => Promise<void>;
  let t: TestApp;
  let clock: FakeClock;
  let notifier: LocalNotifier;
  let seq = 0;

  beforeAll(async () => {
    const h = await makeTestDb('notifications');
    db = h.db;
    cleanup = h.cleanup;
    clock = new FakeClock(NOW);
    t = await makeTestApp({ db, clock, tag: 'notif' });
    notifier = new LocalNotifier({
      db,
      clock,
      idGen: { next: () => `n-${(seq += 1).toString().padStart(4, '0')}` },
      log: false,
    });
  });

  afterAll(async () => {
    await t.close();
    await cleanup();
  });

  beforeEach(async () => {
    clock.set(NOW);
    await resetDemoData(db, { now: NOW });
  });

  /** Sends one notification and returns its id. */
  async function sendTo(
    userId: string,
    message: string,
    kind: NotificationKind = 'SYSTEM',
  ): Promise<string> {
    const before = seq;
    await notifier.send({ userId, message, kind });
    return `n-${(before + 1).toString().padStart(4, '0')}`;
  }

  const get = async (
    principal: { userId: string; role: 'volunteer' | 'shelter' | 'admin' },
    qs = '',
  ) =>
    t.app.inject({
      method: 'GET',
      url: `/notifications${qs}`,
      headers: await t.authHeader(principal.userId, principal.role),
    });

  it('needs a token', async () => {
    expect((await t.app.inject({ method: 'GET', url: '/notifications' })).statusCode).toBe(401);
    expect(
      (await t.app.inject({ method: 'POST', url: '/notifications/read', payload: {} })).statusCode,
    ).toBe(401);
  });

  it('is empty, and says so without failing, for a user with no notifications', async () => {
    const res = await get(DEMO.volunteer);

    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ notifications: [], unreadCount: 0, sampleData: true });
  });

  it('returns a user their own notifications, newest first', async () => {
    await sendTo(DEMO.volunteer.userId, 'first');
    clock.advanceMinutes(1);
    await sendTo(DEMO.volunteer.userId, 'second');
    clock.advanceMinutes(1);
    await sendTo(DEMO.volunteer.userId, 'third');

    const body = (await get(DEMO.volunteer)).json();

    expect(body.notifications.map((n: { message: string }) => n.message)).toEqual([
      'third',
      'second',
      'first',
    ]);
    expect(body.unreadCount).toBe(3);
    expect(body.notifications[0]).toMatchObject({ read: false, kind: 'SYSTEM' });
  });

  it('shows one user nothing of another user inbox', async () => {
    await sendTo(DEMO.volunteer.userId, 'for the volunteer');
    await sendTo(DEMO.shelter.userId, 'for the shelter');

    const volunteer = (await get(DEMO.volunteer)).json();
    const shelter = (await get(DEMO.shelter)).json();

    expect(volunteer.notifications).toHaveLength(1);
    expect(volunteer.notifications[0].message).toBe('for the volunteer');
    expect(shelter.notifications).toHaveLength(1);
    expect(shelter.notifications[0].message).toBe('for the shelter');
  });

  it('filters to unread but still counts them all', async () => {
    const first = await sendTo(DEMO.volunteer.userId, 'read this one');
    clock.advanceMinutes(1);
    await sendTo(DEMO.volunteer.userId, 'still unread');

    await t.app.inject({
      method: 'POST',
      url: '/notifications/read',
      headers: await t.authHeader(DEMO.volunteer.userId, 'volunteer'),
      payload: { ids: [first] },
    });

    const all = (await get(DEMO.volunteer)).json();
    expect(all.notifications).toHaveLength(2);
    expect(all.unreadCount).toBe(1);

    const unread = (await get(DEMO.volunteer, '?unread=true')).json();
    expect(unread.notifications).toHaveLength(1);
    expect(unread.notifications[0].message).toBe('still unread');
    expect(unread.unreadCount).toBe(1);
  });

  it('honours limit', async () => {
    for (let i = 0; i < 5; i += 1) {
      await sendTo(DEMO.volunteer.userId, `message ${i}`);
      clock.advanceMinutes(1);
    }

    const body = (await get(DEMO.volunteer, '?limit=2')).json();
    expect(body.notifications).toHaveLength(2);
    expect(body.notifications[0].message).toBe('message 4');
  });

  it('rejects a nonsense limit rather than guessing', async () => {
    for (const qs of ['?limit=0', '?limit=-1', '?limit=abc', '?limit=500']) {
      const res = await get(DEMO.volunteer, qs);
      expect(res.statusCode, qs).toBe(400);
      expect(res.json().error, qs).toBe('INVALID_INPUT');
    }
  });

  /* ----------------------------------------------------------- marking read */

  it('marks everything read when no ids are given', async () => {
    await sendTo(DEMO.volunteer.userId, 'one');
    clock.advanceMinutes(1);
    await sendTo(DEMO.volunteer.userId, 'two');

    const res = await t.app.inject({
      method: 'POST',
      url: '/notifications/read',
      headers: await t.authHeader(DEMO.volunteer.userId, 'volunteer'),
      payload: {},
    });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ marked: 2, unreadCount: 0 });
    expect((await get(DEMO.volunteer)).json().unreadCount).toBe(0);
  });

  it('is idempotent: marking twice marks nothing the second time', async () => {
    await sendTo(DEMO.volunteer.userId, 'one');
    const header = await t.authHeader(DEMO.volunteer.userId, 'volunteer');

    const first = await t.app.inject({
      method: 'POST',
      url: '/notifications/read',
      headers: header,
      payload: {},
    });
    const second = await t.app.inject({
      method: 'POST',
      url: '/notifications/read',
      headers: header,
      payload: {},
    });

    expect(first.json()).toEqual({ marked: 1, unreadCount: 0 });
    expect(second.json()).toEqual({ marked: 0, unreadCount: 0 });
  });

  it('cannot mark somebody else notification read', async () => {
    const shelterNotif = await sendTo(DEMO.shelter.userId, 'for the shelter');

    const res = await t.app.inject({
      method: 'POST',
      url: '/notifications/read',
      headers: await t.authHeader(DEMO.volunteer.userId, 'volunteer'),
      payload: { ids: [shelterNotif] },
    });

    // Not a 403 and not a 404: the id simply is not in this user partition, so
    // there is nothing to mark and nothing is leaked about whether it exists.
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ marked: 0, unreadCount: 0 });
    expect((await get(DEMO.shelter)).json().unreadCount).toBe(1);
  });

  it('ignores an unknown id without failing', async () => {
    await sendTo(DEMO.volunteer.userId, 'one');

    const res = await t.app.inject({
      method: 'POST',
      url: '/notifications/read',
      headers: await t.authHeader(DEMO.volunteer.userId, 'volunteer'),
      payload: { ids: ['does-not-exist'] },
    });

    expect(res.json()).toEqual({ marked: 0, unreadCount: 1 });
  });

  it('rejects a malformed body', async () => {
    const header = await t.authHeader(DEMO.volunteer.userId, 'volunteer');
    for (const payload of [{ ids: 'not-an-array' }, { ids: [''] }, { ids: [1, 2] }]) {
      const res = await t.app.inject({
        method: 'POST',
        url: '/notifications/read',
        headers: header,
        payload,
      });
      expect(res.statusCode, JSON.stringify(payload)).toBe(400);
      expect(res.json().error).toBe('INVALID_INPUT');
    }
  });
});
