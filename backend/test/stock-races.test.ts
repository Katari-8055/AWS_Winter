/**
 * Phase 7.6 BLOCKER 2: stock must never move by a quantity it did not pin.
 *
 * Four races, each run 20 times, each in two forms:
 *
 *   interleaved  The competing write is made to land in the exact gap between
 *                the victim's read and its transaction. DynamoDB Local serialises
 *                and is always consistent, so a plain Promise.all almost never
 *                opens that gap; this form forces it, deterministically. The
 *                interference is a REAL write to DynamoDB Local through the core
 *                function, and the victim's transaction is sent unmodified.
 *   concurrent   Promise.allSettled, no interference: whatever DynamoDB Local
 *                does with two writers at once.
 *
 * After every round, the books must balance:
 *   - rule 8: remaining = qtyNeeded - Σ active claim qty, for every request;
 *   - no stock column is negative;
 *   - conservation: available + reserved + Σ qty of claims that have left the
 *     shelf (PICKED_UP, IN_TRANSIT, DELIVERED, CONFIRMED) = the starting 60.
 *     A unit trimmed after pickup goes back to `available`, so it is counted
 *     once, on the shelf.
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { DynamoDb } from '../src/adapters/local/db.js';
import { FakeClock } from '../src/adapters/local/fake-clock.js';
import { noopMetrics } from '../src/adapters/local/noop-metrics.js';
import { LocalNotifier } from '../src/adapters/local/notifier.js';
import { MockWeather } from '../src/adapters/local/mock-weather.js';
import { ulidIdGen } from '../src/adapters/local/ulid-id-gen.js';
import { createClaim } from '../src/core/claim.js';
import { advanceClaim } from '../src/core/lifecycle.js';
import { reconcileRequest } from '../src/core/reconcile.js';
import { expireClaims } from '../src/core/jobs/expire-claims.js';
import { resetDemoData } from '../src/core/seed.js';
import { DomainError } from '../src/core/errors.js';
import * as k from '../src/core/keys.js';
import { rowToClaim } from '../src/core/rows.js';
import type { Claim, ClaimStatus } from '../src/core/types.js';
import type { Db, TransactOp } from '../src/ports/db.js';
import type { Storage } from '../src/ports/storage.js';
import { assertRequestInvariant, assertStockSane, makeTestDb } from './helpers.js';

const ROUNDS = 20;
const NOW = '2026-12-16T12:00:00.000Z';
const CENTRE = 'centre-north';
const ITEM = 'BLANKET';
const START_TOTAL = 60; // seeded centre-north BLANKET
const REQ_A = 'req-a-blanket'; // shelter-a, qtyNeeded 50
const REQ_B = 'req-b-blanket'; // shelter-b, qtyNeeded 40
const TTL = 900;
const LEFT_SHELF: ClaimStatus[] = ['PICKED_UP', 'IN_TRANSIT', 'DELIVERED', 'CONFIRMED'];

const CENTRE_ACTOR = { userId: 'centre-demo', role: 'centre' as const, orgId: CENTRE };

/**
 * A pass-through Db that, the first time `trigger` matches a transaction, runs
 * `interfere` against the REAL db and only then sends the original transaction.
 */
