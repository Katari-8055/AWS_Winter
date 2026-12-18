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
import type { Auth, Principal, Role } from '../../ports/auth.js';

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

  async issueDemoToken(principal: Principal): Promise<string> {
    const jwt = new SignJWT({
      role: principal.role,
      ...(principal.orgId ? { orgId: principal.orgId } : {}),
      ...(principal.name ? { name: principal.name } : {}),
    })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(principal.userId)
      .setIssuer(DEMO_ISSUER)
      .setAudience(DEMO_AUDIENCE)
      .setIssuedAt()
      .setExpirationTime(`${this.ttlSeconds}s`);

    return jwt.sign(this.key);
  }

  async verify(token: string): Promise<Principal> {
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

    const { sub, role, orgId, name } = payload as {
      sub?: string;
      role?: unknown;
      orgId?: unknown;
      name?: unknown;
    };

    if (!sub) throw new AuthError('Token has no subject');
    if (!isRole(role)) throw new AuthError('Token has no valid role');

    return {
      userId: sub,
      role,
      ...(typeof orgId === 'string' ? { orgId } : {}),
      ...(typeof name === 'string' ? { name } : {}),
    };
  }
}

export function makeDemoAuth(options: DemoAuthOptions): DemoAuth {
  return new DemoAuth(options);
}
