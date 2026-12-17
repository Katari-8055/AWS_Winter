import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { DynamoDb } from '../src/adapters/local/db.js';
import { buildSeedRows, resetDemoData, seedDemoData, SEED_TS } from '../src/core/seed.js';
import { stockKey } from '../src/core/keys.js';
import { rowToStock } from '../src/core/rows.js';
import { keyFingerprint, makeTestDb, scanAll } from './helpers.js';

const FIXED_NOW = '2026-12-16T12:00:00.000Z';

describe('seed and reset', () => {
  let db: DynamoDb;
  let cleanup: () => Promise<void>;

  beforeAll(async () => {
    const t = await makeTestDb('seed');
    db = t.db;
    cleanup = t.cleanup;
  });

  afterAll(async () => {
    await cleanup();
  });

  it('seeding twice produces identical counts and no duplicate rows', async () => {
    const first = await seedDemoData(db, { now: FIXED_NOW });
    const afterFirst = await scanAll(db);

    const second = await seedDemoData(db, { now: FIXED_NOW });
    const afterSecond = await scanAll(db);

    expect(second.rows).toBe(first.rows);
    expect(afterSecond).toHaveLength(afterFirst.length);
    expect(keyFingerprint(afterSecond)).toEqual(keyFingerprint(afterFirst));
  });

  it('writes exactly the rows the builder declares', async () => {
    const { rows, summary } = buildSeedRows({ now: FIXED_NOW });
    const stored = await scanAll(db);
    expect(stored).toHaveLength(rows.length);
    expect(stored).toHaveLength(summary.rows);
  });

  it('keeps ledger rows deterministic, so a reseed never appends a duplicate', async () => {
    await seedDemoData(db, { now: FIXED_NOW });
    const ledger = await db.queryAll({
      pk: 'ORG#centre-north',
      sk: { op: 'beginsWith', value: 'LEDGER#' },
    });
    expect(ledger).toHaveLength(4);
    expect(ledger.every((r) => String(r.SK).includes(SEED_TS))).toBe(true);
  });

  it('reset restores stock that a test has modified', async () => {
    const key = stockKey('centre-north', 'BLANKET');
    await db.update(key, { set: { available: 3, reserved: 57 } });

    const tampered = rowToStock(await db.get(key));
    expect(tampered.available).toBe(3);

    await resetDemoData(db, { now: FIXED_NOW });

    const restored = rowToStock(await db.get(key));
    expect(restored.available).toBe(60);
    expect(restored.reserved).toBe(0);
  });

  it('reset removes rows that are not part of the seed', async () => {
    await db.put({ PK: 'ORG#centre-north', SK: 'STOCK#GLOVES', available: 5, reserved: 0 });
    await resetDemoData(db, { now: FIXED_NOW });
    expect(await db.get({ PK: 'ORG#centre-north', SK: 'STOCK#GLOVES' })).toBeUndefined();
  });

  it('seeds the Proof Lab centre with exactly 10 blankets, flagged lab', async () => {
    await resetDemoData(db, { now: FIXED_NOW });
    const labStock = rowToStock(await db.get(stockKey('centre-lab', 'BLANKET')));
    expect(labStock.available).toBe(10);
    expect(labStock.lab).toBe(true);
  });

  it('labels every org, request and ledger row as sample data', async () => {
    const items = await scanAll(db);
    const labelled = items.filter((i) =>
      ['ORG', 'REQUEST', 'LEDGER', 'USER'].includes(String(i.entity)),
    );
    expect(labelled.length).toBeGreaterThan(0);
    expect(labelled.every((i) => i.sample === true)).toBe(true);
  });

  it('accepts overridden user ids, as Cognito subs will be', async () => {
    const sub = '7c9e6679-7425-40de-944b-e07fc1f90ae7';
    await resetDemoData(db, { now: FIXED_NOW, userIds: { volunteer: sub } });

    expect(await db.get({ PK: `USER#${sub}`, SK: 'PROFILE' })).toBeDefined();
    expect(await db.get({ PK: 'USER#vol-demo', SK: 'PROFILE' })).toBeUndefined();
    // Untouched roles keep their defaults.
    expect(await db.get({ PK: 'USER#admin-demo', SK: 'PROFILE' })).toBeDefined();
  });

  it('can omit the lab fixtures entirely', async () => {
    await resetDemoData(db, { now: FIXED_NOW, includeLab: false });
    expect(await db.get({ PK: 'ORG#centre-lab', SK: 'PROFILE' })).toBeUndefined();
    expect(await db.get({ PK: 'REQ#req-lab-blanket', SK: 'META' })).toBeUndefined();
    await resetDemoData(db, { now: FIXED_NOW });
  });

  it('ages requests relative to now so the waiting score is alive in a demo', () => {
    const { rows } = buildSeedRows({ now: FIXED_NOW });
    const critical = rows.find((r) => r.kind === 'put' && r.item.PK === 'REQ#req-a-blanket') as {
      kind: 'put';
      item: Record<string, unknown>;
    };
    expect(critical.item.createdAt).toBe('2026-12-16T03:00:00.000Z');
  });

  it('builds the same rows twice for the same inputs', () => {
    const a = buildSeedRows({ now: FIXED_NOW });
    const b = buildSeedRows({ now: FIXED_NOW });
    expect(JSON.stringify(b.rows)).toBe(JSON.stringify(a.rows));
  });
});
