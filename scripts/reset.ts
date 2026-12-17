/** Thin caller. Deletes every row, then reseeds. */

import { loadConfig } from '../backend/src/config.js';
import { makeDynamoDb } from '../backend/src/adapters/local/db.js';
import { resetDemoData } from '../backend/src/core/seed.js';

async function main(): Promise<void> {
  const cfg = loadConfig();
  const db = makeDynamoDb({
    tableName: cfg.TABLE_NAME,
    region: cfg.AWS_REGION,
    ...(cfg.DDB_ENDPOINT ? { endpoint: cfg.DDB_ENDPOINT } : {}),
    ...(cfg.APP_ENV === 'local'
      ? { credentials: { accessKeyId: 'local', secretAccessKey: 'local' } }
      : {}),
  });

  await db.ensureTable();
  const summary = await resetDemoData(db);

  console.log(`[reset] table ${cfg.TABLE_NAME} emptied and reseeded with ${summary.rows} rows`);
  db.destroy();
}

main().catch((err) => {
  console.error('[reset] failed:', err);
  process.exit(1);
});
