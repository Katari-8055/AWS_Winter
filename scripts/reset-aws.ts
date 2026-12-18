/**
 * Empties the DEPLOYED table and reseeds it with the demo Cognito users' subs.
 * Destructive, so it demands --yes:
 *
 *   npm run reset:aws -- --yes
 *
 * Runs with YOUR credentials (it scans and batch-deletes), so it works with
 * AllowDemoReset=false. Prefer it to the in-app "Reset demo data" on AWS: that
 * route reseeds with the local demo ids, not the Cognito subs.
 */

import { CognitoIdentityProviderClient } from '@aws-sdk/client-cognito-identity-provider';
import { loadSeedConfig } from '../backend/src/config.js';
import { makeDynamoDb } from '../backend/src/adapters/shared/db.js';
import { resetDemoData } from '../backend/src/core/seed.js';
import { seedWithCognito } from './lib/aws-ops.js';

async function main(): Promise<void> {
  if (!process.argv.includes('--yes')) {
    console.error('[reset-aws] This DELETES EVERY ROW in the deployed table. Re-run with --yes.');
    process.exitCode = 2;
    return;
  }
  const cfg = loadSeedConfig();
  if (cfg.APP_ENV !== 'aws' || !cfg.COGNITO_USER_POOL_ID) {
    throw new Error('reset-aws needs .env.aws (APP_ENV=aws). Run scripts/outputs-to-env.ts first.');
  }
  const db = makeDynamoDb({ tableName: cfg.TABLE_NAME, region: cfg.AWS_REGION });
  const cognito = new CognitoIdentityProviderClient({ region: cfg.AWS_REGION });
  const result = await seedWithCognito(
    db,
    cognito,
    cfg.COGNITO_USER_POOL_ID,
    cfg.DEMO_PASSWORD,
    resetDemoData,
  );
  console.log(`[reset-aws] ${cfg.TABLE_NAME} emptied and reseeded with ${result.rows} rows (sample data)`);
  db.destroy();
}

main().catch((err: unknown) => {
  console.error('[reset-aws] failed:', err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
