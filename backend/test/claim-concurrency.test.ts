/**
 * The claim is the whole pitch: "no double-booking". These tests are the proof.
 *
 * Note on concurrency: Promise.all over app.inject() puts many claims genuinely
 * in flight at once — the DynamoDB calls are real network I/O, so the
 * transactions interleave at the database. It is not OS-level parallelism, but
 * item-level contention in DynamoDB is exactly what is being tested.
 *
 * The table is reused across iterations and reset between them: creating a table
 * per iteration is by far the slowest part on Windows.
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { DynamoDb } from '../src/adapters/local/db.js';
import { resetDemoData } from '../src/core/seed.js';
import { FakeClock } from '../src/adapters/local/fake-clock.js';
import * as k from '../src/core/keys.js';
import { rowToRequest, rowToStock } from '../src/core/rows.js';
import { conflictsPrevented, makeTestApp, makeTestDb, type TestApp } from './helpers.js';

const NOW = '2026-12-16T12:00:00.000Z';
const ITERATIONS = 5;

describe('claim concurrency', () => {
  let db: DynamoDb;
  let cleanup: () => Promise<void>;
  let t: TestApp;

  beforeAll(async () => {
    const h = await makeTestDb('concurrency');
    db = h.db;
    cleanup = h.cleanup;
    t = await makeTestApp({ db, clock: new FakeClock(NOW) });
  });

  afterAll(async () => {
    await t.close();
    await cleanup();
  });

  async function fire(payload: Record<string, unknown>, volunteerId: string) {
    return t.app.inject({
      method: 'POST',
      url: '/claims',
      headers: await t.authHeader(volunteerId, 'volunteer'),
      payload,
    });
  }

  const stock = async (centreId: string, itemId: string) =>
    rowToStock(await db.get(k.stockKey(centreId, itemId)));

  it(
    `4. 20 parallel claims for all 10 lab blankets: exactly 1 wins (x${ITERATIONS})`,
    async () => {
      for (let run = 1; run <= ITERATIONS; run++) {
        await resetDemoData(db, { now: NOW });

        const before = await stock('centre-lab', 'BLANKET');
        expect(before.available).toBe(10);
        expect(before.reserved).toBe(0);
        const conflictsBefore = await conflictsPrevented(db);

        const requests = Array.from({ length: 20 }, (_, i) =>
          fire(
            {
              claimId: `race-${run}-${i}`,
              requestId: 'req-lab-blanket',
              centreId: 'centre-lab',
              qty: 10,
            },
            `vol-race-${i}`,
          ),
        );
        const responses = await Promise.all(requests);

        const created = responses.filter((r) => r.statusCode === 201);
        const conflicts = responses.filter((r) => r.statusCode === 409);
        const other = responses.filter((r) => r.statusCode !== 201 && r.statusCode !== 409);

        const after = await stock('centre-lab', 'BLANKET');
        const request = rowToRequest(await db.get(k.requestKey('req-lab-blanket')));
        const conflictsAfter = await conflictsPrevented(db);

        console.log(
          `[run ${run}/${ITERATIONS}] 201=${created.length} 409=${conflicts.length} other=${other.length} ` +
            `| available=${after.available} reserved=${after.reserved} ` +
            `| remaining=${request.remaining}/${request.qtyNeeded} ` +
            `| conflictsPrevented +${conflictsAfter - conflictsBefore}`,
        );

        expect(other.map((r) => ({ status: r.statusCode, body: r.body }))).toEqual([]);
        expect(created).toHaveLength(1);
        expect(conflicts).toHaveLength(19);

        expect(after.available).toBe(0);
        expect(after.reserved).toBe(10);
        expect(request.remaining).toBe(request.qtyNeeded - 10);

        expect(conflictsAfter - conflictsBefore).toBe(19);

        // Exactly one claim row exists, and it is the one that answered 201.
        const claims = await db.queryAll({
          index: 'GSI2',
          pk: k.requestClaimsPartition('req-lab-blanket'),
        });
        expect(claims).toHaveLength(1);
        expect(claims[0]?.claimId).toBe(created[0]?.json().claim.claimId);

        // Every loser is told why, and offered somewhere else to go.
        for (const conflict of conflicts) {
          const body = conflict.json();
          expect([
            'INSUFFICIENT_STOCK',
            'REQUEST_FULL_OR_CANCELLED',
            'TRANSACTION_CONFLICT',
          ]).toContain(body.error);
          expect(body).toHaveProperty('nextBest');
        }
      }
    },
    { timeout: 300_000 },
  );

  it(
    '5. 30 parallel claims of 3 against stock of 10: exactly 3 succeed, never negative',
    async () => {
      await resetDemoData(db, { now: NOW });

      const responses = await Promise.all(
        Array.from({ length: 30 }, (_, i) =>
          fire(
            {
              claimId: `overbook-${i}`,
              requestId: 'req-lab-blanket',
              centreId: 'centre-lab',
              qty: 3,
            },
            `vol-over-${i}`,
          ),
        ),
      );

      const created = responses.filter((r) => r.statusCode === 201);
      const conflicts = responses.filter((r) => r.statusCode === 409);
      const after = await stock('centre-lab', 'BLANKET');
      const request = rowToRequest(await db.get(k.requestKey('req-lab-blanket')));

      console.log(
        `[overbooking] 201=${created.length} 409=${conflicts.length} ` +
          `| available=${after.available} reserved=${after.reserved} remaining=${request.remaining}`,
      );

      expect(created).toHaveLength(3);
      expect(conflicts).toHaveLength(27);

      // 3 x 3 = 9 of 10 taken; the last unit cannot satisfy a claim of 3.
      expect(after.available).toBe(1);
      expect(after.reserved).toBe(9);
      expect(after.available).toBeGreaterThanOrEqual(0);
      expect(request.remaining).toBe(request.qtyNeeded - 9);

      // Conservation: available + reserved is unchanged by claiming.
      expect(after.available + after.reserved).toBe(10);
    },
    { timeout: 300_000 },
  );

  it(
    'stock never goes negative under mixed quantities',
    async () => {
      await resetDemoData(db, { now: NOW });

      const quantities = [7, 5, 4, 3, 3, 2, 2, 1, 1, 1, 6, 8, 9, 10, 2];
      const responses = await Promise.all(
        quantities.map((qty, i) =>
          fire(
            { claimId: `mixed-${i}`, requestId: 'req-lab-blanket', centreId: 'centre-lab', qty },
            `vol-mixed-${i}`,
          ),
        ),
      );

      const after = await stock('centre-lab', 'BLANKET');
      const taken = responses
        .filter((r) => r.statusCode === 201)
        .reduce((sum, r) => sum + r.json().claim.qty, 0);

      console.log(
        `[mixed] granted=${taken} available=${after.available} reserved=${after.reserved}`,
      );

      expect(after.available).toBeGreaterThanOrEqual(0);
      expect(after.reserved).toBe(taken);
      expect(after.available + after.reserved).toBe(10);
      expect(taken).toBeLessThanOrEqual(10);
    },
    { timeout: 300_000 },
  );
});
