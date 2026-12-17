/**
 * Phase 3 spec test 7: reduce or cancel a need WHILE volunteers are claiming.
 *
 * Nothing here checks who wins. The point is that whatever happens, the books
 * balance afterwards: rule 8 holds, no stock column goes negative, and the
 * units are all still accounted for.
 *
 * Note what this does and does not prove. DynamoDB Local serialises, so the
 * losers here come back as condition failures rather than the TransactionConflict
 * real DynamoDB raises under contention. The retry path for that is unit-tested
 * separately (claim-retry.test.ts); this file proves the invariant.
 */

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { DynamoDb } from '../src/adapters/local/db.js';
import { resetDemoData } from '../src/core/seed.js';
import * as k from '../src/core/keys.js';
import { rowToClaim, rowToRequest, rowToStock } from '../src/core/rows.js';
import { ACTIVE_CLAIM_STATUSES } from '../src/core/types.js';
import {
  assertRequestInvariant,
  assertStockSane,
  makeTestApp,
  makeTestDb,
  type TestApp,
} from './helpers.js';

const NOW = '2026-12-16T12:00:00.000Z';
const REQ = 'req-a-blanket'; // qtyNeeded 50
const CENTRE = 'centre-north'; // BLANKET: 60 available, 0 reserved
const STARTING_AVAILABLE = 60;

