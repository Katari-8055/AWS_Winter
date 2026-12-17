/**
 * Retry on TransactionConflict.
 *
 * This path CANNOT be exercised against DynamoDB Local: it serialises writes and
 * answers ConditionalCheckFailed rather than TransactionConflict, which real
 * DynamoDB returns under contention. So the Db port is faked here to produce the
 * error deliberately. The concurrency suite proves the conflict path against a
 * real database; this file proves the retry path.
 */

import { describe, expect, it, vi } from 'vitest';
import { createClaim, MAX_TRANSACTION_RETRIES } from '../src/core/claim.js';
import { DomainError } from '../src/core/errors.js';
import {
  ConditionFailedError,
  TransactionConflictError,
  type Db,
  type DbItem,
  type Key,
} from '../src/ports/db.js';
import { FakeClock } from '../src/adapters/local/fake-clock.js';
import { SequentialIdGen } from '../src/adapters/local/ulid-id-gen.js';
import { noopMetrics } from '../src/adapters/local/noop-metrics.js';
import { requestToRow } from '../src/core/rows.js';
import * as k from '../src/core/keys.js';
import type { Request } from '../src/core/types.js';

const REQUEST: Request = {
  reqId: 'req-1',
  shelterId: 'shelter-a',
  itemId: 'BLANKET',
  qtyNeeded: 50,
  remaining: 50,
  confirmedQty: 0,
  urgency: 'CRITICAL',
  peopleCount: 40,
  createdAt: '2026-12-16T03:00:00.000Z',
};

/** Minimal in-memory Db: enough for the claim path, nothing more. */
function fakeDb(overrides: Partial<Db> = {}): Db & { items: Map<string, DbItem> } {
  const items = new Map<string, DbItem>();
  items.set('REQ#req-1|META', requestToRow(REQUEST) as DbItem);

  const keyOf = (key: Key) => `${key.PK}|${key.SK}`;

  const db: Db & { items: Map<string, DbItem> } = {
    items,
    async get(key) {
      return items.get(keyOf(key)) as never;
    },
    async put(item) {
      items.set(keyOf(item), item);
    },
    async update() {},
    async delete() {},
    async query() {
      return { items: [] };
    },
    async queryAll() {
      return [];
    },
    async batchGet() {
      return [];
    },
    async batchWrite() {},
    async transactWrite() {},
    async deleteAll() {
      items.clear();
    },
    ...overrides,
  };
  return db;
}

function deps(db: Db, sleep = vi.fn(async () => {})) {
  return {
    db,
    clock: new FakeClock('2026-12-16T12:00:00.000Z'),
    idGen: new SequentialIdGen('ledger'),
    metrics: noopMetrics,
    claimTtlSeconds: 900,
    sleep,
    random: () => 0.5,
  };
}

const INPUT = {
  claimId: 'c-1',
  requestId: 'req-1',
  centreId: 'centre-north',
  qty: 10,
  volunteerId: 'vol-1',
};

