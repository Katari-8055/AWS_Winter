/**
 * THE LANGUAGE SWITCHER, on the screens a judge will actually look at.
 *
 * The unit tests prove the two bundles have the same keys and the same
 * placeholders. This proves the switch WORKS in the running app: that the
 * choice survives a reload, that it reaches the task board, and - the failure
 * that matters most - that no screen is left showing raw i18n keys.
 *
 * Item names are NOT in the bundles: they come from the catalog's nameEn /
 * nameHi, so this also proves the catalog path is wired up.
 */

import {
  closeSeededRequests,
  createRequest,
  DEMO,
  expect,
  resetTable,
  setStock,
  signInApi,
  signInBrowser,
  test,
} from './fixtures.js';

/** A key that leaked to the screen looks like "board.title" or "task.claim". */
const RAW_KEY = /\b[a-z][a-zA-Z]+\.[a-z][a-zA-Z]+(\.[a-z][a-zA-Z]+)?\b/;
const DEVANAGARI = /[ऀ-ॿ]/;

test.describe.configure({ mode: 'serial' });

test.beforeAll(async () => {
  await resetTable();
});

test('the switcher turns the app Hindi and the choice sticks', async ({ browser, request }) => {
  const admin = await signInApi(request, DEMO.admin);
  const shelter = await signInApi(request, DEMO.shelter);
  const volunteer = await signInApi(request, DEMO.volunteer);

  await closeSeededRequests(request, admin);
  await setStock(request, admin, 'centre-north', 'BLANKET', 5);
  await createRequest(request, shelter, {
    itemId: 'BLANKET',
    qtyNeeded: 5,
    urgency: 'CRITICAL',
    peopleCount: 5,
  });

  const ctx = await browser.newContext();
  const page = await ctx.newPage();

  /* ------------------------------------------------- the login screen */

  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'WinterRelief' })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');

  await page.getByRole('button', { name: 'हिन्दी' }).click();

  await expect(page.getByRole('heading', { name: 'विंटररिलीफ़' })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('lang', 'hi');
  await expect(page.getByRole('button', { name: 'हिन्दी' })).toHaveAttribute('aria-pressed', 'true');

  // It is remembered, so a judge who reloads does not land back in English.
  await page.reload();
  await expect(page.getByRole('heading', { name: 'विंटररिलीफ़' })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('lang', 'hi');

  /* -------------------------------------------------- the task board */

  await signInBrowser(page, volunteer, 'Volunteer');
  await page.goto('/volunteer');

  await expect(page.getByRole('heading', { name: 'जिन बंडलों को स्वयंसेवक चाहिए' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'कार्य सूची' })).toBeVisible();

  const card = page.locator('article').first();
  await expect(card).toBeVisible();
  // The item name comes from the catalog, not the bundles: कंबल, not "Blanket".
  await expect(card.getByText('कंबल').first()).toBeVisible();
  await expect(card.getByText(/Blanket/)).toHaveCount(0);

  // Nothing on the page is a raw translation key, and the page is really Hindi.
  const main = (await page.locator('main').innerText()).trim();
  expect(main).toMatch(DEVANAGARI);
  const leaked = main
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => RAW_KEY.test(line) && !DEVANAGARI.test(line));
  expect(leaked, 'raw i18n keys on screen').toEqual([]);

  /* ------------------------------------------------ and back again */

  await page.getByRole('button', { name: 'English' }).click();
  await expect(page.getByRole('heading', { name: 'Bundles that need a volunteer' })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');

  await ctx.close();
});
