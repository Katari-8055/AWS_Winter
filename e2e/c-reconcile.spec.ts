/**
 * THE SHELTER CHANGES ITS MIND WHILE THE VOLUNTEER IS ON THE ROAD.
 *
 * A volunteer is carrying 6 blankets (CLAIMED -> PICKED_UP -> IN_TRANSIT). The
 * shelter then needs only 2. AGENTS.md rule 9: one reconciliation path trims the
 * newest claims, returns the stock and TELLS the volunteer.
 *
 * What this proves end to end:
 *   - the shelter's own screen does the reduction (no admin, no console);
 *   - the volunteer's browser learns about it WITHOUT a manual refresh, through
 *     the 5-second alert poll (rule 12: event-driven alerts, never "real-time");
 *   - the goods go back to the centre: trimmed after pickup, so available +4;
 *   - the claim is reduced, not cancelled - the volunteer still delivers 2.
 */

import {
  advanceApi,
  claimApi,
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

const CENTRE = 'centre-north';
const ITEM = 'BLANKET';
const QTY = 6;
const REDUCED_TO = 2;

test.describe.configure({ mode: 'serial' });

test.beforeAll(async () => {
  await resetTable();
});

test('a shelter lowers its need mid-route and the volunteer is told', async ({
  browser,
  request,
}) => {
  const admin = await signInApi(request, DEMO.admin);
  const shelter = await signInApi(request, DEMO.shelter);
  const volunteer = await signInApi(request, DEMO.volunteer);

  /* ------------------------------------------------------------ fixture */

  await closeSeededRequests(request, admin);
  await setStock(request, admin, CENTRE, ITEM, QTY);
  const reqId = await createRequest(request, shelter, {
    itemId: ITEM,
    qtyNeeded: QTY,
    urgency: 'CRITICAL',
    peopleCount: QTY,
  });

  // The volunteer claims the lot and sets off.
  const claimed = await claimApi(request, volunteer, {
    requestId: reqId,
    centreId: CENTRE,
    qty: QTY,
  });
  expect(claimed.status, JSON.stringify(claimed.body)).toBe(201);
  await advanceApi(request, admin, claimed.claimId, 'PICKED_UP'); // centre hands it over
  await advanceApi(request, volunteer, claimed.claimId, 'IN_TRANSIT');

  // Picked up, so nothing is reserved any more: it is in the volunteer's hands.
  expect(await getStock(request, admin, CENTRE, ITEM)).toEqual({ available: 0, reserved: 0 });

  /* ------------------------------------------- the volunteer is watching */

  const volCtx = await browser.newContext();
  const volPage = await volCtx.newPage();
  await signInBrowser(volPage, volunteer, 'Volunteer');
  await volPage.goto('/volunteer/deliveries');
  // The deliveries card names the load in words: "6 blankets for delivery".
  await expect(
    volPage.getByRole('heading', { name: `${QTY} blankets for delivery` }),
  ).toBeVisible();

  const bell = volPage.getByRole('button', { name: /^Alerts/ });
  await expect(bell).toHaveAccessibleName('Alerts, none unread');

  /* ------------------------------------- the shelter lowers its need (UI) */

  const shelterCtx = await browser.newContext();
  const shelterPage = await shelterCtx.newPage();
  await signInBrowser(shelterPage, shelter, 'Shelter');
  await shelterPage.goto(`/shelter/requests/${reqId}`);

  await shelterPage.getByRole('button', { name: /Edit need/i }).click();
  const needInput = shelterPage.getByLabel(/How many do you need now\?/i);
  await needInput.fill(String(REDUCED_TO));
  await shelterPage.getByRole('button', { name: /Save the new need/i }).click();

  // The shelter is told what happened to the surplus, in the server's words.
  await expect(shelterPage.getByText(/returned to stock/i).first()).toBeVisible({
    timeout: 20_000,
  });

  /* ------------------------- the volunteer finds out without touching a thing */

  // No reload, no click: the 5-second alert poll brings it.
  await expect(bell).toHaveAccessibleName(/Alerts, \d+ unread/, { timeout: 30_000 });
  await bell.click();
  const panel = volPage.getByRole('button', { name: /Mark all read/i });
  await expect(panel).toBeVisible();
  await expect(
    volPage.getByText(/returned to stock.*You are now delivering 2/i).first(),
  ).toBeVisible();

  /* -------------------------------------------------------- the truth */

  const stock = await getStock(request, admin, CENTRE, ITEM);
  expect(stock, 'the 4 surplus blankets went back to the centre').toEqual({
    available: QTY - REDUCED_TO,
    reserved: 0,
  });

  const claims = await listClaims(request, volunteer);
  const ours = claims.find((c) => c.claimId === claimed.claimId);
  expect(ours, 'the claim is reduced, not cancelled').toMatchObject({
    qty: REDUCED_TO,
    status: 'IN_TRANSIT',
  });

  // And the volunteer's own list agrees, still without a reload.
  await volPage.keyboard.press('Escape');
  await expect(
    volPage.getByRole('heading', { name: `${REDUCED_TO} blankets for delivery` }),
  ).toBeVisible({ timeout: 30_000 });

  await volCtx.close();
  await shelterCtx.close();
});
