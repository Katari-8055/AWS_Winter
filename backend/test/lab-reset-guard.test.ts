/**
 * Phase 7.6 BLOCKER 2, lab half: the Proof Lab reset must not write stock from
 * stale data.
 *
 * The old reset read the lab stock, then `put` it back to 10/0 with NO condition,
 * deleting only the claims it had seen in GSI2 (eventually consistent). Each test
 * below opens one of those gaps deterministically against real DynamoDB Local.
 */

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { DynamoDb } from '../src/adapters/local/db.js';
import { FakeClock } from '../src/adapters/local/fake-clock.js';
import { noopMetrics } from '../src/adapters/local/noop-metrics.js';
import { ulidIdGen } from '../src/adapters/local/ulid-id-gen.js';
import { createClaim } from '../src/core/claim.js';
import { resetLab, LAB_FIXTURE } from '../src/core/lab.js';
import { LAB_CENTRE, LAB_REQUEST, resetDemoData } from '../src/core/seed.js';
import * as k from '../src/core/keys.js';
import { rowToClaim, rowToStock } from '../src/core/rows.js';
import type { Db, QuerySpec, TransactOp } from '../src/ports/db.js';
import { assertRequestInvariant, makeTestDb } from './helpers.js';

const NOW = '2026-12-16T12:00:00.000Z';
const CENTRE = LAB_CENTRE.orgId;
const ITEM = 'BLANKET';

describe('Proof Lab reset writes only from fresh, pinned data', () => {
  let db: DynamoDb;
  let cleanup: () => Promise<void>;
  let clock: FakeClock;
  let n = 0;

  beforeAll(async () => {
    ({ db, cleanup } = await makeTestDb('lab-guard'));
  });
  afterAll(async () => {
    await cleanup();
  });
  beforeEach(async () => {
    clock = new FakeClock(NOW);
    await resetDemoData(db, { now: NOW });
  });

  const labClaim = (qty: number) =>
    createClaim(
      { db, clock, idGen: ulidIdGen, metrics: noopMetrics, claimTtlSeconds: 900 },
      {
        claimId: `lab-guard-${++n}`,
        requestId: LAB_REQUEST.reqId,
        centreId: CENTRE,
        qty,
        volunteerId: 'vol-lab',
      },
    );

  async function labClaims() {
    const rows = await db.queryAll({
      index: 'GSI2',
      pk: k.requestClaimsPartition(LAB_REQUEST.reqId),
    });
    return rows.map(rowToClaim);
  }

  /** The state a finished reset must leave, whatever raced it. */
  async function assertCleanLab() {
    const stock = rowToStock(await db.get(k.stockKey(CENTRE, ITEM)));
    const claimed = (await labClaims()).filter((c) => c.status === 'CLAIMED');
    // No reserved unit without a claim holding it, and no claim without stock behind it.
    expect(stock.reserved).toBe(claimed.reduce((t, c) => t + c.qty, 0));
    expect(stock.available).toBeGreaterThanOrEqual(0);
    await assertRequestInvariant(db, LAB_REQUEST.reqId);
    return { stock, claimed };
  }

  it('a claim landing between the read and the write is not orphaned', async () => {
    let fired = false;
    const racing = new Proxy(db, {
      get(target, prop, receiver) {
        if (prop === 'transactWrite') {
          return async (ops: TransactOp[]) => {
            const writesLabStock = ops.some(
              (op) =>
                op.kind === 'put' &&
                (op.item as { PK?: string }).PK === k.stockKey(CENTRE, ITEM).PK &&
                (op.item as { SK?: string }).SK === k.stockKey(CENTRE, ITEM).SK,
            );
            if (writesLabStock && !fired) {
              fired = true;
              await labClaim(10); // a volunteer fires the burst mid-reset
            }
            return target.transactWrite(ops);
          };
        }
        const v = Reflect.get(target, prop, receiver);
        return typeof v === 'function' ? v.bind(target) : v;
      },
    }) as Db;

    await resetLab(racing, clock);
    expect(fired).toBe(true);
    const { stock, claimed } = await assertCleanLab();
    // The reset re-read and cleared the newcomer too: the lab is back at its fixture.
    expect(claimed).toHaveLength(0);
    expect(stock).toMatchObject({ available: LAB_FIXTURE[ITEM], reserved: 0 });
  });

  it('a lab claim missing from the lagging index is not orphaned', async () => {
    await labClaim(10);
    let lagged = false;
    const lagging = new Proxy(db, {
      get(target, prop, receiver) {
        if (prop === 'queryAll') {
          return async (spec: QuerySpec) => {
            const rows = await target.queryAll(spec);
            // First read of the lab request's claims: the index has not caught up.
            if (
              !lagged &&
              spec.index === 'GSI2' &&
              spec.pk === k.requestClaimsPartition(LAB_REQUEST.reqId)
            ) {
              lagged = true;
              return [];
            }
            return rows;
          };
        }
        const v = Reflect.get(target, prop, receiver);
        return typeof v === 'function' ? v.bind(target) : v;
      },
    }) as Db;

    await resetLab(lagging, clock);
    expect(lagged).toBe(true);
    const { stock, claimed } = await assertCleanLab();
    expect(claimed).toHaveLength(0);
    expect(stock).toMatchObject({ available: LAB_FIXTURE[ITEM], reserved: 0 });
  });

  it('refuses to overwrite a stock row that is not flagged lab', async () => {
    // Simulate a misconfiguration: the row the reset addresses is real stock.
    const key = k.stockKey(CENTRE, ITEM);
    await db.update(key, { set: { lab: false, available: 33 } });

    await expect(resetLab(db, clock)).rejects.toThrow();
    const row = await db.get(key);
    expect(row).toMatchObject({ available: 33, lab: false });
  });

  it('still resets an untouched lab, and is idempotent', async () => {
    await labClaim(10);
    await resetLab(db, clock);
    await resetLab(db, clock);
    const { stock, claimed } = await assertCleanLab();
    expect(claimed).toHaveLength(0);
    expect(stock).toMatchObject({ available: 10, reserved: 0 });
  });
});
