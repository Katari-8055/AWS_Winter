/**
 * The Db port contract (AGENTS.md rule 7).
 *
 * ONE suite, run against the local adapter today and the AWS adapter in Phase 6.
 * It is a function, not a test file, so both phases import it and pass a factory.
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ConditionFailedError, type Db, type DbItem } from '../src/ports/db.js';

export interface ContractHarness {
  db: Db;
  cleanup: () => Promise<void>;
}

function row(pk: string, sk: string, extra: Record<string, unknown> = {}): DbItem {
  return { PK: pk, SK: sk, ...extra };
}

export function describeDbContract(
  name: string,
  makeHarness: () => Promise<ContractHarness>,
): void {
  describe(`Db port contract: ${name}`, () => {
    let harness: ContractHarness;
    let db: Db;

    beforeAll(async () => {
      harness = await makeHarness();
      db = harness.db;
    });

    afterAll(async () => {
      await harness.cleanup();
    });

    it('put then get returns the item', async () => {
      await db.put(row('C#put', 'META', { value: 42, name: 'reserved-word-attr' }));
      const got = await db.get<DbItem & { value: number }>({ PK: 'C#put', SK: 'META' });
      expect(got?.value).toBe(42);
      expect(got?.name).toBe('reserved-word-attr');
    });

    it('get returns undefined for a missing key', async () => {
      expect(await db.get({ PK: 'C#missing', SK: 'META' })).toBeUndefined();
    });

    it('put with attribute_not_exists rejects a duplicate', async () => {
      await db.put(row('C#once', 'META'), { op: 'attributeNotExists', path: 'PK' });
      await expect(
        db.put(row('C#once', 'META'), { op: 'attributeNotExists', path: 'PK' }),
      ).rejects.toBeInstanceOf(ConditionFailedError);
    });

    it('update applies set, add and remove', async () => {
      await db.put(row('C#upd', 'META', { available: 10, temp: 'drop-me', status: 'CLAIMED' }));
      await db.update(
        { PK: 'C#upd', SK: 'META' },
        { set: { status: 'PICKED_UP' }, add: { available: -3 }, remove: ['temp'] },
      );
      const got = await db.get<DbItem & { available: number; status: string; temp?: string }>({
        PK: 'C#upd',
        SK: 'META',
      });
      expect(got?.available).toBe(7);
      expect(got?.status).toBe('PICKED_UP');
      expect(got?.temp).toBeUndefined();
    });

    it('update honours a numeric guard condition', async () => {
      await db.put(row('C#guard', 'META', { available: 2 }));
      await expect(
        db.update(
          { PK: 'C#guard', SK: 'META' },
          { add: { available: -5 } },
          {
            op: 'gte',
            path: 'available',
            value: 5,
          },
        ),
      ).rejects.toBeInstanceOf(ConditionFailedError);
      const got = await db.get<DbItem & { available: number }>({ PK: 'C#guard', SK: 'META' });
      expect(got?.available).toBe(2);
    });

    it('query reads one partition with a begins_with sort key', async () => {
      await db.batchWrite([
        { kind: 'put', item: row('C#part', 'A#1') },
        { kind: 'put', item: row('C#part', 'A#2') },
        { kind: 'put', item: row('C#part', 'B#1') },
      ]);
      const res = await db.query({ pk: 'C#part', sk: { op: 'beginsWith', value: 'A#' } });
      expect(res.items.map((i) => i.SK).sort()).toEqual(['A#1', 'A#2']);
    });

    it('query reads descending when ascending is false', async () => {
      await db.batchWrite([
        { kind: 'put', item: row('C#desc', 'T#1') },
        { kind: 'put', item: row('C#desc', 'T#2') },
        { kind: 'put', item: row('C#desc', 'T#3') },
      ]);
      const res = await db.query({ pk: 'C#desc', ascending: false });
      expect(res.items.map((i) => i.SK)).toEqual(['T#3', 'T#2', 'T#1']);
    });

    it('query supports a less-than sort key, as the expiry sweep needs', async () => {
      await db.batchWrite([
        { kind: 'put', item: row('C#exp', '2026-01-01#a') },
        { kind: 'put', item: row('C#exp', '2026-06-01#b') },
        { kind: 'put', item: row('C#exp', '2027-01-01#c') },
      ]);
      const res = await db.query({ pk: 'C#exp', sk: { op: 'lt', value: '2026-12-01' } });
      expect(res.items.map((i) => i.SK)).toEqual(['2026-01-01#a', '2026-06-01#b']);
    });

    it('queryAll follows pagination past the page limit', async () => {
      const many = Array.from({ length: 60 }, (_, i) => ({
        kind: 'put' as const,
        item: row('C#page', `I#${String(i).padStart(3, '0')}`),
      }));
      await db.batchWrite(many);
      const all = await db.queryAll({ pk: 'C#page' });
      expect(all).toHaveLength(60);
    });

    it('queries a global secondary index', async () => {
      await db.batchWrite([
        { kind: 'put', item: row('C#g1', 'META', { GSI1PK: 'IDX#x', GSI1SK: 'a' }) },
        { kind: 'put', item: row('C#g2', 'META', { GSI1PK: 'IDX#x', GSI1SK: 'b' }) },
        { kind: 'put', item: row('C#g3', 'META', { GSI1PK: 'IDX#y', GSI1SK: 'c' }) },
      ]);
      const res = await db.queryAll({ index: 'GSI1', pk: 'IDX#x' });
      expect(res.map((i) => i.PK).sort()).toEqual(['C#g1', 'C#g2']);
    });

    it('a sparse index only returns rows carrying its key', async () => {
      await db.batchWrite([
        { kind: 'put', item: row('C#s1', 'META', { GSI3PK: 'OPEN', GSI3SK: '1' }) },
        { kind: 'put', item: row('C#s2', 'META') },
      ]);
      const res = await db.queryAll({ index: 'GSI3', pk: 'OPEN' });
      expect(res.map((i) => i.PK)).toEqual(['C#s1']);
    });

    it('removing the sparse key drops the row out of the index', async () => {
      await db.put(row('C#s3', 'META', { GSI3PK: 'OPEN2', GSI3SK: '1', status: 'CLAIMED' }));
      expect(await db.queryAll({ index: 'GSI3', pk: 'OPEN2' })).toHaveLength(1);
      await db.update(
        { PK: 'C#s3', SK: 'META' },
        { set: { status: 'PICKED_UP' }, remove: ['GSI3PK', 'GSI3SK'] },
      );
      expect(await db.queryAll({ index: 'GSI3', pk: 'OPEN2' })).toHaveLength(0);
    });

    it('batchGet returns every requested item across chunk boundaries', async () => {
      const keys = Array.from({ length: 120 }, (_, i) => ({ PK: `C#bg${i}`, SK: 'META' }));
      await db.batchWrite(keys.map((k) => ({ kind: 'put' as const, item: { ...k } })));
      const got = await db.batchGet(keys);
      expect(got).toHaveLength(120);
    });

    it('transactWrite applies every operation atomically', async () => {
      await db.put(row('C#tx-stock', 'META', { available: 10, reserved: 0 }));
      await db.transactWrite([
        {
          kind: 'update',
          key: { PK: 'C#tx-stock', SK: 'META' },
          mutation: { add: { available: -4, reserved: 4 } },
          condition: { op: 'gte', path: 'available', value: 4 },
        },
        {
          kind: 'put',
          item: row('C#tx-claim', 'META', { qty: 4 }),
          condition: { op: 'attributeNotExists', path: 'PK' },
        },
      ]);
      const stock = await db.get<DbItem & { available: number; reserved: number }>({
        PK: 'C#tx-stock',
        SK: 'META',
      });
      expect(stock?.available).toBe(6);
      expect(stock?.reserved).toBe(4);
      expect(await db.get({ PK: 'C#tx-claim', SK: 'META' })).toBeDefined();
    });

    it('a failed condition rolls the whole transaction back', async () => {
      await db.put(row('C#tx2-stock', 'META', { available: 1 }));
      await expect(
        db.transactWrite([
          {
            kind: 'update',
            key: { PK: 'C#tx2-stock', SK: 'META' },
            mutation: { add: { available: -5 } },
            condition: { op: 'gte', path: 'available', value: 5 },
          },
          { kind: 'put', item: row('C#tx2-claim', 'META') },
        ]),
      ).rejects.toBeInstanceOf(ConditionFailedError);

      const stock = await db.get<DbItem & { available: number }>({ PK: 'C#tx2-stock', SK: 'META' });
      expect(stock?.available).toBe(1);
      expect(await db.get({ PK: 'C#tx2-claim', SK: 'META' })).toBeUndefined();
    });

    it('reports which operation failed, positionally', async () => {
      await db.put(row('C#tx3', 'META', { available: 0 }));
      try {
        await db.transactWrite([
          { kind: 'put', item: row('C#tx3-ok', 'META') },
          {
            kind: 'update',
            key: { PK: 'C#tx3', SK: 'META' },
            mutation: { add: { available: -1 } },
            condition: { op: 'gte', path: 'available', value: 1 },
          },
        ]);
        throw new Error('expected the transaction to be rejected');
      } catch (err) {
        expect(err).toBeInstanceOf(ConditionFailedError);
        const reasons = (err as ConditionFailedError).reasons;
        expect(reasons[1]).toBe('ConditionalCheckFailed');
      }
    });

    it('a condition check guards a row it does not modify', async () => {
      await db.put(row('C#tx4-req', 'META', { cancelled: true }));
      await expect(
        db.transactWrite([
          {
            kind: 'check',
            key: { PK: 'C#tx4-req', SK: 'META' },
            condition: { op: 'attributeNotExists', path: 'cancelled' },
          },
          { kind: 'put', item: row('C#tx4-claim', 'META') },
        ]),
      ).rejects.toBeInstanceOf(ConditionFailedError);
      expect(await db.get({ PK: 'C#tx4-claim', SK: 'META' })).toBeUndefined();
    });

    it('delete removes an item', async () => {
      await db.put(row('C#del', 'META'));
      await db.delete({ PK: 'C#del', SK: 'META' });
      expect(await db.get({ PK: 'C#del', SK: 'META' })).toBeUndefined();
    });

    it('batchWrite handles more than one chunk of 25', async () => {
      const items = Array.from({ length: 55 }, (_, i) => ({
        kind: 'put' as const,
        item: row('C#chunk', `I#${String(i).padStart(3, '0')}`),
      }));
      await db.batchWrite(items);
      expect(await db.queryAll({ pk: 'C#chunk' })).toHaveLength(55);
    });

    it('deleteAll empties the table', async () => {
      await db.put(row('C#wipe', 'META'));
      await db.deleteAll();
      expect(await db.get({ PK: 'C#wipe', SK: 'META' })).toBeUndefined();
      expect(await db.queryAll({ pk: 'C#chunk' })).toHaveLength(0);
    });
  });
}
