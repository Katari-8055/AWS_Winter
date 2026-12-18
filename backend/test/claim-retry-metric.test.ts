/**
 * Phase 8 (owner's decision 3): every TransactionConflict retry is counted as
 * ClaimRetries, so the CloudWatch dashboard shows contention on real DynamoDB.
 * Observability only: the retry logic itself is covered by claim-retry.test.ts.
 */

import { describe, expect, it } from 'vitest';
import { createClaim, MAX_TRANSACTION_RETRIES } from '../src/core/claim.js';
import { TransactionConflictError, type Db, type DbItem, type Key } from '../src/ports/db.js';
import { FakeClock } from '../src/adapters/local/fake-clock.js';
import { SequentialIdGen } from '../src/adapters/local/ulid-id-gen.js';
import { requestToRow } from '../src/core/rows.js';
import { RecordingMetrics } from './helpers.js';

function fakeDb(conflicts: number): Db {
  const items = new Map<string, DbItem>();
  items.set(
    'REQ#req-1|META',
    requestToRow({
      reqId: 'req-1',
      shelterId: 'shelter-a',
      itemId: 'BLANKET',
      qtyNeeded: 50,
      remaining: 50,
      confirmedQty: 0,
      urgency: 'CRITICAL',
      peopleCount: 40,
      createdAt: '2026-12-16T03:00:00.000Z',
    }) as DbItem,
  );
  const keyOf = (key: Key) => `${key.PK}|${key.SK}`;
  let left = conflicts;
  return {
    get: async (key: Key) => items.get(keyOf(key)) as never,
    put: async () => {},
    update: async () => {},
    delete: async () => {},
    query: async () => ({ items: [] }),
    queryAll: async () => [],
    batchGet: async () => [],
    batchWrite: async () => {},
    transactWrite: async () => {
      if (left-- > 0) throw new TransactionConflictError('busy', [null, null, null, null]);
    },
    deleteAll: async () => {},
  };
}

function deps(db: Db, metrics: RecordingMetrics) {
  return {
    db,
    clock: new FakeClock('2026-12-16T12:00:00.000Z'),
    idGen: new SequentialIdGen('ledger'),
    metrics,
    claimTtlSeconds: 900,
    sleep: async () => {},
    random: () => 0,
  };
}

const INPUT = {
  claimId: 'c-1',
  requestId: 'req-1',
  centreId: 'centre-north',
  qty: 5,
  volunteerId: 'vol-1',
};

describe('ClaimRetries metric', () => {
  it('counts each retry, and a success after it', async () => {
    const metrics = new RecordingMetrics();
    await createClaim(deps(fakeDb(2), metrics), INPUT);
    expect(metrics.total('ClaimRetries')).toBe(2);
    expect(metrics.total('ClaimSuccess')).toBe(1);
  });

  it('is zero when the first attempt lands', async () => {
    const metrics = new RecordingMetrics();
    await createClaim(deps(fakeDb(0), metrics), INPUT);
    expect(metrics.total('ClaimRetries')).toBe(0);
  });

  it('counts every retry when they run out', async () => {
    const metrics = new RecordingMetrics();
    await expect(
      createClaim(deps(fakeDb(MAX_TRANSACTION_RETRIES + 5), metrics), INPUT),
    ).rejects.toMatchObject({ code: 'TRANSACTION_CONFLICT' });
    expect(metrics.total('ClaimRetries')).toBe(MAX_TRANSACTION_RETRIES);
  });
});