describe('transaction conflict retry', () => {
  it('retries and succeeds when the conflict clears', async () => {
    let attempts = 0;
    const db = fakeDb({
      async transactWrite() {
        attempts += 1;
        if (attempts < 3) throw new TransactionConflictError('busy', ['TransactionConflict']);
      },
    });
    const sleep = vi.fn(async () => {});

    const outcome = await createClaim(deps(db, sleep), INPUT);

    expect(attempts).toBe(3);
    expect(outcome.replay).toBe(false);
    expect(outcome.claim.claimId).toBe('c-1');
    expect(sleep).toHaveBeenCalledTimes(2);
  });

  it('backs off with growing delays', async () => {
    let attempts = 0;
    const db = fakeDb({
      async transactWrite() {
        attempts += 1;
        if (attempts < 4) throw new TransactionConflictError('busy', ['TransactionConflict']);
      },
    });
    const delays: number[] = [];
    const sleep = vi.fn(async (ms: number) => {
      delays.push(ms);
    });

    await createClaim(deps(db, sleep), INPUT);

    expect(delays).toHaveLength(3);
    // base 20ms, doubling, with jitter fixed at the midpoint by random() = 0.5
    expect(delays[0]).toBeLessThan(delays[1] as number);
    expect(delays[1]).toBeLessThan(delays[2] as number);
  });

  it(`gives up after ${MAX_TRANSACTION_RETRIES} retries and reports a conflict`, async () => {
    let attempts = 0;
    const db = fakeDb({
      async transactWrite() {
        attempts += 1;
        throw new TransactionConflictError('always busy', ['TransactionConflict']);
      },
    });

    await expect(createClaim(deps(db), INPUT)).rejects.toMatchObject({
      name: 'DomainError',
      code: 'TRANSACTION_CONFLICT',
    });
    expect(attempts).toBe(MAX_TRANSACTION_RETRIES + 1);
  });

  it('re-runs the idempotency check before each retry, returning a replay if our claim landed', async () => {
    let attempts = 0;
    const db = fakeDb({
      async transactWrite() {
        attempts += 1;
        throw new TransactionConflictError('busy', ['TransactionConflict']);
      },
    });

    // After the first failure, a parallel attempt of OUR claim lands.
    const originalGet = db.get.bind(db);
    db.get = (async (key: Key) => {
      if (key.PK === k.claimKey('c-1').PK && attempts >= 1) {
        return {
          PK: key.PK,
          SK: 'META',
          entity: 'CLAIM',
          claimId: 'c-1',
          requestId: 'req-1',
          centreId: 'centre-north',
          itemId: 'BLANKET',
          qty: 10,
          trimmedQty: 0,
          volunteerId: 'vol-1',
          status: 'CLAIMED',
          createdAt: '2026-12-16T12:00:00.000Z',
          expiresAt: '2026-12-16T12:15:00.000Z',
        };
      }
      return originalGet(key);
    }) as Db['get'];

    const outcome = await createClaim(deps(db), INPUT);

    expect(outcome.replay).toBe(true);
    expect(attempts).toBe(1);
  });

  it('never retries a condition failure: it is a definitive answer', async () => {
    let attempts = 0;
    const db = fakeDb({
      async transactWrite() {
        attempts += 1;
        throw new ConditionFailedError('no stock', ['ConditionalCheckFailed', null, null, null]);
      },
    });

    await expect(createClaim(deps(db), INPUT)).rejects.toMatchObject({
      code: 'INSUFFICIENT_STOCK',
    });
    expect(attempts).toBe(1);
  });

  it('maps a request-condition failure to REQUEST_FULL_OR_CANCELLED', async () => {
    const db = fakeDb({
      async transactWrite() {
        throw new ConditionFailedError('full', [null, 'ConditionalCheckFailed', null, null]);
      },
    });
    await expect(createClaim(deps(db), INPUT)).rejects.toMatchObject({
      code: 'REQUEST_FULL_OR_CANCELLED',
    });
  });

  it('treats a claim-condition failure as a replay when the claim is ours', async () => {
    const db = fakeDb({
      async transactWrite() {
        throw new ConditionFailedError('exists', [null, null, 'ConditionalCheckFailed', null]);
      },
    });
    db.items.set('CLAIM#c-1|META', {
      PK: 'CLAIM#c-1',
      SK: 'META',
      entity: 'CLAIM',
      claimId: 'c-1',
      requestId: 'req-1',
      centreId: 'centre-north',
      itemId: 'BLANKET',
      qty: 10,
      trimmedQty: 0,
      volunteerId: 'vol-1',
      status: 'CLAIMED',
      createdAt: '2026-12-16T12:00:00.000Z',
      expiresAt: '2026-12-16T12:15:00.000Z',
    });

    const outcome = await createClaim(deps(db), INPUT);
    expect(outcome.replay).toBe(true);
  });

  it('propagates an unexpected error rather than dressing it up as a conflict', async () => {
    const db = fakeDb({
      async transactWrite() {
        throw new Error('network exploded');
      },
    });
    await expect(createClaim(deps(db), INPUT)).rejects.toThrow('network exploded');
    await expect(createClaim(deps(db), INPUT)).rejects.not.toBeInstanceOf(DomainError);
  });
});
