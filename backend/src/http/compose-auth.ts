/**
 * Picks the token verifier for this environment (pre-flight BLOCKER 1).
 *
 * The demo verifier checks HS256 tokens against a shared secret whose local
 * default is published in this repo. It exists for local development only:
 *
 *   local -> DemoAuth, with a warning if the secret is still the default.
 *   aws   -> the external verifier the AWS composition passes in (Cognito, in
 *            Phase 8). Without one, startup FAILS rather than falling back.
 *
 * buildApp repeats the aws check, so a future composition root cannot bring the
 * demo verifier back by accident.
 */

import { DEFAULT_DEMO_JWT_SECRET, type Config } from '../config.js';
import type { Auth } from '../ports/auth.js';
import { makeDemoAuth } from '../adapters/local/demo-auth.js';

export interface ComposeAuthOptions {
  /** Where the local default-secret warning goes. */
  warn: (message: string) => void;
  /** The external (Cognito) verifier. Required when APP_ENV=aws. */
  aws?: Auth;
}

export function composeAuth(cfg: Config, opts: ComposeAuthOptions): Auth {
  if (cfg.APP_ENV === 'local') {
    if (cfg.DEMO_JWT_SECRET === DEFAULT_DEMO_JWT_SECRET) {
      opts.warn(
        '[auth] DEMO_JWT_SECRET is the published local default. Fine for local development; ' +
          'never deploy with it (startup refuses it when APP_ENV is not local).',
      );
    }
    return makeDemoAuth({ secret: cfg.DEMO_JWT_SECRET });
  }

  if (!opts.aws) {
    throw new Error(
      'APP_ENV=aws needs an external token verifier (the Cognito adapter, Phase 8). ' +
        'Refusing to start rather than fall back to demo tokens.',
    );
  }
  if (opts.aws.kind === 'demo') {
    throw new Error('The demo token verifier must never be used when APP_ENV=aws.');
  }
  return opts.aws;
}
