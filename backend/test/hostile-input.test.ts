/**
 * Hostile input at the boundary (AGENTS.md rule 11).
 *
 * `idSchema` used to reject only the key delimiter `#`, which left `/` and `..`
 * perfectly valid in a client-chosen id. A claimId is a CLIENT-GENERATED
 * idempotency key (rule 4) and it is interpolated into the proof-photo storage
 * key, `proofs/<claimId>/<ulid>.jpg`. A claimId of `../../evil` therefore built
 * a key that pointed outside the proof tree.
 *
 * The disk adapter stopped it - isSafeKey rejects `..`, and pathFor re-resolves
 * and refuses to escape the upload directory - but it stopped it by THROWING a
 * plain Error, which the route turns into a 500. A rejected id should be a 400
 * at the edge, and the id should never reach a key builder at all.
 */

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { DynamoDb } from '../src/adapters/local/db.js';
import { resetDemoData } from '../src/core/seed.js';
import { FakeClock } from '../src/adapters/local/fake-clock.js';
import { idSchema } from '../src/core/schemas.js';
import { buildProofKey, isProofKeyForClaim } from '../src/core/proof.js';
import { isSafeKey } from '../src/adapters/local/storage.js';
import * as k from '../src/core/keys.js';
import { makeTestApp, makeTestDb, type TestApp } from './helpers.js';

const NOW = '2026-12-16T12:00:00.000Z';

/** Ids a client might send in anger. None of these may ever reach a key. */
const HOSTILE_IDS = [
  '../../evil',
  'a/b',
  '/etc/passwd',
  '..',
  'proofs/../../x',
  'with space',
  'tab\there',
  'nul\u0000byte',
  'back\\slash',
  '#leading',
];

/** Ids the system actually uses and must keep accepting. */
const REAL_IDS = [
  'centre-north',
  'shelter-a',
  'vol-demo',
  'BLANKET',
  'JACKET-L',
  'SWEATER-M',
  'req-lab-blanket',
  '01JF2S8T3K9M4N5P6Q7R8S9T0V', // ULID, from idGen
  '7c9e6679-7425-40de-944b-e07fc1f90ae7', // Cognito `sub`
];

describe('hostile ids', () => {
  it('rejects traversal, separators and control characters', () => {
    for (const id of HOSTILE_IDS) {
      expect(idSchema.safeParse(id).success, `${JSON.stringify(id)} must be rejected`).toBe(false);
    }
  });

  it('still accepts every id the app really uses', () => {
    for (const id of REAL_IDS) {
      expect(idSchema.safeParse(id).success, `${JSON.stringify(id)} must be accepted`).toBe(true);
    }
  });

  it('refuses to build a proof key from a traversal claim id', () => {
    for (const id of ['../../evil', 'a/b']) {
      expect(() => buildProofKey(id, '01JF2S8T3K9M4N5P6Q7R8S9T0V', 'image/jpeg')).toThrow();
    }
  });

  it('does not accept a traversal proof key for the claim it names', () => {
    // Defence in depth: the prefix matched, so the old check said yes.
    expect(isProofKeyForClaim('proofs/../../evil/01JF2S8T3K.jpg', '../../evil')).toBe(false);
    // And the storage adapter would have refused the same key anyway.
    expect(isSafeKey('proofs/../../evil/01JF2S8T3K.jpg')).toBe(false);
  });

  it('accepts a well-formed proof key for its own claim', () => {
    const claimId = '7c9e6679-7425-40de-944b-e07fc1f90ae7';
    const key = buildProofKey(claimId, '01JF2S8T3K9M4N5P6Q7R8S9T0V', 'image/jpeg');
    expect(isProofKeyForClaim(key, claimId)).toBe(true);
    expect(isSafeKey(key)).toBe(true);
  });
});

describe('hostile ids over HTTP', () => {
  let db: DynamoDb;
  let cleanup: () => Promise<void>;
  let t: TestApp;

  beforeAll(async () => {
    const h = await makeTestDb('hostile');
    db = h.db;
    cleanup = h.cleanup;
    t = await makeTestApp({ db, clock: new FakeClock(NOW), tag: 'hostile' });
  });

  afterAll(async () => {
    await t.close();
    await cleanup();
  });

  beforeEach(async () => {
    await resetDemoData(db, { now: NOW });
  });

  it('400s a claim whose claimId could escape the proof directory', async () => {
    const res = await t.app.inject({
      method: 'POST',
      url: '/claims',
      headers: await t.authHeader('vol-demo', 'volunteer'),
      payload: {
        claimId: '../../evil',
        requestId: 'req-a-blanket',
        centreId: 'centre-north',
        qty: 1,
      },
    });

    // A 400 at the edge, not a 500 from the file system three layers down.
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toBe('INVALID_INPUT');

    // And nothing was written: no claim, no stock movement.
    expect(await db.get(k.claimKey('../../evil'))).toBeUndefined();
  });

  it('400s an upload URL asked for with a traversal claim id', async () => {
    const res = await t.app.inject({
      method: 'POST',
      url: '/uploads/proof-url',
      headers: await t.authHeader('vol-demo', 'volunteer'),
      payload: { claimId: '../../evil', contentType: 'image/jpeg' },
    });

    expect(res.statusCode).toBe(400);
    expect(res.json().error).toBe('INVALID_INPUT');
  });

  it('400s a request for an item id that is not a plain id', async () => {
    const res = await t.app.inject({
      method: 'POST',
      url: '/requests',
      headers: await t.authHeader('shelter-demo', 'shelter', 'shelter-a'),
      payload: { itemId: '../BLANKET', qtyNeeded: 5, urgency: 'HIGH', peopleCount: 3 },
    });

    expect(res.statusCode).toBe(400);
    expect(res.json().error).toBe('INVALID_INPUT');
  });

  it('400s a stock write for an item id that is not a plain id', async () => {
    const res = await t.app.inject({
      method: 'POST',
      url: '/centre/stock',
      headers: await t.authHeader('centre-demo', 'centre', 'centre-north'),
      payload: { itemId: 'BLANKET/../SOCKS', delta: 5 },
    });

    expect(res.statusCode).toBe(400);
    expect(res.json().error).toBe('INVALID_INPUT');
  });
});
