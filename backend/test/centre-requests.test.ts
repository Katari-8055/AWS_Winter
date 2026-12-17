import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { DynamoDb } from '../src/adapters/local/db.js';
import { resetDemoData } from '../src/core/seed.js';
import { FakeClock } from '../src/adapters/local/fake-clock.js';
import * as k from '../src/core/keys.js';
import { rowToStock } from '../src/core/rows.js';
import { deriveRequestStatus } from '../src/core/request-status.js';
import { makeTestApp, makeTestDb, type TestApp } from './helpers.js';
import type { Request } from '../src/core/types.js';

const NOW = '2026-12-16T12:00:00.000Z';

describe('centre stock and ledger', () => {
  let db: DynamoDb;
  let cleanup: () => Promise<void>;
  let t: TestApp;

  beforeAll(async () => {
    const h = await makeTestDb('centre');
    db = h.db;
    cleanup = h.cleanup;
    t = await makeTestApp({ db, clock: new FakeClock(NOW) });
  });

  afterAll(async () => {
    await t.close();
    await cleanup();
  });

  beforeEach(async () => {
    await resetDemoData(db, { now: NOW });
  });

  const asCentre = () => t.authHeader('centre-demo', 'centre', 'centre-north');

  it('adds stock with a delta and writes a ledger row', async () => {
    const res = await t.app.inject({
      method: 'POST',
      url: '/centre/stock',
      headers: await asCentre(),
      payload: { itemId: 'BLANKET', delta: 15 },
    });

    expect(res.statusCode).toBe(200);
    expect(res.json().stock.available).toBe(75);

    const stock = rowToStock(await db.get(k.stockKey('centre-north', 'BLANKET')));
    expect(stock.available).toBe(75);

    const ledger = await db.queryAll({
      pk: k.orgKey('centre-north').PK,
      sk: { op: 'beginsWith', value: k.ledgerPrefix },
      ascending: false,
    });
    expect(ledger[0]).toMatchObject({ deltaAvailable: 15, reason: 'DONATION', itemId: 'BLANKET' });
  });

  it('sets stock to an absolute figure and records the difference', async () => {
    const res = await t.app.inject({
      method: 'POST',
      url: '/centre/stock',
      headers: await asCentre(),
      payload: { itemId: 'BLANKET', setTo: 42 },
    });

    expect(res.statusCode).toBe(200);
    expect(res.json().stock.available).toBe(42);
    expect(res.json().deltaAvailable).toBe(-18);

    const ledger = await db.queryAll({
      pk: k.orgKey('centre-north').PK,
      sk: { op: 'beginsWith', value: k.ledgerPrefix },
      ascending: false,
    });
    expect(ledger[0]).toMatchObject({ deltaAvailable: -18, reason: 'ADJUSTMENT' });
  });

  it('refuses both delta and setTo, and refuses neither', async () => {
    for (const payload of [{ itemId: 'BLANKET', delta: 1, setTo: 5 }, { itemId: 'BLANKET' }]) {
      const res = await t.app.inject({
        method: 'POST',
        url: '/centre/stock',
        headers: await asCentre(),
        payload,
      });
      expect(res.statusCode).toBe(400);
    }
  });

  it('refuses to drive available below zero', async () => {
    const res = await t.app.inject({
      method: 'POST',
      url: '/centre/stock',
      headers: await asCentre(),
      payload: { itemId: 'BLANKET', delta: -1000 },
    });
    expect(res.statusCode).toBe(400);
    const stock = rowToStock(await db.get(k.stockKey('centre-north', 'BLANKET')));
    expect(stock.available).toBe(60);
  });

  it('404s an item that is not in the catalog', async () => {
    const res = await t.app.inject({
      method: 'POST',
      url: '/centre/stock',
      headers: await asCentre(),
      payload: { itemId: 'SCARF', delta: 5 },
    });
    expect(res.statusCode).toBe(404);
    expect(res.json().error).toBe('ITEM_NOT_FOUND');
  });

  it('creates a stock row for an item the centre did not hold', async () => {
    const res = await t.app.inject({
      method: 'POST',
      url: '/centre/stock',
      headers: await t.authHeader('admin-demo', 'admin'),
      payload: { itemId: 'SWEATER-M', delta: 12, centreId: 'centre-lab' },
    });
    expect(res.statusCode).toBe(200);
    const stock = rowToStock(await db.get(k.stockKey('centre-lab', 'SWEATER-M')));
    expect(stock).toMatchObject({ available: 12, reserved: 0 });
  });

  it('lists the centre stock', async () => {
    const res = await t.app.inject({
      method: 'GET',
      url: '/centre/stock',
      headers: await asCentre(),
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().stock).toHaveLength(4);
  });

  it('computes a running balance on read rather than storing one', async () => {
    await t.app.inject({
      method: 'POST',
      url: '/centre/stock',
      headers: await asCentre(),
      payload: { itemId: 'BLANKET', delta: 10 },
    });

    const res = await t.app.inject({
      method: 'GET',
      url: '/centre/ledger',
      headers: await asCentre(),
    });
    expect(res.statusCode).toBe(200);

    const ledger = res.json().ledger;
    expect(ledger[0]).toHaveProperty('runningAvailable');
    // Newest first: the latest running total is the sum of every delta.
    const sum = ledger.reduce(
      (total: number, row: { deltaAvailable: number }) => total + row.deltaAvailable,
      0,
    );
    expect(ledger[0].runningAvailable).toBe(sum);
    // The stored rows themselves carry no balance.
    const stored = await db.queryAll({
      pk: k.orgKey('centre-north').PK,
      sk: { op: 'beginsWith', value: k.ledgerPrefix },
    });
    expect(stored.every((row) => !('runningAvailable' in row) && !('balance' in row))).toBe(true);
  });
});

describe('shelter requests', () => {
  let db: DynamoDb;
  let cleanup: () => Promise<void>;
  let t: TestApp;

  beforeAll(async () => {
    const h = await makeTestDb('requests');
    db = h.db;
    cleanup = h.cleanup;
    await resetDemoData(db, { now: NOW });
    t = await makeTestApp({ db, clock: new FakeClock(NOW) });
  });

  afterAll(async () => {
    await t.close();
    await cleanup();
  });

  it('creates a request with remaining equal to qtyNeeded', async () => {
    const res = await t.app.inject({
      method: 'POST',
      url: '/requests',
      headers: await t.authHeader('shelter-demo', 'shelter', 'shelter-a'),
      payload: {
        itemId: 'SWEATER-M',
        qtyNeeded: 25,
        urgency: 'HIGH',
        peopleCount: 20,
        note: 'Sample data. Night shift needs sweaters.',
      },
    });

    expect(res.statusCode).toBe(201);
    const created = res.json().request;
    expect(created).toMatchObject({
      shelterId: 'shelter-a',
      itemId: 'SWEATER-M',
      qtyNeeded: 25,
      remaining: 25,
      confirmedQty: 0,
      status: 'Open',
    });
  });

  it('rejects an invalid payload', async () => {
    for (const payload of [
      { itemId: 'BLANKET', qtyNeeded: 0, urgency: 'HIGH', peopleCount: 1 },
      { itemId: 'BLANKET', qtyNeeded: 5, urgency: 'URGENT', peopleCount: 1 },
      { itemId: 'BLANKET', qtyNeeded: 5.5, urgency: 'HIGH', peopleCount: 1 },
      { qtyNeeded: 5, urgency: 'HIGH', peopleCount: 1 },
    ]) {
      const res = await t.app.inject({
        method: 'POST',
        url: '/requests',
        headers: await t.authHeader('shelter-demo', 'shelter', 'shelter-a'),
        payload,
      });
      expect(res.statusCode).toBe(400);
    }
  });

  it('404s an unknown item', async () => {
    const res = await t.app.inject({
      method: 'POST',
      url: '/requests',
      headers: await t.authHeader('shelter-demo', 'shelter', 'shelter-a'),
      payload: { itemId: 'GLOVES', qtyNeeded: 5, urgency: 'HIGH', peopleCount: 1 },
    });
    expect(res.statusCode).toBe(404);
  });
});

describe('derived request status', () => {
  const base: Request = {
    reqId: 'r',
    shelterId: 's',
    itemId: 'BLANKET',
    qtyNeeded: 10,
    remaining: 10,
    confirmedQty: 0,
    urgency: 'NORMAL',
    peopleCount: 1,
    createdAt: NOW,
  };

  it('is Open when nothing has happened', () => {
    expect(deriveRequestStatus(base)).toBe('Open');
  });

  it('is Partially covered once some is claimed', () => {
    expect(deriveRequestStatus({ ...base, remaining: 4 })).toBe('Partially covered');
  });

  it('is Covered when nothing remains', () => {
    expect(deriveRequestStatus({ ...base, remaining: 0 })).toBe('Covered');
  });

  it('is Completed once the shelter has confirmed everything', () => {
    expect(deriveRequestStatus({ ...base, remaining: 0, confirmedQty: 10 })).toBe('Completed');
  });

  it('is Cancelled regardless of coverage', () => {
    expect(deriveRequestStatus({ ...base, remaining: 0, confirmedQty: 10, cancelledAt: NOW })).toBe(
      'Cancelled',
    );
  });
});
