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

/**
 * Who a genuine token belongs to, whether or not it carries a role yet.
 *
 * A person who signed up and confirmed their email holds a real token but no
 * role until an admin approves them. Only the registration routes accept an
 * Identity; every other route still needs a Principal (exactly one role).
 */
export interface Identity {
  userId: string;
  /** The provider's username for this account (Cognito `cognito:username`). */
  loginName: string;
  /** Present when the provider verified it. */
  email?: string;
  /** Set when the token carries exactly one valid role. */
  principal?: Principal;
}

/** The email and login name a local account's token carries (as Cognito's does). */
export interface AccountClaims {
  email: string;
  loginName: string;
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
  /**
   * Checks the token exactly as `verify` does (signature, issuer, audience,
   * expiry) but does not demand a role. Throws only for a bad token.
   */
  identify(token: string): Promise<Identity>;
  /**
   * Local only; the AWS adapter has none. `account` adds the email and login
   * name of a local email-and-password account.
   */
  issueDemoToken?(principal: Principal, account?: AccountClaims): Promise<string>;
  /** Local only: a token for a confirmed account that has no role yet. */
  issueIdentityToken?(userId: string, account: AccountClaims): Promise<string>;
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
