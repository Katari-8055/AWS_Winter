/** Runs the shared Db contract against the DynamoDB Local adapter. Phase 6 reruns it on AWS. */

import { describeDbContract } from './db-contract.js';
import { makeTestDb } from './helpers.js';

describeDbContract('DynamoDB Local adapter', async () => {
  const { db, cleanup } = await makeTestDb('contract');
  return { db, cleanup };
});
