/** Thin caller. All seeding logic lives in backend/src/core/seed.ts. */

import { loadConfig } from '../backend/src/config.js';
import { makeDynamoDb } from '../backend/src/adapters/local/db.js';
import { seedDemoData } from '../backend/src/core/seed.js';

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
  const summary = await seedDemoData(db);

  console.log(`[seed] wrote ${summary.rows} rows to ${cfg.TABLE_NAME}`);
  console.table(summary.byEntity);
  console.log('[seed] demo users:', summary.userIds);
  console.log('[seed] all rows are labelled sample data');
  db.destroy();
}

main().catch((err) => {
  console.error('[seed] failed:', err);
  process.exit(1);
});
