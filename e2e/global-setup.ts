/**
 * Fails fast and legibly when DynamoDB Local is not running, and creates the
 * table the suite owns.
 *
 * Without this, Playwright's only symptom is a 120-second webServer timeout,
 * which tells you nothing about the actual cause.
 */

import { DynamoDb } from '../backend/src/adapters/local/db.js';
import { E2E_TABLE } from '../playwright.config.js';

const ENDPOINT = process.env.DDB_ENDPOINT ?? 'http://localhost:8000';

async function ddbIsUp(): Promise<boolean> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2000);
    const res = await fetch(ENDPOINT, { signal: controller.signal });
    clearTimeout(timer);
    return res.status > 0;
  } catch {
    return false;
  }
}

export default async function globalSetup(): Promise<void> {
  if (!(await ddbIsUp())) {
    throw new Error(
      `DynamoDB Local is not answering at ${ENDPOINT}.\n` +
        '  Start it first:  npm run ddb:up && npm run ddb:wait\n' +
        '  (Docker Desktop has to be running.)',
    );
  }

  const db = new DynamoDb({
    tableName: E2E_TABLE,
    region: process.env.AWS_REGION ?? 'ap-south-1',
    endpoint: ENDPOINT,
    credentials: { accessKeyId: 'local', secretAccessKey: 'local' },
  });
  await db.ensureTable();
  db.destroy();
}
