/**
 * The scaffolding every spec shares.
 *
 * TWO RULES, both from AGENTS.md.
 *
 *  1. Fixture data is created through the REAL API, with real tokens, exactly as
 *     a user would. A spec that wrote rows straight into DynamoDB could set up a
 *     state the endpoints would never allow, and then prove nothing.
 *  2. The table is reset between specs, because the task board is computed live
 *     from everything in it: a bundle left behind by the previous spec changes
 *     which card is top of the board.
 */

import { randomUUID } from 'node:crypto';
import { test as base, expect, type APIRequestContext, type Page } from '@playwright/test';
import { DynamoDb } from '../backend/src/adapters/local/db.js';
import { resetDemoData } from '../backend/src/core/seed.js';
import { API_URL, E2E_TABLE } from '../playwright.config.js';

export { expect };

export const DEMO = {
  volunteer: 'vol-demo',
  volunteer2: 'vol-demo-2',
  shelter: 'shelter-demo',
  centre: 'centre-demo',
  admin: 'admin-demo',
} as const;

/** A 1x1 JPEG the server accepts: the magic bytes are real. */
export const TINY_JPEG = Buffer.from(
  '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0a' +
    'HBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAA' +
    'AAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==',
  'base64',
);

export function newDb(): DynamoDb {
  return new DynamoDb({
    tableName: E2E_TABLE,
    region: process.env.AWS_REGION ?? 'ap-south-1',
    endpoint: process.env.DDB_ENDPOINT ?? 'http://localhost:8000',
    credentials: { accessKeyId: 'local', secretAccessKey: 'local' },
  });
}

/** Back to the seeded demo state. Called once per spec file, before anything. */
export async function resetTable(): Promise<void> {
  const db = newDb();
  try {
    await db.ensureTable();
    await resetDemoData(db, { now: new Date().toISOString() });
  } finally {
    db.destroy();
  }
}

export interface Actor {
  userId: string;
  token: string;
  role: string;
  orgId: string | null;
}

/** A real token from the real endpoint - never a hand-made JWT. */
export async function signInApi(request: APIRequestContext, userId: string): Promise<Actor> {
  const res = await request.post(`${API_URL}/auth/demo-login`, { data: { userId } });
  if (!res.ok()) {
    throw new Error(`demo-login failed for ${userId}: ${res.status()} ${await res.text()}`);
  }
  const body = (await res.json()) as {
    token: string;
    user: { userId: string; role: string; orgId: string | null };
  };
  return {
    userId: body.user.userId,
    token: body.token,
    role: body.user.role,
    orgId: body.user.orgId,
  };
}

const auth = (actor: Actor) => ({ authorization: `Bearer ${actor.token}` });

/** Sets a centre's stock of one item to an exact figure. */
export async function setStock(
  request: APIRequestContext,
  admin: Actor,
  centreId: string,
  itemId: string,
  setTo: number,
): Promise<void> {
  const res = await request.post(`${API_URL}/centre/stock`, {
    headers: auth(admin),
    data: { centreId, itemId, setTo },
  });
  expect(res.ok(), `setStock ${centreId}/${itemId}: ${await res.text()}`).toBeTruthy();
}

export async function getStock(
  request: APIRequestContext,
  admin: Actor,
  centreId: string,
  itemId: string,
): Promise<{ available: number; reserved: number }> {
  const res = await request.get(`${API_URL}/centre/stock?centreId=${centreId}`, {
    headers: auth(admin),
  });
  expect(res.ok(), `getStock ${centreId}: ${await res.text()}`).toBeTruthy();
  const body = (await res.json()) as {
    stock: { itemId: string; available: number; reserved: number }[];
  };
  const row = body.stock.find((s) => s.itemId === itemId);
  return { available: row?.available ?? 0, reserved: row?.reserved ?? 0 };
}

