/**
 * Seeds the DEPLOYED stack: 5 demo Cognito users, then the sample data with
 * their `sub`s as user ids. Run with your own AWS credentials:
 *
 *   npm run seed:aws          (tsx --env-file=.env.aws scripts/seed-aws.ts)
 *
 * Idempotent: existing users keep their sub; rows have deterministic keys.
 * REFUSES if the table already holds any claim (pre-flight S1: re-seeding
 * under live claims breaks rule 8). Use `npm run reset:aws -- --yes` then.
 * The password comes from DEMO_PASSWORD in .env.aws and is never printed.
 */

import { CognitoIdentityProviderClient } from '@aws-sdk/client-cognito-identity-provider';
import { loadSeedConfig } from '../backend/src/config.js';
import { makeDynamoDb } from '../backend/src/adapters/shared/db.js';
import { seedDemoData } from '../backend/src/core/seed.js';
import { findAnyClaim, seedWithCognito } from './lib/aws-ops.js';

async function main(): Promise<void> {
  const cfg = loadSeedConfig();
  if (cfg.APP_ENV !== 'aws' || !cfg.COGNITO_USER_POOL_ID) {
    throw new Error('seed-aws needs .env.aws (APP_ENV=aws). Run scripts/outputs-to-env.ts first.');
  }
  const db = makeDynamoDb({ tableName: cfg.TABLE_NAME, region: cfg.AWS_REGION });

  const claim = await findAnyClaim(db);
  if (claim) {
    console.error(
      `[seed-aws] REFUSED: table ${cfg.TABLE_NAME} already holds claims (e.g. ${claim}).\n` +
        '           Seeding over live claims resets stock and request counters under them\n' +
        '           and breaks the remaining-quantity invariant (docs/BUGS.md S1).\n' +
        '           Use the reset instead, which empties the table first:\n' +
        '             npm run reset:aws -- --yes',
    );
    db.destroy();
    process.exitCode = 2;
    return;
  }

  const cognito = new CognitoIdentityProviderClient({ region: cfg.AWS_REGION });
  const result = await seedWithCognito(
    db,
    cognito,
    cfg.COGNITO_USER_POOL_ID,
    cfg.DEMO_PASSWORD,
    seedDemoData,
  );

  console.log(`[seed-aws] wrote ${result.rows} rows to ${cfg.TABLE_NAME} (all sample data)`);
  console.log(
    `[seed-aws] demo users: ${Object.keys(result.subs).length} ready` +
      (result.created.length > 0 ? `, created ${result.created.join(', ')}` : ', none new'),
  );
  console.log('[seed-aws] password: the DEMO_PASSWORD in .env.aws (not printed)');
  db.destroy();
}

main().catch((err: unknown) => {
  console.error('[seed-aws] failed:', err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
