/**
 * REFRESH AND DOUBLE CLICK: the two things a judge will try first.
 *
 * AGENTS.md rule 4: claimId is a CLIENT-generated idempotency key, and the same
 * claimId must give the same answer, never a second booking. The browser keeps
 * that key in sessionStorage per (volunteer, request, centre) - see
 * src/lib/claim-key.ts - so a reload mid-claim replays the key instead of
 * minting a new one and booking the bundle twice.
 *
 * Both tests check the DATABASE, not the screen: one claim row, one CLAIMED
 * ledger row, and stock that moved exactly once.
 */

import {
  closeSeededRequests,
  createRequest,
  DEMO,
  expect,
  getStock,
  listClaims,
  resetTable,
  setStock,
  signInApi,
  signInBrowser,
  test,
} from './fixtures.js';
import { API_URL } from '../playwright.config.js';
import type { Actor } from './fixtures.js';
import type { APIRequestContext } from '@playwright/test';

const CENTRE = 'centre-north';
const ITEM = 'BLANKET';
const QTY = 3;
/* Test 2 claims only PART of a bigger need, so the bundle is still on the board
 * after the reload and the volunteer can really press Claim a second time. */
const BIG_NEED = 6;
const PART = 2;

test.describe.configure({ mode: 'serial' });

/** One claimable bundle and nothing else. Returns its request id. */
async function oneBundle(request: APIRequestContext, admin: Actor, shelter: Actor, qty = QTY) {
  await resetTable();
  await closeSeededRequests(request, admin);
  await setStock(request, admin, CENTRE, ITEM, qty);
  return createRequest(request, shelter, {
    itemId: ITEM,
    qtyNeeded: qty,
    urgency: 'CRITICAL',
    peopleCount: qty,
  });
}

async function claimedLedgerRows(request: APIRequestContext, admin: Actor) {
  const res = await request.get(`${API_URL}/centre/ledger?centreId=${CENTRE}`, {
    headers: { authorization: `Bearer ${admin.token}` },
  });
  expect(res.ok(), `ledger: ${await res.text()}`).toBeTruthy();
  const body = (await res.json()) as { ledger: { reason: string; refId: string }[] };
  return body.ledger.filter((l) => l.reason === 'CLAIMED');
}

test('double-clicking Claim books the bundle once', async ({ browser, request }) => {
  const admin = await signInApi(request, DEMO.admin);
  const shelter = await signInApi(request, DEMO.shelter);
  const volunteer = await signInApi(request, DEMO.volunteer);
  const reqId = await oneBundle(request, admin, shelter);

  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await signInBrowser(page, volunteer, 'Volunteer');

  // Count what actually leaves the browser. An impatient user may fire two.
  const posts: string[] = [];
  page.on('request', (r) => {
    if (r.method() === 'POST' && r.url().endsWith('/claims')) posts.push(r.url());
  });

  // Hold the answer back so the second click lands while the first is in flight.
  await page.route('**/claims', async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    const response = await route.fetch();
    await new Promise((resolve) => setTimeout(resolve, 1_500));
    return route.fulfill({ response });
  });

  await page.goto('/volunteer');
  const card = page.locator(`article[data-bundle="${reqId}:${CENTRE}"]`);
  const claim = card.getByRole('button', { name: /^Claim / });
  await expect(claim).toBeVisible();

  // Two clicks as fast as the browser will take them.
  await claim.click();
  await claim.click({ force: true, timeout: 5_000 }).catch(() => {
    // The button disables itself while busy. That is a correct outcome too -
    // the database assertions below are what decide this test.
  });

  await expect(card.getByText(/^Claimed:/)).toBeVisible({ timeout: 30_000 });

  const claims = (await listClaims(request, volunteer)).filter((c) => c.requestId === reqId);
  expect(claims, `one claim only (the browser sent ${posts.length} POST(s))`).toHaveLength(1);
  expect(claims[0]?.qty).toBe(QTY);
  expect(await getStock(request, admin, CENTRE, ITEM)).toEqual({ available: 0, reserved: QTY });
  expect(await claimedLedgerRows(request, admin), 'one CLAIM ledger row').toHaveLength(1);

  await ctx.close();
});

test('reloading while the claim is in flight does not book it twice', async ({
  browser,
  request,
}) => {
  const admin = await signInApi(request, DEMO.admin);
  const shelter = await signInApi(request, DEMO.shelter);
  const volunteer = await signInApi(request, DEMO.volunteer);
  const reqId = await oneBundle(request, admin, shelter, BIG_NEED);

  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await signInBrowser(page, volunteer, 'Volunteer');

  // The server WILL commit; the browser will never see the answer.
  let held = 0;
  await page.route('**/claims', async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    const response = await route.fetch(); // the claim is committed here
    held += 1;
    if (held === 1) {
      await new Promise((resolve) => setTimeout(resolve, 10_000)); // the reload happens first
    }
    return route.fulfill({ response });
  });

  await page.goto('/volunteer');
  const card = page.locator(`article[data-bundle="${reqId}:${CENTRE}"]`);
  await expect(card).toBeVisible();

  // Take 2 of the 6, through the real stepper.
  const fewer = card.getByRole('button', { name: /One fewer/i });
  for (let i = BIG_NEED; i > PART; i--) await fewer.click();
  await card.getByRole('button', { name: new RegExp(`^Claim ${PART} blankets$`) }).click();

  // Wait until the request has really reached the server, then pull the rug.
  await expect
    .poll(async () => (await listClaims(request, volunteer)).length, { timeout: 20_000 })
    .toBe(1);
  await page.reload();

  // The bundle is still on the board (4 of the 6 are still needed), so the
  // volunteer, who saw no confirmation, presses Claim again. The stepper now
  // offers 4 - a DIFFERENT quantity - but the stored claimId is the same one.
  const cardAgain = page.locator(`article[data-bundle="${reqId}:${CENTRE}"]`);
  const claimAgain = cardAgain.getByRole('button', { name: /^Claim / });
  await expect(claimAgain).toBeVisible({ timeout: 20_000 });
  await claimAgain.click();

  // The server replays the original claim: 2, not 4, and it says why.
  await expect(cardAgain.getByText(`Claimed: ${PART} blankets`)).toBeVisible({ timeout: 30_000 });
  await expect(cardAgain.getByText(/nothing was booked twice/i)).toBeVisible();

  /* -------------------------------------------------------- the truth */

  const claims = (await listClaims(request, volunteer)).filter((c) => c.requestId === reqId);
  expect(claims, 'still exactly one claim after the reload and the second click').toHaveLength(1);
  expect(claims[0]?.qty, 'the replay did not grow the claim to 4').toBe(PART);
  expect(await getStock(request, admin, CENTRE, ITEM), 'the stock moved once').toEqual({
    available: BIG_NEED - PART,
    reserved: PART,
  });
  const ledger = await claimedLedgerRows(request, admin);
  expect(ledger, 'one CLAIM ledger row, not two').toHaveLength(1);
  expect(ledger[0]?.refId).toBe(claims[0]?.claimId);

  await ctx.close();
});
