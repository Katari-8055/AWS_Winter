/**
 * Phase 6 placeholder, present so the app depends on the interface rather than
 * on the demo implementation.
 *
 * It is deliberately not half-written: a stub that pretended to sign somebody
 * in would be exactly the kind of fake success AGENTS.md rule 1 forbids.
 */

import type { AuthClient, Session } from './AuthClient.js';

export class CognitoAuthClient implements AuthClient {
  readonly kind = 'cognito' as const;

  signIn(): Promise<Session> {
    return Promise.reject(
      new Error('Cognito sign-in arrives in Phase 6. Run the API with APP_ENV=local for now.'),
    );
  }

  restore(): Promise<Session | null> {
    return Promise.resolve(null);
  }

  signOut(): void {
    /* nothing stored yet */
  }
}
