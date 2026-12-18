/** Role and ownership enforcement (AGENTS.md rule 11): no IDOR, no role from the body. */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { DynamoDb } from '../src/adapters/local/db.js';
import { seedDemoData } from '../src/core/seed.js';
import { FakeClock } from '../src/adapters/local/fake-clock.js';
import { makeTestApp, makeTestDb, type TestApp } from './helpers.js';

const NOW = '2026-12-16T12:00:00.000Z';

describe('authorization', () => {
  let db: DynamoDb;
  let cleanup: () => Promise<void>;
  let t: TestApp;

  beforeAll(async () => {
    const h = await makeTestDb('authz');
    db = h.db;
    cleanup = h.cleanup;
    await seedDemoData(db, { now: NOW });
    t = await makeTestApp({ db, clock: new FakeClock(NOW) });
  });

  afterAll(async () => {
    await t.close();
    await cleanup();
  });

  it('a volunteer cannot write centre stock', async () => {
    const res = await t.app.inject({
      method: 'POST',
      url: '/centre/stock',
      headers: await t.authHeader('vol-demo', 'volunteer'),
      payload: { itemId: 'BLANKET', delta: 10 },
    });
    expect(res.statusCode).toBe(403);
    expect(res.json().error).toBe('FORBIDDEN');
  });

  it('a volunteer cannot create a request', async () => {
    const res = await t.app.inject({
      method: 'POST',
      url: '/requests',
      headers: await t.authHeader('vol-demo', 'volunteer'),
      payload: { itemId: 'BLANKET', qtyNeeded: 5, urgency: 'LOW', peopleCount: 1 },
    });
    expect(res.statusCode).toBe(403);
  });

  // Phase 7.6 (docs/AUTH_MATRIX.md): another org's resource addressed by id is a
  // 404, never a 403, so a stranger learns nothing about what exists.
  it('a centre cannot write ANOTHER centre stock (404, no existence leak)', async () => {
    const res = await t.app.inject({
      method: 'POST',
      url: '/centre/stock',
      headers: await t.authHeader('centre-demo', 'centre', 'centre-north'),
      payload: { itemId: 'BLANKET', delta: 10, centreId: 'centre-south' },
    });
    expect(res.statusCode).toBe(404);
    expect(res.json().error).toBe('CENTRE_NOT_FOUND');
  });

  it('a centre cannot read ANOTHER centre stock or ledger', async () => {
    const header = await t.authHeader('centre-demo', 'centre', 'centre-north');
    const stock = await t.app.inject({
      method: 'GET',
      url: '/centre/stock?centreId=centre-south',
      headers: header,
    });
    const ledger = await t.app.inject({
      method: 'GET',
      url: '/centre/ledger?centreId=centre-south',
      headers: header,
    });
    expect(stock.statusCode).toBe(404);
    expect(ledger.statusCode).toBe(404);
    expect(stock.json().error).toBe('CENTRE_NOT_FOUND');
    expect(ledger.json().error).toBe('CENTRE_NOT_FOUND');
  });

  it('another centre and a centre that does not exist get the identical answer', async () => {
    const header = await t.authHeader('centre-demo', 'centre', 'centre-north');
    const other = await t.app.inject({
      method: 'GET',
      url: '/centre/stock?centreId=centre-south',
      headers: header,
    });
    const ghost = await t.app.inject({
      method: 'GET',
      url: '/centre/stock?centreId=centre-does-not-exist',
      headers: header,
    });
    expect(ghost.statusCode).toBe(other.statusCode);
    expect(ghost.json()).toEqual(other.json());
  });

  it('a shelter cannot raise a request for another shelter', async () => {
    const res = await t.app.inject({
      method: 'POST',
      url: '/requests',
      headers: await t.authHeader('shelter-demo', 'shelter', 'shelter-a'),
      payload: {
        itemId: 'BLANKET',
        qtyNeeded: 5,
        urgency: 'LOW',
        peopleCount: 1,
        shelterId: 'shelter-b',
      },
    });
    expect(res.statusCode).toBe(404);
    expect(res.json().error).toBe('SHELTER_NOT_FOUND');
  });

  it('a shelter sees only its own requests', async () => {
    const res = await t.app.inject({
      method: 'GET',
      url: '/requests',
      headers: await t.authHeader('shelter-demo', 'shelter', 'shelter-a'),
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.scope).toBe('own');
    expect(body.requests.every((r: { shelterId: string }) => r.shelterId === 'shelter-a')).toBe(
      true,
    );
  });

  it('an admin sees every request, including lab fixtures', async () => {
    const res = await t.app.inject({
      method: 'GET',
      url: '/requests',
      headers: await t.authHeader('admin-demo', 'admin'),
    });
    const body = res.json();
    expect(body.scope).toBe('all');
    expect(body.requests).toHaveLength(5);
  });

  it('a non-admin listing requests never sees lab fixtures', async () => {
    const res = await t.app.inject({
      method: 'GET',
      url: '/requests',
      headers: await t.authHeader('vol-demo', 'volunteer'),
    });
    const body = res.json();
    expect(body.requests).toHaveLength(4);
    expect(body.requests.some((r: { lab?: boolean }) => r.lab === true)).toBe(false);
  });

  it('an admin may act for a centre it names', async () => {
    const res = await t.app.inject({
      method: 'POST',
      url: '/centre/stock',
      headers: await t.authHeader('admin-demo', 'admin'),
      payload: { itemId: 'BLANKET', delta: 1, centreId: 'centre-south' },
    });
    expect(res.statusCode).toBe(200);
  });

  it('a role claimed in the body is ignored; only the token counts', async () => {
    const res = await t.app.inject({
      method: 'POST',
      url: '/centre/stock',
      headers: await t.authHeader('vol-demo', 'volunteer'),
      payload: { itemId: 'BLANKET', delta: 10, role: 'admin', orgId: 'centre-north' },
    });
    expect(res.statusCode).toBe(403);
  });

  it('an account with no org cannot act as one', async () => {
    const res = await t.app.inject({
      method: 'POST',
      url: '/centre/stock',
      // A centre-role token with no orgId claim at all.
      headers: await t.authHeader('centre-orphan', 'centre'),
      payload: { itemId: 'BLANKET', delta: 10 },
    });
    expect(res.statusCode).toBe(403);
  });
});
