/**
 * GET /catalog and the second sample volunteer.
 *
 * The catalogue is the authority for item names in both languages: the frontend
 * used to mirror the list in a constant, so the Hindi names existed twice and
 * could drift from the rows the API validates against.
 */

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { DynamoDb } from '../src/adapters/local/db.js';
import { resetDemoData, SECOND_VOLUNTEER } from '../src/core/seed.js';
import { FakeClock } from '../src/adapters/local/fake-clock.js';
import { rowToUser } from '../src/core/rows.js';
import * as k from '../src/core/keys.js';
import { makeTestApp, makeTestDb, type TestApp } from './helpers.js';

const NOW = '2026-12-16T12:00:00.000Z';

describe('catalog', () => {
  let db: DynamoDb;
  let cleanup: () => Promise<void>;
  let t: TestApp;

  beforeAll(async () => {
    const h = await makeTestDb('catalog');
    db = h.db;
    cleanup = h.cleanup;
    t = await makeTestApp({ db, clock: new FakeClock(NOW), tag: 'catalog' });
  });

  afterAll(async () => {
    await t.close();
    await cleanup();
  });

  beforeEach(async () => {
    await resetDemoData(db, { now: NOW });
  });

  it('serves every item with an English and a Hindi name', async () => {
    const res = await t.app.inject({
      method: 'GET',
      url: '/catalog',
      headers: await t.authHeader('vol-demo', 'volunteer'),
    });

    expect(res.statusCode).toBe(200);
    const items = res.json().items as { itemId: string; nameEn: string; nameHi: string }[];

    expect(items.map((i) => i.itemId)).toEqual(['BLANKET', 'JACKET-L', 'SOCKS', 'SWEATER-M']);
    for (const item of items) {
      expect(item.nameEn.length, `${item.itemId} needs an English name`).toBeGreaterThan(0);
      expect(item.nameHi.length, `${item.itemId} needs a Hindi name`).toBeGreaterThan(0);
      // Hindi, not a copy of the English: at least one Devanagari character.
      expect(item.nameHi, `${item.itemId} nameHi must be Devanagari`).toMatch(/[ऀ-ॿ]/);
    }
  });

  it('names every item in Bengali, Marathi, Telugu, Tamil and Gujarati, each in its own script', async () => {
    const res = await t.app.inject({
      method: 'GET',
      url: '/catalog',
      headers: await t.authHeader('vol-demo', 'volunteer'),
    });
    const items = res.json().items as { itemId: string; names?: Record<string, string> }[];

    const SCRIPT: Record<string, RegExp> = {
      bn: /[\u0980-\u09FF]/,
      mr: /[\u0900-\u097F]/,
      te: /[\u0C00-\u0C7F]/,
      ta: /[\u0B80-\u0BFF]/,
      gu: /[\u0A80-\u0AFF]/,
    };
    for (const item of items) {
      for (const [code, script] of Object.entries(SCRIPT)) {
        expect(item.names?.[code], `${item.itemId} ${code}`).toMatch(script);
      }
    }
  });

  it('is open to every signed-in role and closed to anonymous callers', async () => {
    for (const [userId, role, orgId] of [
      ['vol-demo', 'volunteer', undefined],
      ['shelter-demo', 'shelter', 'shelter-a'],
      ['centre-demo', 'centre', 'centre-north'],
      ['admin-demo', 'admin', undefined],
    ] as const) {
      const res = await t.app.inject({
        method: 'GET',
        url: '/catalog',
        headers: await t.authHeader(userId, role, orgId),
      });
      expect(res.statusCode, `${role} should be able to read the catalogue`).toBe(200);
    }

    const anon = await t.app.inject({ method: 'GET', url: '/catalog' });
    expect(anon.statusCode).toBe(401);
  });
});

describe('the second sample volunteer', () => {
  let db: DynamoDb;
  let cleanup: () => Promise<void>;
  let t: TestApp;

  beforeAll(async () => {
    const h = await makeTestDb('vol2');
    db = h.db;
    cleanup = h.cleanup;
    t = await makeTestApp({ db, clock: new FakeClock(NOW), tag: 'vol2' });
  });

  afterAll(async () => {
    await t.close();
    await cleanup();
  });

  beforeEach(async () => {
    await resetDemoData(db, { now: NOW });
  });

  it('is seeded, labelled sample, and NOT lab data', async () => {
    const row = await db.get(k.userKey(SECOND_VOLUNTEER.userId));
    expect(row).toBeDefined();

    const user = rowToUser(row);
    expect(user.role).toBe('volunteer');
    expect(user.sample).toBe(true);
    // Rule 13 keeps lab data off the board; this volunteer must be ordinary.
    expect(user.lab).toBeUndefined();
  });

  it('can sign in and claim, so two volunteers can race for one bundle', async () => {
    const login = await t.app.inject({
      method: 'POST',
      url: '/auth/demo-login',
      payload: { userId: SECOND_VOLUNTEER.userId },
    });
    expect(login.statusCode).toBe(200);
    expect(login.json().user.role).toBe('volunteer');

    const claim = await t.app.inject({
      method: 'POST',
      url: '/claims',
      headers: { authorization: `Bearer ${login.json().token}` },
      payload: {
        claimId: 'claim-second-volunteer-1',
        requestId: 'req-a-blanket',
        centreId: 'centre-north',
        qty: 1,
      },
    });
    expect(claim.statusCode).toBe(201);
    expect(claim.json().claim.volunteerId).toBe(SECOND_VOLUNTEER.userId);
  });
});
