/**
 * End-to-end tests against the REAL local stack: Vite, the Fastify API and
 * DynamoDB Local. Nothing is mocked - the whole point is to prove the claim
 * transaction behaves in a browser the way the unit tests say it does.
 *
 * WHY IT IS SERIAL. Every spec resets the table and then builds its own fixture
 * through the real API, so two specs running at once would fight over the same
 * rows. `workers: 1` is not timidity, it is the only honest way to assert on a
 * shared database. The suite is small enough that it costs about a minute.
 *
 * WHY JOBS ARE OFF. The expiry sweep runs every minute and would reclaim a
 * CLAIMED bundle in the middle of a walkthrough. The jobs have their own tests
 * (backend/test/jobs-*.test.ts); here they would only add flake.
 *
 * DynamoDB Local must already be running (npm run ddb:up). The global setup
 * fails with that instruction rather than letting Playwright time out on a
 * server that was never going to answer.
 */

import { defineConfig, devices } from '@playwright/test';

const API_PORT = Number(process.env.E2E_API_PORT ?? 3100);
const WEB_PORT = Number(process.env.E2E_WEB_PORT ?? 5174);

/*
 * `localhost`, not 127.0.0.1: Vite binds to localhost and on Windows that
 * resolves to ::1 first, so probing the IPv4 literal times out against a server
 * that is actually up. CORS_ORIGIN below has to be the SAME spelling, or the
 * browser's requests are rejected.
 */
export const API_URL = `http://localhost:${API_PORT}`;
export const WEB_URL = `http://localhost:${WEB_PORT}`;
/** The table the suite owns. Never the one `npm run dev` seeds. */
export const E2E_TABLE = process.env.E2E_TABLE ?? 'WinterRelief-e2e';

const backendEnv = {
  APP_ENV: 'local',
  PORT: String(API_PORT),
  TABLE_NAME: E2E_TABLE,
  DDB_ENDPOINT: process.env.DDB_ENDPOINT ?? 'http://localhost:8000',
  CORS_ORIGIN: WEB_URL,
  PUBLIC_API_URL: API_URL,
  JOBS_ENABLED: 'false',
  LOG_LEVEL: 'warn',
  // Long enough that no walkthrough expires mid-test, short enough to stay sane.
  CLAIM_TTL_SECONDS: '900',
  UPLOAD_DIR: 'uploads-e2e',
  AWS_ACCESS_KEY_ID: 'local',
  AWS_SECRET_ACCESS_KEY: 'local',
};

export default defineConfig({
  testDir: './e2e',
  globalSetup: './e2e/global-setup.ts',
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : [['list']],
  // Generous: DynamoDB Local serialises transactions, and the alert polling this
  // app is built on is on a 5-second tick.
  timeout: 120_000,
  expect: { timeout: 20_000 },

  use: {
    baseURL: WEB_URL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'off',
    actionTimeout: 20_000,
  },

  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],

  webServer: [
    {
      command: 'npm run start --workspace backend',
      url: `${API_URL}/health`,
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
      stdout: 'pipe',
      stderr: 'pipe',
      env: backendEnv,
    },
    {
      command: `npm run dev --workspace frontend -- --port ${WEB_PORT} --strictPort`,
      url: WEB_URL,
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
      stdout: 'pipe',
      stderr: 'pipe',
      env: { VITE_API_URL: API_URL },
    },
  ],
});
