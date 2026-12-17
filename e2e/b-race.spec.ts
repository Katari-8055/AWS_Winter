/**
 * TWO VOLUNTEERS, ONE BUNDLE. The guarantee the whole product is pitched on.
 *
 * Two browser contexts, two different sample volunteers, one blanket in stock
 * and one request for it. Both press Claim. Exactly one wins, and the other sees
 * the DESIGNED lost-race screen (AGENTS.md: the 409 is a feature, not an error
 * page) with the next best bundle offered.
 *
 * The assertions that matter are the ones about state, not about pixels:
 *   - exactly one "Claimed", exactly one lost-race screen;
 *   - stock ends at available 0 / reserved 1, never negative, never double-spent;
 *   - the request has exactly ONE active claim against it.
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
} from './fixtures.js';
import { API_URL } from '../playwright.config.js';

const CONTESTED_CENTRE = 'centre-north';
const SPARE_CENTRE = 'centre-south';
const ITEM = 'BLANKET';

test.describe.configure({ mode: 'serial' });

test.beforeAll(async () => {
  await resetTable();
});

test('one bundle, two volunteers: one wins and the other is offered the next best', async ({
  browser,
  request,
}) => {
  const admin = await signInApi(request, DEMO.admin);
  const shelter = await signInApi(request, DEMO.shelter);
  const volunteerA = await signInApi(request, DEMO.volunteer);
  const volunteerB = await signInApi(request, DEMO.volunteer2);

  expect(volunteerA.userId, 'the race needs two DIFFERENT volunteers').not.toBe(volunteerB.userId);

  /* ------------------------------------------------------------ fixture */

  await closeSeededRequests(request, admin);

  // Exactly one blanket, and a request that wants exactly one.
  await setStock(request, admin, CONTESTED_CENTRE, ITEM, 1);
  const contestedReq = await createRequest(request, shelter, {
    itemId: ITEM,
    qtyNeeded: 1,
    urgency: 'CRITICAL',
    peopleCount: 1,
  });

  // A second, uncontested bundle so the loser has something to be offered.
  await setStock(request, admin, SPARE_CENTRE, ITEM, 5);
  const spareReq = await createRequest(request, shelter, {
    itemId: ITEM,
    qtyNeeded: 5,
    urgency: 'HIGH',
    peopleCount: 5,
  });

  const contested = `${contestedReq}:${CONTESTED_CENTRE}`;

  /* --------------------------------------------------------- two browsers */

  const ctxA = await browser.newContext();
  const ctxB = await browser.newContext();
  const pageA = await ctxA.newPage();
  const pageB = await ctxB.newPage();

  await signInBrowser(pageA, volunteerA, 'Volunteer A');
  await signInBrowser(pageB, volunteerB, 'Volunteer B');

  await pageA.goto('/volunteer');
  await pageB.goto('/volunteer');

  const cardA = pageA.locator(`article[data-bundle="${contested}"]`);
  const cardB = pageB.locator(`article[data-bundle="${contested}"]`);
  await expect(cardA).toBeVisible();
  await expect(cardB).toBeVisible();

  // Both volunteers are looking at the same single blanket.
  await expect(cardA.getByRole('button', { name: /^Claim 1 blanket$/ })).toBeVisible();
  await expect(cardB.getByRole('button', { name: /^Claim 1 blanket$/ })).toBeVisible();

  /* ------------------------------------------------------------ the race */

  // As close to simultaneous as two browsers get. The server, not the clock,
  // decides the winner.
  await Promise.all([
    cardA.getByRole('button', { name: /^Claim / }).click(),
    cardB.getByRole('button', { name: /^Claim / }).click(),
  ]);

  const claimedA = cardA.getByText(/^Claimed:/);
  const claimedB = cardB.getByText(/^Claimed:/);
  const lostA = pageA.getByText(/Someone just claimed this bundle/i);
  const lostB = pageB.getByText(/Someone just claimed this bundle/i);

  // Whichever way round it fell, both pages must have settled.
  await expect(async () => {
    const outcomes = await Promise.all([
      claimedA.isVisible(),
      lostA.isVisible(),
      claimedB.isVisible(),
      lostB.isVisible(),
    ]);
    expect(outcomes[0] || outcomes[1], 'volunteer A has an answer').toBe(true);
    expect(outcomes[2] || outcomes[3], 'volunteer B has an answer').toBe(true);
  }).toPass({ timeout: 30_000 });

  const aWon = await claimedA.isVisible();
  const bWon = await claimedB.isVisible();
  expect([aWon, bWon].filter(Boolean), 'exactly ONE volunteer may win').toHaveLength(1);

  const loser = aWon ? pageB : pageA;
  const loserCard = aWon ? cardB : cardA;

  /* -------------------------------------------- the designed 409 screen */

  await expect(loser.getByText(/Someone just claimed this bundle/i)).toBeVisible();
  // The reassurance is the point of the screen: nothing was double-booked.
  await expect(loser.getByText(/Nothing was double-booked/i)).toBeVisible();
  await expect(loserCard.getByText(/Next best for you/i)).toBeVisible();
  await expect(loserCard.getByText(new RegExp('5 × Blanket'))).toBeVisible();
  await expect(loserCard.getByRole('button', { name: /Claim this one instead/i })).toBeVisible();
  // It is NOT an error page: no alert role, no "try again".
  await expect(loserCard.getByRole('button', { name: /Try again/i })).toHaveCount(0);

  /* --------------------------------------------------------- the truth */

  const stock = await getStock(request, admin, CONTESTED_CENTRE, ITEM);
  expect(stock, 'the single blanket is reserved exactly once').toEqual({
    available: 0,
    reserved: 1,
  });

  const claimsRes = await request.get(`${API_URL}/claims`, {
    headers: { authorization: `Bearer ${admin.token}` },
  });
  const claims = (await claimsRes.json()) as {
    claims: { requestId: string; qty: number; status: string; volunteerId: string }[];
  };
  const onContested = claims.claims.filter((c) => c.requestId === contestedReq);
  expect(onContested, 'the database holds ONE claim for the contested request').toHaveLength(1);
  expect(onContested[0]?.qty).toBe(1);

  // And the spare bundle is still untouched, waiting for the loser.
  expect(claims.claims.filter((c) => c.requestId === spareReq)).toHaveLength(0);

  /* ------------------------------------ the loser takes the alternative */

  await loserCard.getByRole('button', { name: /Claim this one instead/i }).click();
  await expect(loser.getByText(/^Claimed:/).first()).toBeVisible({ timeout: 30_000 });

  const spareStock = await getStock(request, admin, SPARE_CENTRE, ITEM);
  expect(spareStock.reserved, 'the alternative was really claimed').toBeGreaterThan(0);

  await ctxA.close();
  await ctxB.close();
});