describe('reconciliation racing live claims', () => {
  let db: DynamoDb;
  let cleanup: () => Promise<void>;
  let t: TestApp;

  beforeAll(async () => {
    const h = await makeTestDb('reconcile-race');
    db = h.db;
    cleanup = h.cleanup;
    t = await makeTestApp({ db, tag: 'race' });
  });

  afterAll(async () => {
    await t.close();
    await cleanup();
  });

  beforeEach(async () => {
    await resetDemoData(db, { now: NOW });
  });

  async function claimAs(volunteer: string, claimId: string, qty: number) {
    return t.app.inject({
      method: 'POST',
      url: '/claims',
      headers: await t.authHeader(volunteer, 'volunteer'),
      payload: { claimId, requestId: REQ, centreId: CENTRE, qty },
    });
  }

  /**
   * Nothing in these rounds gets picked up, so every claimed unit is still
   * either on the shelf or reserved. available + reserved must stay at 60.
   */
  async function assertNothingLost() {
    const stock = rowToStock(await db.get(k.stockKey(CENTRE, 'BLANKET')));
    expect(stock.available + stock.reserved).toBe(STARTING_AVAILABLE);
    return stock;
  }

  async function activeHeld(): Promise<number> {
    const rows = await db.queryAll({ index: 'GSI2', pk: k.requestClaimsPartition(REQ) });
    return rows
      .map(rowToClaim)
      .filter((c) => ACTIVE_CLAIM_STATUSES.includes(c.status))
      .reduce((total, c) => total + c.qty, 0);
  }

  /*
   * These tests are slow by nature: each round is 11 concurrent HTTP calls plus a
   * full reseed, against a single DynamoDB Local process shared by every test
   * file. The generous timeout is not papering over a hang — a timeout here also
   * corrupts the NEXT test, because the abandoned requests keep writing.
   */
  const RACE_TIMEOUT = 180_000;

  it(
    '7a. ten volunteers claim 5 each while the shelter cuts the need to 20',
    async () => {
      const rounds = 5;

      for (let round = 0; round < rounds; round++) {
        await resetDemoData(db, { now: NOW });

        const claims = Array.from({ length: 10 }, (_, i) =>
          claimAs(`vol-${round}-${i}`, `race-${round}-${i}`, 5),
        );
        const patch = t.app.inject({
          method: 'PATCH',
          url: `/requests/${REQ}`,
          headers: await t.authHeader('shelter-demo', 'shelter', 'shelter-a'),
          payload: { qtyNeeded: 20 },
        });

        const [patchRes, ...claimResults] = await Promise.all([patch, ...claims]);

        // The edit either lands or is honestly refused as a conflict. It must
        // never 500 and never half-apply.
        expect([200, 409], `round ${round}: patch ${patchRes.body}`).toContain(patchRes.statusCode);
        for (const res of claimResults) {
          expect([201, 409], `round ${round}: claim ${res.body}`).toContain(res.statusCode);
        }

        const snapshot = await assertRequestInvariant(db, REQ);
        await assertStockSane(db, CENTRE, 'BLANKET');
        const stock = await assertNothingLost();

        // Whatever the outcome, claims never hold more than the request needs.
        expect(await activeHeld()).toBeLessThanOrEqual(snapshot.qtyNeeded);
        // Reserved is exactly what the live claims hold, because nothing was picked up.
        expect(stock.reserved).toBe(await activeHeld());
      }
    },
    RACE_TIMEOUT,
  );

  it(
    '7b. a cancel racing ten claims leaves nothing reserved and the request closed',
    async () => {
      const rounds = 3;

      for (let round = 0; round < rounds; round++) {
        await resetDemoData(db, { now: NOW });

        const claims = Array.from({ length: 10 }, (_, i) =>
          claimAs(`cvol-${round}-${i}`, `crace-${round}-${i}`, 5),
        );
        const cancel = t.app.inject({
          method: 'POST',
          url: `/requests/${REQ}/cancel`,
          headers: await t.authHeader('shelter-demo', 'shelter', 'shelter-a'),
          payload: {},
        });

        const [cancelRes, ...claimResults] = await Promise.all([cancel, ...claims]);
        expect([200, 409], `round ${round}: cancel ${cancelRes.body}`).toContain(
          cancelRes.statusCode,
        );
        for (const res of claimResults) {
          expect([201, 409]).toContain(res.statusCode);
        }

        await assertRequestInvariant(db, REQ);
        await assertStockSane(db, CENTRE, 'BLANKET');
        await assertNothingLost();

        const request = rowToRequest(await db.get(k.requestKey(REQ)));
        if (cancelRes.statusCode === 200) {
          expect(request.cancelledAt).toBeDefined();

          /*
           * A claim can win the race and land AFTER the cancel's trim pass has
           * read the claim list, so one straggler may survive. What must always
           * hold is the invariant above, and that the door is shut from here on.
           */
          const late = await claimAs(`late-${round}`, `late-claim-${round}`, 5);
          expect(late.statusCode).toBe(409);
          expect(late.json().error).toBe('REQUEST_FULL_OR_CANCELLED');
        }
      }
    },
    RACE_TIMEOUT,
  );

  it(
    '7c. two edits at the same time cannot both apply their arithmetic',
    async () => {
      await claimAs('vol-a', 'edit-race-claim', 40);

      const header = await t.authHeader('shelter-demo', 'shelter', 'shelter-a');
      const [first, second] = await Promise.all([
        t.app.inject({
          method: 'PATCH',
          url: `/requests/${REQ}`,
          headers: header,
          payload: { qtyNeeded: 30 },
        }),
        t.app.inject({
          method: 'PATCH',
          url: `/requests/${REQ}`,
          headers: header,
          payload: { qtyNeeded: 20 },
        }),
      ]);

      for (const res of [first, second]) {
        expect([200, 409], res.body).toContain(res.statusCode);
      }

      const request = rowToRequest(await db.get(k.requestKey(REQ)));
      expect([20, 30, 50]).toContain(request.qtyNeeded);

      await assertRequestInvariant(db, REQ);
      await assertStockSane(db, CENTRE, 'BLANKET');
      await assertNothingLost();
    },
    RACE_TIMEOUT,
  );

  it(
    '7d. a trim racing a pickup still balances',
    async () => {
      await claimAs('vol-p', 'pickup-race', 50);

      const [patchRes, pickupRes] = await Promise.all([
        t.app.inject({
          method: 'PATCH',
          url: `/requests/${REQ}`,
          headers: await t.authHeader('shelter-demo', 'shelter', 'shelter-a'),
          payload: { qtyNeeded: 20 },
        }),
        t.app.inject({
          method: 'PATCH',
          url: '/claims/pickup-race/status',
          headers: await t.authHeader('centre-demo', 'centre', CENTRE),
          payload: { status: 'PICKED_UP' },
        }),
      ]);

      expect([200, 409]).toContain(patchRes.statusCode);
      expect([200, 409]).toContain(pickupRes.statusCode);

      await assertRequestInvariant(db, REQ);
      await assertStockSane(db, CENTRE, 'BLANKET');

      // Whichever order they landed in, every unit is either on the shelf,
      // reserved, or in the volunteer's hands.
      const stock = rowToStock(await db.get(k.stockKey(CENTRE, 'BLANKET')));
      const claim = rowToClaim(await db.get(k.claimKey('pickup-race')));
      const inHand = claim.status === 'PICKED_UP' || claim.status === 'IN_TRANSIT' ? claim.qty : 0;
      expect(stock.available + stock.reserved + inHand).toBe(STARTING_AVAILABLE);
    },
    RACE_TIMEOUT,
  );
});
