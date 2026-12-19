/**
 * Cognito ID-token verification, inside the app (Phase 8, S11).
 *
 * API Gateway's JWT authorizer already rejects bad tokens at the edge; this is
 * the second check, and the one that reads the claims the app needs:
 *
 *   userId = sub                 opaque, never parsed (AGENTS.md rule 8)
 *   role   = cognito:groups      exactly ONE of volunteer|shelter|centre|admin
 *   orgId  = custom:orgId        set by an admin, not editable by the user
 *
 * ID tokens, not access tokens: Cognito puts custom attributes in the ID token
 * only. The verifier checks signature (RS256, the pool's JWKS), issuer, audience
 * (the app client), token_use and expiry.
 */

import { CognitoJwtVerifier } from 'aws-jwt-verify';
import type { Jwks } from 'aws-jwt-verify/jwk';
import { NoRoleError, type Auth, type Identity, type Principal, type Role } from '../../ports/auth.js';

export const ROLE_GROUPS: readonly Role[] = ['volunteer', 'shelter', 'centre', 'admin'];

export interface CognitoAuthOptions {
  userPoolId: string;
  clientId: string;
  /**
   * Tests only: a JWKS to use instead of fetching the pool's. Production leaves
   * this out and the verifier fetches (and caches) the real one.
   */
  jwks?: { keys: unknown[] };
}

export class CognitoAuth implements Auth {
  readonly kind = 'external' as const;
  private readonly verifier;

  constructor(opts: CognitoAuthOptions) {
    this.verifier = CognitoJwtVerifier.create({
      userPoolId: opts.userPoolId,
      clientId: opts.clientId,
      tokenUse: 'id',
    });
    if (opts.jwks) this.verifier.cacheJwks(opts.jwks as Jwks);
  }

  async verify(token: string): Promise<Principal> {
    // Throws on a bad signature, issuer, audience, token_use or expiry: a 401.
    const payload = await this.verifier.verify(token);
    const roles = rolesOf(payload);
    if (roles.length !== 1) {
      // Genuine token, no single role: a 403 about the caller.
      throw new NoRoleError(
        roles.length === 0
          ? 'This account is waiting for an admin to approve it.'
          : 'This account is in more than one role group. Ask an admin to fix it.',
      );
    }
    return principalOf(payload, roles[0]!);
  }

  /**
   * The same checks as `verify`, without demanding a group: a user who signed
   * up and confirmed their email, still waiting for an admin, gets an Identity.
   */
  async identify(token: string): Promise<Identity> {
    const payload = await this.verifier.verify(token);
    const roles = rolesOf(payload);
    const username = payload['cognito:username'];
    const email =
      payload.email_verified === true && typeof payload.email === 'string'
        ? payload.email
        : undefined;
    return {
      userId: payload.sub,
      loginName: typeof username === 'string' && username.length > 0 ? username : payload.sub,
      ...(email ? { email } : {}),
      ...(roles.length === 1 ? { principal: principalOf(payload, roles[0]!) } : {}),
    };
  }
}

type IdPayload = Record<string, unknown> & { sub: string };

function rolesOf(payload: IdPayload): Role[] {
  const groups = payload['cognito:groups'];
  const list = Array.isArray(groups) ? groups : [];
  return ROLE_GROUPS.filter((r) => list.includes(r));
}

function principalOf(payload: IdPayload, role: Role): Principal {
  const orgId = payload['custom:orgId'];
  return {
    userId: payload.sub,
    role,
    ...(typeof orgId === 'string' && orgId.length > 0 ? { orgId } : {}),
  };
}

export function makeCognitoAuth(opts: CognitoAuthOptions): CognitoAuth {
  return new CognitoAuth(opts);
}
