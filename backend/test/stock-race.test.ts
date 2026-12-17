/**
 * POST /centre/stock under concurrency (AGENTS.md rule 2).
 *
 * These tests exist because the route used to read the stock row, add the delta
 * in JavaScript and PUT the whole row back. Two findings, both proved here:
 *
 *   HIGH  parallel donations lost updates - five +10s produced less than +50.
 *   HIGH  the PUT carried a STALE `reserved`, so a claim landing in the gap had
 *         its reservation erased and the units reappeared as available.
 *
 * Both are now a conditional ADD / pinned SET in core/stock.ts, and `reserved` is
 * never written by this path at all.
 */

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { DynamoDb } from '../src/adapters/local/db.js';
import { resetDemoData } from '../src/core/seed.js';
import { FakeClock } from '../src/adapters/local/fake-clock.js';
import * as k from '../src/core/keys.js';
import { rowToStock } from '../src/core/rows.js';
import { assertStockSane, makeTestApp, makeTestDb, type TestApp } from './helpers.js';

const NOW = '2026-12-16T12:00:00.000Z';
const CENTRE = 'centre-north';
const ITEM = 'BLANKET';
/** The seed gives centre-north 60 blankets. */
const START = 60;

describe('stock writes under concurrency', () => {
  let db: DynamoDb;
  let cleanup: () => Promise<void>;
  let t: TestApp;

  beforeAll(async () => {
    const h = await makeTestDb('stock-race');
    db = h.db;
    cleanup = h.cleanup;
    t = await makeTestApp({ db, clock: new FakeClock(NOW), tag: 'stock-race' });
  });

  afterAll(async () => {
    await t.close();
    await cleanup();
  });

  beforeEach(async () => {
    await resetDemoData(db, { now: NOW });
  });

  const asCentre = () => t.authHeader('centre-demo', 'centre', CENTRE);

  const donate = async (delta: number) =>
    t.app.inject({
      method: 'POST',
      url: '/centre/stock',
      headers: await asCentre(),
      payload: { itemId: ITEM, delta },
    });

  const readStock = async () => rowToStock(await db.get(k.stockKey(CENTRE, ITEM)));

  const ledgerRows = async () =>
    db.queryAll({
      pk: k.orgKey(CENTRE).PK,
      sk: { op: 'beginsWith', value: k.ledgerPrefix },
      ascending: false,
    });

  it('applies every one of five parallel donations', async () => {
    const header = await asCentre();
    // The seed writes its own DONATION row for the starting stock, so count the
    // difference rather than the total.
    const before = (await ledgerRows()).length;
    const results = await Promise.all(
      Array.from({ length: 5 }, () =>
        t.app.inject({
          method: 'POST',
          url: '/centre/stock',
          headers: header,
          payload: { itemId: ITEM, delta: 10 },
        }),
      ),
    );

    expect(results.map((r) => r.statusCode)).toEqual([200, 200, 200, 200, 200]);

    // The read-then-write version landed somewhere between +10 and +50 here.
    const stock = await readStock();
    expect(stock.available).toBe(START + 50);
    expect(stock.reserved).toBe(0);

    // Rule 10: one immutable row per movement, and the ledger explains the row.
    const ledger = await ledgerRows();
    expect(ledger.length - before).toBe(5);
    const added = ledger.slice(0, 5);
    expect(added.every((r) => r.itemId === ITEM && r.reason === 'DONATION')).toBe(true);
    expect(added.reduce((sum, r) => sum + Number(r.deltaAvailable), 0)).toBe(50);
  });

  it('leaves a reservation alone when a donation lands beside a claim', async () => {
    // One real claim first, so there is a reservation to protect.
    const claim = await t.app.inject({
      method: 'POST',
      url: '/claims',
      headers: await t.authHeader('vol-demo', 'volunteer'),
      payload: {
        claimId: 'claim-stock-race-1',
        requestId: 'req-a-blanket',
        centreId: CENTRE,
        qty: 7,
      },
    });
    expect(claim.statusCode).toBe(201);

    const held = await readStock();
    expect(held).toMatchObject({ available: START - 7, reserved: 7 });

    const res = await donate(10);
    expect(res.statusCode).toBe(200);

    const after = await readStock();
    // available moves, reserved does NOT: this path must never write it.
    expect(after).toMatchObject({ available: START - 7 + 10, reserved: 7 });
    expect(res.json().stock).toMatchObject({ available: START - 7 + 10, reserved: 7 });
  });

  it('keeps available + reserved whole when a claim and a donation race', async () => {
    const [claim, donation] = await Promise.all([
      t.app.inject({
        method: 'POST',
        url: '/claims',
        headers: await t.authHeader('vol-demo', 'volunteer'),
        payload: {
          claimId: 'claim-stock-race-2',
          requestId: 'req-a-blanket',
          centreId: CENTRE,
          qty: 5,
        },
      }),
      donate(10),
    ]);

    expect(claim.statusCode).toBe(201);
    expect(donation.statusCode).toBe(200);

    const stock = await assertStockSane(db, CENTRE, ITEM);
    // A claim only MOVES units; a donation adds them. Whatever the order, the
    // total is the seed plus the donation, and 5 of it is reserved.
    expect(stock.available + stock.reserved).toBe(START + 10);
    expect(stock.reserved).toBe(5);
  });

  it('never resets reserved when an absolute setTo corrects a count', async () => {
    const claim = await t.app.inject({
      method: 'POST',
      url: '/claims',
      headers: await t.authHeader('vol-demo', 'volunteer'),
      payload: {
        claimId: 'claim-stock-race-3',
        requestId: 'req-a-blanket',
        centreId: CENTRE,
        qty: 4,
      },
    });
    expect(claim.statusCode).toBe(201);

    const res = await t.app.inject({
      method: 'POST',
      url: '/centre/stock',
      headers: await asCentre(),
      payload: { itemId: ITEM, setTo: 20 },
    });

    expect(res.statusCode).toBe(200);
    expect(res.json().deltaAvailable).toBe(20 - (START - 4));

    const stock = await readStock();
    expect(stock).toMatchObject({ available: 20, reserved: 4 });
  });

  it('still refuses a withdrawal that would go below zero, and writes nothing', async () => {
    const before = await readStock();
    const res = await donate(-(START + 1));

    expect(res.statusCode).toBe(400);
    expect(res.json().error).toBe('INVALID_INPUT');
    expect(await readStock()).toMatchObject({ available: before.available });
  });
});
