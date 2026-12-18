/**
 * docs/AUTH_MATRIX.md, enforced on APP_ENV=local (DynamoDB Local, demo tokens).
 * The suite lives in auth-matrix-suite.ts so the same probes also run on
 * APP_ENV=aws with Cognito tokens (auth-matrix-aws.test.ts).
 */

import { describeAuthMatrix } from './auth-matrix-suite.js';

describeAuthMatrix('local');
