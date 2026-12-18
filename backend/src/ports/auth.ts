import type { Role } from '../core/types.js';

/** Re-exported so adapters can depend on the port alone. Defined once, in the domain. */
export type { Role };

/**
 * The verified caller. Role, userId and orgId come from the token only,
 * never from a request body (AGENTS.md rule 11).
 *
 * userId is an opaque string: never parse it. Cognito issues a UUID `sub`.
 */
export interface Principal {
  userId: string;
  role: Role;
  orgId?: string;
  name?: string;
}

export interface Auth {
  /**
   * Which family of verifier this is. `demo` (HS256, shared secret) is local
   * only: composeAuth and buildApp both refuse it when APP_ENV=aws.
   */
  readonly kind: 'demo' | 'external';
  /** Returns the principal, or throws if the token is missing/invalid/expired. */
  verify(token: string): Promise<Principal>;
  /** Local demo login only; the AWS adapter rejects this. */
  issueDemoToken?(principal: Principal): Promise<string>;
}

/**
 * The token is genuine, but it does not name exactly one role (a Cognito user
 * in no role group, or in two). That is about the caller, not the credential:
 * the HTTP layer answers 403, not 401, so the user is not sent round a sign-in
 * loop that can never succeed.
 */
export class NoRoleError extends Error {
  constructor(message = 'This account has no role. Ask an admin to add it to one group.') {
    super(message);
    this.name = 'NoRoleError';
  }
}
