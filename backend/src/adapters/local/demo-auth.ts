/**
 * Local demo auth: HS256 JWT with a shared secret.
 *
 * Uses `jose` rather than hand-rolled HMAC because Phase 6 verifies Cognito's
 * RS256 tokens against a JWKS with the same library — one JWT implementation
 * for both adapters, and no bespoke crypto to get wrong.
 *
 * The claims mirror what Cognito will issue: `sub` is the opaque user id,
 * never parsed (AGENTS.md rule 8).
 */

import { SignJWT, jwtVerify, errors as joseErrors } from 'jose';
import {
  NoRoleError,
  type AccountClaims,
  type Auth,
  type Identity,
  type Principal,
  type Role,
} from '../../ports/auth.js';

export const DEMO_ISSUER = 'winterrelief-local';
export const DEMO_AUDIENCE = 'winterrelief';

export class AuthError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AuthError';
  }
}

const ROLES: readonly Role[] = ['volunteer', 'shelter', 'centre', 'admin'];

function isRole(value: unknown): value is Role {
  return typeof value === 'string' && (ROLES as readonly string[]).includes(value);
}

export interface DemoAuthOptions {
  secret: string;
  /** Token lifetime. Long enough that a demo never expires mid-judging. */
  ttlSeconds?: number;
}

export class DemoAuth implements Auth {
  readonly kind = 'demo' as const;
  private readonly key: Uint8Array;
  private readonly ttlSeconds: number;

  constructor(options: DemoAuthOptions) {
    if (options.secret.length < 8) {
      throw new AuthError('Demo JWT secret is too short');
    }
    this.key = new TextEncoder().encode(options.secret);
    this.ttlSeconds = options.ttlSeconds ?? 12 * 60 * 60;
  }

  /**
   * A token for a principal. `account` adds the email and login name a local
   * email-and-password account carries, as Cognito's ID token does.
   */
  async issueDemoToken(principal: Principal, account?: LocalAccountClaims): Promise<string> {
    return this.sign(principal.userId, {
      role: principal.role,
      ...(principal.orgId ? { orgId: principal.orgId } : {}),
      ...(principal.name ? { name: principal.name } : {}),
      ...accountClaims(account),
    });
  }

  /**
   * A token for a local account that has confirmed its email but has no role
   * yet (waiting for an admin). Accepted by `identify`, refused by `verify`
   * with NoRoleError, exactly like a Cognito user in no group.
   */
  async issueIdentityToken(userId: string, account: LocalAccountClaims): Promise<string> {
    return this.sign(userId, accountClaims(account));
  }

  private async sign(subject: string, claims: Record<string, unknown>): Promise<string> {
    return new SignJWT(claims)
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(subject)
      .setIssuer(DEMO_ISSUER)
      .setAudience(DEMO_AUDIENCE)
      .setIssuedAt()
      .setExpirationTime(`${this.ttlSeconds}s`)
      .sign(this.key);
  }

  private async claimsOf(token: string): Promise<Record<string, unknown> & { sub: string }> {
    let payload;
    try {
      // `algorithms` is explicit: without it a token could choose its own
      // algorithm, which is the classic JWT confusion attack.
      ({ payload } = await jwtVerify(token, this.key, {
        issuer: DEMO_ISSUER,
        audience: DEMO_AUDIENCE,
        algorithms: ['HS256'],
      }));
    } catch (err) {
      if (err instanceof joseErrors.JWTExpired) throw new AuthError('Token expired');
      throw new AuthError('Invalid token');
    }
    if (!payload.sub) throw new AuthError('Token has no subject');
    return payload as Record<string, unknown> & { sub: string };
  }

  private static principalOf(claims: Record<string, unknown> & { sub: string }): Principal | undefined {
    const { sub, role, orgId, name } = claims;
    if (!isRole(role)) return undefined;
    return {
      userId: sub,
      role,
      ...(typeof orgId === 'string' ? { orgId } : {}),
      ...(typeof name === 'string' ? { name } : {}),
    };
  }

  async verify(token: string): Promise<Principal> {
    const claims = await this.claimsOf(token);
    if (claims.role !== undefined && !isRole(claims.role)) {
      throw new AuthError('Token has no valid role');
    }
    const principal = DemoAuth.principalOf(claims);
    // Genuine token, no role yet: a signed-up user waiting for approval (403).
    if (!principal) throw new NoRoleError('This account is waiting for an admin to approve it.');
    return principal;
  }

  async identify(token: string): Promise<Identity> {
    const claims = await this.claimsOf(token);
    const principal = DemoAuth.principalOf(claims);
    const email = claims.email_verified === true && typeof claims.email === 'string' ? claims.email : undefined;
    return {
      userId: claims.sub,
      loginName: typeof claims.loginName === 'string' ? claims.loginName : claims.sub,
      ...(email ? { email } : {}),
      ...(principal ? { principal } : {}),
    };
  }
}

/** What a local email-and-password account adds to its token. */
export type LocalAccountClaims = AccountClaims;

function accountClaims(account: LocalAccountClaims | undefined): Record<string, unknown> {
  if (!account) return {};
  return {
    email: account.email,
    // Only ever issued after the emailed code was confirmed.
    email_verified: true,
    loginName: account.loginName,
    ...(account.name ? { name: account.name } : {}),
  };
}

export function makeDemoAuth(options: DemoAuthOptions): DemoAuth {
  return new DemoAuth(options);
}