function interleave(
  inner: Db,
  trigger: (ops: TransactOp[]) => boolean,
  interfere: () => Promise<unknown>,
): { db: Db; fired: () => boolean } {
  let fired = false;
  const db = new Proxy(inner, {
    get(target, prop, receiver) {
      if (prop === 'transactWrite') {
        return async (ops: TransactOp[]) => {
          if (!fired && trigger(ops)) {
            fired = true;
            await interfere();
          }
          return target.transactWrite(ops);
        };
      }
      const value = Reflect.get(target, prop, receiver);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
  return { db, fired: () => fired };
}

const sameKey = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** A transaction that moves `claimId` to `status`. */
const movesClaimTo = (claimId: string, status: ClaimStatus) => (ops: TransactOp[]) =>
  ops.some(
    (op) =>
      op.kind === 'update' &&
      sameKey(op.key, k.claimKey(claimId)) &&
      (op.mutation.set as Record<string, unknown> | undefined)?.status === status,
  );

/** reconcile's step-1 write on a request. */
const reconcileWriteOn = (reqId: string) => (ops: TransactOp[]) =>
  ops.length === 1 &&
  ops[0]!.kind === 'update' &&
  sameKey(ops[0]!.key, k.requestKey(reqId)) &&
  (ops[0]!.mutation.set as Record<string, unknown> | undefined)?.qtyNeeded !== undefined;

describe('stock races (BLOCKER 2)', () => {
  let real: DynamoDb;
  let cleanup: () => Promise<void>;
  let clock: FakeClock;
  let round = 0;

  beforeAll(async () => {
    ({ db: real, cleanup } = await makeTestDb('stock-races'));
  });
  afterAll(async () => {
    await cleanup();
  });

  /* ------------------------------------------------------------ fixtures */

  const deps = (db: Db) => ({
    db,
    clock,
    idGen: ulidIdGen,
    metrics: noopMetrics,
    notifier: new LocalNotifier({ db, clock, idGen: ulidIdGen, log: false }),
    weather: new MockWeather(),
    shortageWaitMinutes: 2,
    claimTtlSeconds: TTL,
    storage: {} as Storage,
    sleep: async () => {},
  });

  async function fresh(): Promise<void> {
    round += 1;
    clock = new FakeClock(NOW);
    await resetDemoData(real, { now: NOW });
  }

  async function claim(reqId: string, volunteerId: string, qty: number): Promise<string> {
    const claimId = `race-${round}-${reqId}-${volunteerId}`;
    await createClaim(deps(real), {
      claimId,
      requestId: reqId,
      centreId: CENTRE,
      qty,
      volunteerId,
    });
    return claimId;
  }

  /** Lower req-a's need so that exactly `cut` units must come off its claims. */
  async function trimReqA(db: Db, cut: number) {
    const req = (await db.get(k.requestKey(REQ_A))) as { qtyNeeded: number; remaining: number };
    return reconcileRequest(deps(db), {
      reqId: REQ_A,
      newNeed: req.qtyNeeded - req.remaining - cut,
    });
  }

  const pickup = (db: Db, claimId: string) =>
    advanceClaim(deps(db), { claimId, to: 'PICKED_UP', actor: CENTRE_ACTOR });

  async function claimsOf(reqId: string): Promise<Claim[]> {
    const rows = await real.queryAll({ index: 'GSI2', pk: k.requestClaimsPartition(reqId) });
    return rows.map(rowToClaim);
  }

  /** Every check from the header comment. Returns the figures for the message. */
  async function assertBooksBalance(label: string) {
    const stock = await assertStockSane(real, CENTRE, ITEM);
    await assertRequestInvariant(real, REQ_A);
    await assertRequestInvariant(real, REQ_B);
    const claims = [...(await claimsOf(REQ_A)), ...(await claimsOf(REQ_B))].filter(
      (c) => c.centreId === CENTRE && c.itemId === ITEM,
    );
    const outOfShelf = claims
      .filter((c) => LEFT_SHELF.includes(c.status))
      .reduce((t, c) => t + c.qty, 0);
    const reservedByClaims = claims
      .filter((c) => c.status === 'CLAIMED')
      .reduce((t, c) => t + c.qty, 0);
    const detail = `${label}: available ${stock.available} + reserved ${stock.reserved} + out ${outOfShelf}; claims ${claims
      .map((c) => `${c.status}/${c.qty}`)
      .join(' ')}`;
    expect(stock.available + stock.reserved + outOfShelf, `conservation, ${detail}`).toBe(
      START_TOTAL,
    );
    expect(stock.reserved, `reserved matches CLAIMED claims, ${detail}`).toBe(reservedByClaims);
  }

  /** A DomainError is a legitimate loser's answer; anything else is a bug. */
  function onlyDomainFailures(results: PromiseSettledResult<unknown>[]) {
    for (const r of results) {
      if (r.status === 'rejected' && !(r.reason instanceof DomainError)) throw r.reason;
    }
  }

  /* ------------------------------------- (a) expiry racing a trim, same claim */

  /**
   * X (req-a, 10) is due to expire; Y (req-b, 10) holds reserved too, so a stale
   * expiry of 10 would still pass `reserved >= 10` and return 4 units that the
   * trim already returned.
   */
  async function setupExpiryVsTrim() {
    await fresh();
    const x = await claim(REQ_A, 'vol-demo', 10);
    clock.advanceMs(600_000);
    await claim(REQ_B, 'vol-demo-2', 10); // due 10 minutes after X
    clock.advanceMs(400_000); // X is due, Y is not
    return x;
  }

  it(`(a) expiry vs need-reduction trim on the same claim, interleaved x${ROUNDS}`, async () => {
    for (let i = 0; i < ROUNDS; i++) {
      const x = await setupExpiryVsTrim();
      const w = interleave(real, movesClaimTo(x, 'EXPIRED'), () => trimReqA(real, 4));
      await expireClaims(deps(w.db));
      expect(w.fired(), 'the trim must have landed inside the expiry window').toBe(true);
      const after = rowToClaim(await real.get(k.claimKey(x)));
      expect(after.status).toBe('EXPIRED');
      await assertBooksBalance(`(a) round ${i + 1}`);
    }
  }, 600_000);

  it(`(a) expiry vs need-reduction trim, concurrent x${ROUNDS}`, async () => {
    for (let i = 0; i < ROUNDS; i++) {
      await setupExpiryVsTrim();
      onlyDomainFailures(await Promise.allSettled([expireClaims(deps(real)), trimReqA(real, 4)]));
      await assertBooksBalance(`(a) concurrent round ${i + 1}`);
    }
  }, 600_000);

  /* ------------------------------------------------ (b) pickup racing a trim */

  async function setupPickupVsTrim() {
    await fresh();
    const x = await claim(REQ_A, 'vol-demo', 10);
    await claim(REQ_B, 'vol-demo-2', 10);
    return x;
  }

  it(`(b) pickup vs trim, interleaved x${ROUNDS}`, async () => {
    for (let i = 0; i < ROUNDS; i++) {
      const x = await setupPickupVsTrim();
      const w = interleave(real, movesClaimTo(x, 'PICKED_UP'), () => trimReqA(real, 4));
      const out = await pickup(w.db, x);
      expect(w.fired()).toBe(true);
      // The pickup must report what it actually moved: the trimmed 6, not the 10 it first read.
      expect(out.claim.qty).toBe(6);
      expect(rowToClaim(await real.get(k.claimKey(x)))).toMatchObject({
        status: 'PICKED_UP',
        qty: 6,
      });
      await assertBooksBalance(`(b) round ${i + 1}`);
    }
  }, 600_000);

  it(`(b) pickup vs trim, concurrent x${ROUNDS}`, async () => {
    for (let i = 0; i < ROUNDS; i++) {
      const x = await setupPickupVsTrim();
      onlyDomainFailures(await Promise.allSettled([pickup(real, x), trimReqA(real, 4)]));
      await assertBooksBalance(`(b) concurrent round ${i + 1}`);
    }
  }, 600_000);

  /* ---------------------------------------------- (c) expiry racing pickup */

  async function setupExpiryVsPickup() {
    await fresh();
    const x = await claim(REQ_A, 'vol-demo', 10);
    await claim(REQ_B, 'vol-demo-2', 10);
    clock.advanceMs((TTL + 60) * 1000); // both due
    return x;
  }

  it(`(c) expiry vs pickup, pickup lands inside the expiry window, x${ROUNDS}`, async () => {
    for (let i = 0; i < ROUNDS; i++) {
      const x = await setupExpiryVsPickup();
      const w = interleave(real, movesClaimTo(x, 'EXPIRED'), () => pickup(real, x));
      await expireClaims(deps(w.db));
      expect(w.fired()).toBe(true);
      // Exactly one of them applies, and here the pickup got there first.
      expect(rowToClaim(await real.get(k.claimKey(x))).status).toBe('PICKED_UP');
      await assertBooksBalance(`(c) round ${i + 1}`);
    }
  }, 600_000);

  it(`(c) expiry vs pickup, concurrent x${ROUNDS}`, async () => {
    for (let i = 0; i < ROUNDS; i++) {
      const x = await setupExpiryVsPickup();
      onlyDomainFailures(await Promise.allSettled([expireClaims(deps(real)), pickup(real, x)]));
      const status = rowToClaim(await real.get(k.claimKey(x))).status;
      expect(['PICKED_UP', 'EXPIRED']).toContain(status);
      await assertBooksBalance(`(c) concurrent round ${i + 1}`);
    }
  }, 600_000);

  /* --------------------------------------- (d) two reconciliations racing */

  async function setupTwoReconciles() {
    await fresh();
    await claim(REQ_A, 'vol-demo', 10);
    const second = await claim(REQ_A, 'vol-demo-2', 10);
    await pickup(real, second); // one CLAIMED, one PICKED_UP: both trim paths in play
    await claim(REQ_B, 'vol-demo', 10);
  }

  it(`(d) two reconciliations, the second lands inside the first's window, x${ROUNDS}`, async () => {
    for (let i = 0; i < ROUNDS; i++) {
      await setupTwoReconciles();
      const w = interleave(real, reconcileWriteOn(REQ_A), () => trimReqA(real, 5));
      await trimReqA(w.db, 8);
      expect(w.fired()).toBe(true);
      await assertBooksBalance(`(d) round ${i + 1}`);
    }
  }, 600_000);

  it(`(d) two reconciliations, concurrent x${ROUNDS}`, async () => {
    for (let i = 0; i < ROUNDS; i++) {
      await setupTwoReconciles();
      onlyDomainFailures(await Promise.allSettled([trimReqA(real, 5), trimReqA(real, 8)]));
      await assertBooksBalance(`(d) concurrent round ${i + 1}`);
    }
  }, 600_000);
});
