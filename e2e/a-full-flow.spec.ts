/**
 * The whole core loop in real browsers: Collect > Match > Claim > Deliver > Verify.
 *
 *   volunteer claims  >  centre confirms pickup  >  volunteer starts transit  >
 *   volunteer uploads proof and delivers  >  shelter confirms receipt
 *
 * Three roles, three browser contexts, one bundle. Every step is driven by
 * clicking the UI, and every assertion is against what the SERVER then says -
 * the stock columns and the derived request status - because AGENTS.md rule 1
 * says the server is the source of truth and the UI never fakes a success.
 */

import {
  closeSeededRequests,
  createRequest,
  DEMO,
  expect,
  getStock,
  resetTable,
  setStock,
  signInApi,
  signInBrowser,
  test,
  TINY_JPEG,
} from './fixtures.js';
import { API_URL } from '../playwright.config.js';

const CENTRE = 'centre-north';
const ITEM = 'BLANKET';
const QTY = 6;

test.describe.configure({ mode: 'serial' });

test.beforeAll(async () => {
  await resetTable();
});

test('a bundle travels from the board to a confirmed receipt', async ({ browser, request }) => {
  /* ---------------------------------------------------------- fixture */

  const admin = await signInApi(request, DEMO.admin);
  const shelter = await signInApi(request, DEMO.shelter);
  // The volunteer signs in through the real login screen below, not the API.

  // One claimable bundle in the whole system, so "the first card" is ours.
  await closeSeededRequests(request, admin);
  await setStock(request, admin, CENTRE, ITEM, QTY);
  const reqId = await createRequest(request, shelter, {
    itemId: ITEM,
    qtyNeeded: QTY,
    urgency: 'CRITICAL',
    peopleCount: 12,
  });

  const volunteerCtx = await browser.newContext();
  const centreCtx = await browser.newContext();
  const shelterCtx = await browser.newContext();
  const volunteerPage = await volunteerCtx.newPage();
  const centrePage = await centreCtx.newPage();
  const shelterPage = await shelterCtx.newPage();

  /* -------------------------------------------------- 1. sign in by hand */

  // The sign-in screen itself, clicked, once per suite.
  await volunteerPage.goto('/');
  await volunteerPage.getByRole('button', { name: /Try as Volunteer/i }).click();
  await expect(volunteerPage.getByRole('heading', { name: /need a volunteer/i })).toBeVisible();

  await signInBrowser(centrePage, await signInApi(request, DEMO.centre), 'Demo Centre');
  await signInBrowser(shelterPage, shelter, 'Demo Shelter');

  /* ------------------------------------------------------- 2. the claim */

  const card = volunteerPage.locator('article[data-bundle]').first();
  await expect(card).toBeVisible();
  await expect(card.getByRole('heading', { name: new RegExp(`${QTY} × Blanket`) })).toBeVisible();

  await card.getByRole('button', { name: /^Claim / }).click();

  // The server's answer, not an optimistic one.
  await expect(card.getByText(/^Claimed:/)).toBeVisible();

  const afterClaim = await getStock(request, admin, CENTRE, ITEM);
  expect(afterClaim, 'a claim MOVES units into reserved; it does not create any').toEqual({
    available: 0,
    reserved: QTY,
  });

  /* ------------------------------------------------- 3. the centre hands over */

  await centrePage.goto('/centre/claims');
  const pickup = centrePage
    .locator('article')
    .filter({ hasText: /blanket/i })
    .first();
  await expect(pickup).toBeVisible();
  await pickup.getByRole('button', { name: /Confirm pickup/i }).click();
  /*
   * Wait for the ACTION to go, not for the words "Picked up": the step tracker
   * lists every step by name at all times, so matching that text waited for
   * nothing and the stock below was read while the PATCH was still in flight.
   */
  await expect(pickup.getByRole('button', { name: /Confirm pickup/i })).toHaveCount(0, {
    timeout: 30_000,
  });

  await expect
    .poll(async () => getStock(request, admin, CENTRE, ITEM), {
      timeout: 20_000,
      message: 'pickup empties reserved and must NOT touch available',
    })
    .toEqual({ available: 0, reserved: 0 });

  /* ------------------------------------------------ 4. volunteer sets off */

  await volunteerPage.goto('/volunteer/deliveries');
  const delivery = volunteerPage.locator('article').first();
  await delivery.getByRole('button', { name: /Start the journey/i }).click();

  /* ------------------------------------------- 5. proof, then DELIVERED */

  const uploader = volunteerPage.locator('article').first();
  await uploader.locator('input[type="file"]').setInputFiles({
    name: 'proof.jpg',
    mimeType: 'image/jpeg',
    buffer: TINY_JPEG,
  });
  await uploader.getByRole('button', { name: 'Upload and mark delivered' }).click();

  await expect(
    volunteerPage.getByText(/Waiting for the shelter to confirm|confirmed receipt/i).first(),
  ).toBeVisible({ timeout: 30_000 });

  /* ------------------------------------------- 6. the shelter confirms */

  await shelterPage.goto(`/shelter/requests/${reqId}`);
  const claimRow = shelterPage
    .locator('li')
    .filter({ hasText: /blanket/i })
    .first();
  await claimRow.getByRole('button', { name: /Confirm receipt/i }).click();
  await expect(shelterPage.getByText(/Receipt confirmed/i)).toBeVisible();

  /* ------------------------------------------------------ 7. the ledger */

  await expect
    .poll(async () => getStock(request, admin, CENTRE, ITEM), {
      timeout: 20_000,
      message: 'delivery and confirmation move no stock at all',
    })
    .toEqual({ available: 0, reserved: 0 });

  const requestRes = await request.get(`${API_URL}/requests`, {
    headers: { authorization: `Bearer ${shelter.token}` },
  });
  const requests = (await requestRes.json()) as {
    requests: { reqId: string; status: string; confirmedQty: number; remaining: number }[];
  };
  const ours = requests.requests.find((r) => r.reqId === reqId);
  // Status is DERIVED (rule 8), never stored: confirmedQty === qtyNeeded.
  expect(ours).toMatchObject({ status: 'Completed', confirmedQty: QTY, remaining: 0 });

  // Rule 10: every stock movement left an immutable row, and no stored balance.
  const ledgerRes = await request.get(`${API_URL}/centre/ledger?centreId=${CENTRE}`, {
    headers: { authorization: `Bearer ${admin.token}` },
  });
  const ledger = (await ledgerRes.json()) as {
    ledger: { reason: string; refId: string; deltaAvailable: number; deltaReserved: number }[];
  };
  const reasons = ledger.ledger.map((l) => l.reason);
  expect(reasons, 'the claim and the pickup each wrote a row').toEqual(
    expect.arrayContaining(['CLAIMED', 'PICKUP']),
  );
  expect(
    ledger.ledger.filter((l) => l.reason === 'PICKUP'),
    'pickup moves reserved only',
  ).toContainEqual(expect.objectContaining({ deltaAvailable: 0, deltaReserved: -QTY }));

  await volunteerCtx.close();
  await centreCtx.close();
  await shelterCtx.close();
});
