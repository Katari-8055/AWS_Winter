/**
 * The Db port contract against REAL DynamoDB (AGENTS.md rule 7, Phase 8).
 *
 * Skipped unless RUN_AWS_TESTS=1. It never touches the deployed table: the
 * contract ends with deleteAll(), so it creates its own throwaway table
 * (on-demand, same key schema and GSIs) and deletes it afterwards. Needs AWS
 * credentials that may create and delete a DynamoDB table in AWS_REGION.
 *
 *   RUN_AWS_TESTS=1 AWS_REGION=ap-southeast-2 npx vitest run test/db-aws.test.ts
 */

import { randomBytes } from 'node:crypto';
import { describe, it } from 'vitest';
import { DynamoDb } from '../src/adapters/shared/db.js';
import { describeDbContract } from './db-contract.js';

const RUN = process.env.RUN_AWS_TESTS === '1';
// Phase 9: no fallback region. The project account's SCP allows only its home
// region, so a silent default would fail (or, worse, write somewhere else).
const REGION = process.env.AWS_REGION ?? '';
if (RUN && !REGION) throw new Error('RUN_AWS_TESTS=1 needs AWS_REGION (e.g. ap-southeast-2).');

if (RUN) {
  describeDbContract('AWS DynamoDB (throwaway table)', async () => {
    // No endpoint and no credentials: the SDK's default chain, as in the Lambda.
    const db = new DynamoDb({
      tableName: `winterrelief-contract-${randomBytes(4).toString('hex')}`,
      region: REGION,
    });
    await db.ensureTable();
    return {
      db,
      cleanup: async () => {
        await db.dropTable();
        db.destroy();
      },
    };
  });
} else {
  describe.skip('Db port contract: AWS DynamoDB (set RUN_AWS_TESTS=1)', () => {
    it('skipped by default', () => undefined);
  });
}
