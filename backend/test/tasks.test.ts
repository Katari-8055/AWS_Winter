import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { DynamoDb } from '../src/adapters/local/db.js';
import { seedDemoData } from '../src/core/seed.js';
import { FakeClock } from '../src/adapters/local/fake-clock.js';
import { makeTestApp, makeTestDb, type TestApp } from './helpers.js';

const NOW = '2026-12-16T12:00:00.000Z';

describe('GET /tasks', () => {
  let db: DynamoDb;
  let cleanup: () => Promise<void>;
  let t: TestApp;

  beforeAll(async () => {
    const h = await makeTestDb('tasks');
    db = h.db;
    cleanup = h.cleanup;
    await seedDemoData(db, { now: NOW });
    t = await makeTestApp({ db, clock: new FakeClock(NOW) });
  });

  afterAll(async () => {
    await t.close();
    await cleanup();
  });

  async function board(query = '') {
    const res = await t.app.inject({
      method: 'GET',
      url: `/tasks${query}`,
      headers: await t.authHeader('vol-demo', 'volunteer'),
    });
    expect(res.statusCode).toBe(200);
    return res.json();
  }

  it('returns one task per active request x stocked centre', async () => {
    const { tasks } = await board();
    // 4 non-lab requests. BLANKET requests (a, b) pair with 2 non-lab centres each;
    // JACKET-L (c) and SOCKS (d) likewise. 4 requests x 2 centres = 8.
    expect(tasks).toHaveLength(8);
  });

  it('excludes Proof Lab data entirely', async () => {
    const { tasks } = await board();
    expect(tasks.some((task: { requestId: string }) => task.requestId === 'req-lab-blanket')).toBe(
      false,
    );
    expect(tasks.some((task: { centreId: string }) => task.centreId === 'centre-lab')).toBe(false);
    expect(tasks.some((task: { shelterId: string }) => task.shelterId === 'shelter-lab')).toBe(
      false,
    );
  });

  it('sorts by score, highest first', async () => {
    const { tasks } = await board();
    const scores = tasks.map((task: { score: number }) => task.score);
    expect(scores).toEqual([...scores].sort((a: number, b: number) => b - a));
  });

  it('puts the CRITICAL request at the top', async () => {
    const { tasks } = await board();
    expect(tasks[0].requestId).toBe('req-a-blanket');
    expect(tasks[0].urgency).toBe('CRITICAL');
  });

  it('carries the fields the volunteer screen needs', async () => {
    const { tasks } = await board();
    expect(tasks[0]).toMatchObject({
      requestId: expect.any(String),
      centreId: expect.any(String),
      shelterName: expect.any(String),
      centreName: expect.any(String),
      itemNameEn: expect.any(String),
      itemNameHi: expect.any(String),
      urgency: expect.any(String),
      peopleCount: expect.any(Number),
      suggestedQty: expect.any(Number),
      availableAtCentre: expect.any(Number),
      score: expect.any(Number),
    });
    expect(tasks[0].itemNameHi).toBe('कंबल');
    expect(tasks[0].itemNames).toMatchObject({ ta: 'போர்வை', gu: 'ધાબળો' });
  });

  it('returns a four-factor breakdown that sums to the score', async () => {
    const { tasks } = await board();
    for (const task of tasks) {
      expect(task.breakdown).toHaveLength(4);
      const sum = task.breakdown.reduce(
        (total: number, f: { points: number }) => total + f.points,
        0,
      );
      expect(sum).toBe(task.score);
    }
  });

  it('suggests min(remaining, available) and never zero', async () => {
    const { tasks } = await board();
    for (const task of tasks) {
      expect(task.suggestedQty).toBe(Math.min(task.remaining, task.availableAtCentre));
      expect(task.suggestedQty).toBeGreaterThan(0);
    }
    // shelter-a needs 50 blankets; centre-north has 60 -> capped at 50.
    const north = tasks.find(
      (task: { requestId: string; centreId: string }) =>
        task.requestId === 'req-a-blanket' && task.centreId === 'centre-north',
    );
    expect(north.suggestedQty).toBe(50);
    // centre-south has 45 -> capped at 45.
    const south = tasks.find(
      (task: { requestId: string; centreId: string }) =>
        task.requestId === 'req-a-blanket' && task.centreId === 'centre-south',
    );
    expect(south.suggestedQty).toBe(45);
  });

  it('uses the volunteer profile location by default', async () => {
    const { tasks } = await board();
    expect(tasks[0].distanceKm).toBeGreaterThan(0);
  });

  it('lets lat/lng query params override the profile', async () => {
    const atPitampura = await board('?lat=28.6942&lng=77.1314');
    const north = atPitampura.tasks.find(
      (task: { centreId: string }) => task.centreId === 'centre-north',
    );
    // Standing on the centre itself: distance is ~0 and scores full marks.
    expect(north.distanceKm).toBeLessThan(0.1);
    expect(north.breakdown.find((f: { factor: string }) => f.factor === 'distance').points).toBe(
      25,
    );
  });

  it('rejects nonsense coordinates', async () => {
    const res = await t.app.inject({
      method: 'GET',
      url: '/tasks?lat=999&lng=0',
      headers: await t.authHeader('vol-demo', 'volunteer'),
    });
    expect(res.statusCode).toBe(400);
  });

  it('honours a limit', async () => {
    const { tasks } = await board('?limit=3');
    expect(tasks).toHaveLength(3);
  });

  it('drops a request once it is fully covered', async () => {
    await db.update({ PK: 'REQ#req-d-socks', SK: 'META' }, { set: { remaining: 0 } });
    const { tasks } = await board();
    expect(tasks.some((task: { requestId: string }) => task.requestId === 'req-d-socks')).toBe(
      false,
    );
    await db.update({ PK: 'REQ#req-d-socks', SK: 'META' }, { set: { remaining: 100 } });
  });

  it('drops a cancelled request', async () => {
    await db.update(
      { PK: 'REQ#req-c-jacket', SK: 'META' },
      { set: { cancelledAt: '2026-12-16T11:00:00.000Z' } },
    );
    const { tasks } = await board();
    expect(tasks.some((task: { requestId: string }) => task.requestId === 'req-c-jacket')).toBe(
      false,
    );
    await db.update({ PK: 'REQ#req-c-jacket', SK: 'META' }, { remove: ['cancelledAt'] });
  });

  it('drops a centre once its stock runs out', async () => {
    await db.update(
      { PK: 'ORG#centre-south', SK: 'STOCK#SOCKS' },
      { set: { available: 0, reserved: 80 } },
    );
    const { tasks } = await board();
    const socksTasks = tasks.filter((task: { itemId: string }) => task.itemId === 'SOCKS');
    expect(socksTasks.every((task: { centreId: string }) => task.centreId !== 'centre-south')).toBe(
      true,
    );
    await db.update(
      { PK: 'ORG#centre-south', SK: 'STOCK#SOCKS' },
      { set: { available: 80, reserved: 0 } },
    );
  });

  it('is volunteer-only', async () => {
    const res = await t.app.inject({
      method: 'GET',
      url: '/tasks',
      headers: await t.authHeader('shelter-demo', 'shelter', 'shelter-a'),
    });
    expect(res.statusCode).toBe(403);
  });
});
