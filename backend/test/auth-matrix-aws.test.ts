/**
 * Phase 8: docs/AUTH_MATRIX.md, unchanged, on APP_ENV=aws.
 *
 * Every row x caller is fired at an app built with env 'aws' whose verifier is
 * the real Cognito adapter (aws-jwt-verify), on RS256 ID tokens shaped exactly
 * like Cognito's: role from cognito:groups, org from custom:orgId. The statuses
 * must match the matrix cell for cell. The local-only rows are not fired.
 */

import { describeAuthMatrix } from './auth-matrix-suite.js';

describeAuthMatrix('aws');