export async function createRequest(
  request: APIRequestContext,
  shelter: Actor,
  input: { itemId: string; qtyNeeded: number; urgency?: string; peopleCount?: number },
): Promise<string> {
  const res = await request.post(`${API_URL}/requests`, {
    headers: auth(shelter),
    data: {
      itemId: input.itemId,
      qtyNeeded: input.qtyNeeded,
      urgency: input.urgency ?? 'CRITICAL',
      peopleCount: input.peopleCount ?? 10,
    },
  });
  expect(res.ok(), `createRequest: ${await res.text()}`).toBeTruthy();
  return ((await res.json()) as { request: { reqId: string } }).request.reqId;
}

export async function cancelRequest(
  request: APIRequestContext,
  shelter: Actor,
  reqId: string,
): Promise<void> {
  const res = await request.post(`${API_URL}/requests/${reqId}/cancel`, { headers: auth(shelter) });
  expect(res.ok(), `cancelRequest: ${await res.text()}`).toBeTruthy();
}

/** Claims through the real API, with a client-generated idempotency key. */
export async function claimApi(
  request: APIRequestContext,
  volunteer: Actor,
  input: { requestId: string; centreId: string; qty: number; claimId?: string },
): Promise<{ claimId: string; status: number; body: unknown }> {
  const claimId = input.claimId ?? `e2e-${randomUUID()}`;
  const res = await request.post(`${API_URL}/claims`, {
    headers: auth(volunteer),
    data: { claimId, requestId: input.requestId, centreId: input.centreId, qty: input.qty },
  });
  return { claimId, status: res.status(), body: await res.json() };
}

/** Moves a claim on, as whichever actor is allowed to make that move. */
export async function advanceApi(
  request: APIRequestContext,
  actor: Actor,
  claimId: string,
  status: 'PICKED_UP' | 'IN_TRANSIT' | 'DELIVERED' | 'CONFIRMED',
): Promise<void> {
  const res = await request.patch(`${API_URL}/claims/${claimId}/status`, {
    headers: auth(actor),
    data: { status },
  });
  expect(res.ok(), `advance ${claimId} -> ${status}: ${await res.text()}`).toBeTruthy();
}

/** Every claim the caller is allowed to see. */
export async function listClaims(
  request: APIRequestContext,
  actor: Actor,
): Promise<{ claimId: string; requestId: string; qty: number; status: string }[]> {
  const res = await request.get(`${API_URL}/claims`, { headers: auth(actor) });
  expect(res.ok(), `listClaims: ${await res.text()}`).toBeTruthy();
  return (
    (await res.json()) as {
      claims: { claimId: string; requestId: string; qty: number; status: string }[];
    }
  ).claims;
}

/** Closes every seeded request, so only the fixture this spec made is claimable. */
export async function closeSeededRequests(request: APIRequestContext, admin: Actor): Promise<void> {
  const res = await request.get(`${API_URL}/requests`, { headers: auth(admin) });
  const body = (await res.json()) as { requests: { reqId: string; cancelledAt?: string }[] };
  for (const r of body.requests) {
    if (r.cancelledAt) continue;
    await request.post(`${API_URL}/requests/${r.reqId}/cancel`, { headers: auth(admin) });
  }
}

/**
 * Signs a browser context in without clicking through the form.
 *
 * The token comes from the real endpoint and is written to the same
 * sessionStorage key the app itself uses, so the app cannot tell the difference.
 * Spec (a) signs in through the UI, which is what covers the sign-in screen;
 * everywhere else this keeps the test about the thing it is testing.
 */
export async function signInBrowser(page: Page, actor: Actor, name = 'Demo user'): Promise<void> {
  await page.goto('/');
  await page.evaluate(
    ([session]) => {
      window.sessionStorage.setItem('winterrelief.session', JSON.stringify(session));
    },
    [
      {
        token: actor.token,
        userId: actor.userId,
        role: actor.role,
        name,
        orgId: actor.orgId,
        lat: null,
        lng: null,
      },
    ],
  );
}

/*
 * Re-exported as `test` so a spec imports one thing. The reset is NOT a fixture:
 * Playwright scopes fixtures per test or per worker, and this suite needs it
 * once per FILE, which is what `test.beforeAll(resetTable)` gives.
 */
export const test = base;
