import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { DynamoDb } from '../src/adapters/local/db.js';
import { seedDemoData } from '../src/core/seed.js';
import { makeDemoAuth } from '../src/adapters/local/demo-auth.js';
import { DEMO, makeTestApp, makeTestDb, TEST_JWT_SECRET, type TestApp } from './helpers.js';

describe('auth', () => {
  let db: DynamoDb;
  let cleanup: () => Promise<void>;
  let t: TestApp;

  beforeAll(async () => {
    const h = await makeTestDb('auth');
    db = h.db;
    cleanup = h.cleanup;
    await seedDemoData(db);
    t = await makeTestApp({ db });
  });

  afterAll(async () => {
    await t.close();
    await cleanup();
  });

  it('issues a token for a seeded demo user', async () => {
    const res = await t.app.inject({
      method: 'POST',
      url: '/auth/demo-login',
      payload: { userId: DEMO.volunteer.userId },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(typeof body.token).toBe('string');
    expect(body.user.role).toBe('volunteer');
    expect(body.sampleData).toBe(true);
  });

  it('puts role and orgId in the token, not in the response alone', async () => {
    const res = await t.app.inject({
      method: 'POST',
      url: '/auth/demo-login',
      payload: { userId: DEMO.centre.userId },
    });
    const principal = await t.auth.verify(res.json().token);
    expect(principal).toMatchObject({
      userId: 'centre-demo',
      role: 'centre',
      orgId: 'centre-north',
    });
  });

  it('refuses a user that is not seeded', async () => {
    const res = await t.app.inject({
      method: 'POST',
      url: '/auth/demo-login',
      payload: { userId: 'not-a-real-user' },
    });
    expect(res.statusCode).toBe(401);
    expect(res.json().error).toBe('UNKNOWN_DEMO_USER');
  });

  it('refuses a non-sample account even when it exists', async () => {
    await db.put({
      PK: 'USER#real-person',
      SK: 'PROFILE',
      entity: 'USER',
      userId: 'real-person',
      role: 'admin',
      name: 'Not a demo account',
    });
    const res = await t.app.inject({
      method: 'POST',
      url: '/auth/demo-login',
      payload: { userId: 'real-person' },
    });
    expect(res.statusCode).toBe(401);
    expect(res.json().error).toBe('NOT_A_DEMO_USER');
  });

  it('rejects a malformed body', async () => {
    const res = await t.app.inject({ method: 'POST', url: '/auth/demo-login', payload: {} });
    expect(res.statusCode).toBe(400);
  });

  it('is invisible when APP_ENV is aws', async () => {
    const awsApp = await makeTestApp({ db, env: 'aws' });
    const res = await awsApp.app.inject({
      method: 'POST',
      url: '/auth/demo-login',
      payload: { userId: DEMO.volunteer.userId },
    });
    expect(res.statusCode).toBe(404);
    await awsApp.close();
  });
});

describe('token verification', () => {
  let db: DynamoDb;
  let cleanup: () => Promise<void>;
  let t: TestApp;

  beforeAll(async () => {
    const h = await makeTestDb('auth-verify');
    db = h.db;
    cleanup = h.cleanup;
    await seedDemoData(db);
    t = await makeTestApp({ db });
  });

  afterAll(async () => {
    await t.close();
    await cleanup();
  });

  it('401s a request with no token', async () => {
    const res = await t.app.inject({ method: 'GET', url: '/tasks' });
    expect(res.statusCode).toBe(401);
    expect(res.json().error).toBe('UNAUTHENTICATED');
  });

  it('401s a garbage token', async () => {
    const res = await t.app.inject({
      method: 'GET',
      url: '/tasks',
      headers: { authorization: 'Bearer not.a.jwt' },
    });
    expect(res.statusCode).toBe(401);
  });

  it('401s a token signed with a different secret', async () => {
    const attacker = makeDemoAuth({ secret: 'a-completely-different-secret' });
    const forged = await attacker.issueDemoToken({ userId: 'vol-demo', role: 'volunteer' });
    const res = await t.app.inject({
      method: 'GET',
      url: '/tasks',
      headers: { authorization: `Bearer ${forged}` },
    });
    expect(res.statusCode).toBe(401);
  });

  it('401s an expired token', async () => {
    const shortLived = makeDemoAuth({ secret: TEST_JWT_SECRET, ttlSeconds: 1 });
    const token = await shortLived.issueDemoToken({ userId: 'vol-demo', role: 'volunteer' });
    // jose rejects anything whose exp is in the past; back-date by waiting past it.
    await new Promise((r) => setTimeout(r, 1500));
    const res = await t.app.inject({
      method: 'GET',
      url: '/tasks',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(res.statusCode).toBe(401);
  });

  it('ignores a non-bearer authorization scheme', async () => {
    const res = await t.app.inject({
      method: 'GET',
      url: '/tasks',
      headers: { authorization: 'Basic dXNlcjpwYXNz' },
    });
    expect(res.statusCode).toBe(401);
  });

  it('/auth/me reflects the token, not anything the caller sent', async () => {
    const res = await t.app.inject({
      method: 'GET',
      url: '/auth/me',
      headers: await t.authHeader('vol-demo', 'volunteer'),
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ userId: 'vol-demo', role: 'volunteer' });
  });
});
