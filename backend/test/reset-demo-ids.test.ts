/**
 * Phase 8.1 (BUGS.md P8-2): POST /admin/reset-demo keeps the demo user ids.
 *
 * On AWS the demo users are Cognito users whose ids are `sub` UUIDs. The reset
 * used to reseed with the local defaults (vol-demo, ...), which orphaned every
 * signed-in demo account. It now reads the demo USER rows before the wipe and
 * passes their ids back as SeedOptions.userIds, the lab volunteer included.
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { DynamoDb } from '../src/adapters/local/db.js';
import { FakeClock } from '../src/adapters/local/fake-clock.js';
import {
  DEFAULT_USER_IDS,
  LAB_VOLUNTEER,
  readSeededUserIds,
  resetDemoData,
  SECOND_VOLUNTEER,
} from '../src/core/seed.js';
import * as k from '../src/core/keys.js';
import { rowToUser } from '../src/core/rows.js';
import { makeTestApp, makeTestDb, type TestApp } from './helpers.js';

const NOW = '2026-12-19T10:00:00.000Z';
/** Non-default ids, shaped like Cognito subs. */
const SUBS = {
  volunteer: '11111111-1111-4111-8111-111111111111',
  shelter: '22222222-2222-4222-8222-222222222222',
  centre: '33333333-3333-4333-8333-333333333333',
  admin: '44444444-4444-4444-8444-444444444444',
  lab: '55555555-5555-4555-8555-555555555555',
} as const;

describe('readSeededUserIds', () => {
  let db: DynamoDb;
  let cleanup: () => Promise<void>;

  beforeAll(async () => {
    ({ db, cleanup } = await makeTestDb('read-ids'));
  });
  afterAll(async () => cleanup());

  it('finds the five demo ids a seed wrote, and ignores the second volunteer', async () => {
    await resetDemoData(db, { now: NOW, userIds: SUBS });
    expect(await readSeededUserIds(db)).toEqual(SUBS);
  });

  it('finds the local defaults on a locally seeded table', async () => {
    await resetDemoData(db, { now: NOW });
    expect(await readSeededUserIds(db)).toEqual({ ...DEFAULT_USER_IDS, lab: LAB_VOLUNTEER.userId });
  });

  it('returns nothing for an empty table, so a reset falls back to the defaults', async () => {
    await db.deleteAll();
    expect(await readSeededUserIds(db)).toEqual({});
  });
});

describe('POST /admin/reset-demo keeps the seeded user ids (P8-2)', () => {
  let db: DynamoDb;
  let cleanup: () => Promise<void>;
  let t: TestApp;

  beforeAll(async () => {
    ({ db, cleanup } = await makeTestDb('reset-ids'));
    t = await makeTestApp({ db, clock: new FakeClock(NOW), tag: 'reset-ids', allowDemoReset: true });
    await resetDemoData(db, { now: NOW, userIds: SUBS });
  });
  afterAll(async () => {
    await t.close();
    await cleanup();
  });

  it('reseeds with the same non-default ids, lab volunteer included', async () => {
    const token = await t.tokenFor({ userId: SUBS.admin, role: 'admin' });
    const res = await t.app.inject({
      method: 'POST',
      url: '/admin/reset-demo',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(res.statusCode).toBe(200);

    for (const [role, id] of Object.entries(SUBS)) {
      const row = await db.get(k.userKey(id));
      expect(row, `${role} user row`).toBeTruthy();
    }
    const lab = rowToUser((await db.get(k.userKey(SUBS.lab)))!);
    expect(lab.lab).toBe(true);
    const centre = rowToUser((await db.get(k.userKey(SUBS.centre)))!);
    expect(centre.orgId).toBeTruthy();

    // No default-id duplicates were written next to them.
    for (const id of [...Object.values(DEFAULT_USER_IDS), LAB_VOLUNTEER.userId]) {
      expect(await db.get(k.userKey(id)), id).toBeUndefined();
    }
    // The second volunteer keeps its fixed id.
    expect(await db.get(k.userKey(SECOND_VOLUNTEER.userId))).toBeTruthy();
  });
});
