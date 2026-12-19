/**
 * Authentication and authorisation (AGENTS.md rule 11).
 *
 * Role, userId and orgId come ONLY from the verified token. Nothing here ever
 * reads an identity from the body or the query string.
 */

import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import fp from 'fastify-plugin';
import { NoRoleError, type Auth, type Identity, type Principal, type Role } from '../../ports/auth.js';
import { DomainError } from '../../core/errors.js';

declare module 'fastify' {
  interface FastifyRequest {
    /** Set by `authenticate`. Absent on unauthenticated routes. */
    principal?: Principal;
    /** Set by `identify`: a genuine token, with or without a role. */
    identity?: Identity;
  }
  interface FastifyInstance {
    authenticate: (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
    /**
     * Like `authenticate`, but accepts a token with no role yet: a person who
     * signed up and is waiting for an admin. ONLY the registration routes use it.
     */
    identify: (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
  }
}

function bearerToken(request: FastifyRequest): string | undefined {
  const header = request.headers.authorization;
  if (!header) return undefined;
  const [scheme, token] = header.split(' ');
  if (!scheme || scheme.toLowerCase() !== 'bearer' || !token) return undefined;
  return token;
}

export const authPlugin = fp(async function authPlugin(
  app: FastifyInstance,
  opts: { auth: Auth },
): Promise<void> {
  app.decorateRequest('principal', undefined);
  app.decorateRequest('identity', undefined);

  app.decorate('identify', async function identify(request, reply) {
    const token = bearerToken(request);
    if (!token) {
      await reply.code(401).send({ error: 'UNAUTHENTICATED', message: 'Missing bearer token.' });
      return;
    }
    try {
      request.identity = await opts.auth.identify(token);
      if (request.identity.principal) request.principal = request.identity.principal;
    } catch {
      await reply
        .code(401)
        .send({ error: 'UNAUTHENTICATED', message: 'Invalid or expired token.' });
    }
  });

  app.decorate('authenticate', async function authenticate(request, reply) {
    const token = bearerToken(request);
    if (!token) {
      await reply.code(401).send({ error: 'UNAUTHENTICATED', message: 'Missing bearer token.' });
      return;
    }
    try {
      request.principal = await opts.auth.verify(token);
    } catch (err) {
      // A genuine token with no single role is about the caller: 403, not 401,
      // or the client would loop through sign-in forever (Phase 8, Cognito).
      if (err instanceof NoRoleError) {
        await reply.code(403).send({ error: 'NO_ROLE', message: err.message });
        return;
      }
      await reply
        .code(401)
        .send({ error: 'UNAUTHENTICATED', message: 'Invalid or expired token.' });
    }
  });
});

/** Returns the identity, or throws if the route forgot `identify`. */
export function identityOf(request: FastifyRequest): Identity {
  if (!request.identity) {
    throw new Error('Route is missing the identify preHandler');
  }
  return request.identity;
}

/** Returns the principal, or throws if the route forgot `authenticate`. */
export function principalOf(request: FastifyRequest): Principal {
  if (!request.principal) {
    throw new Error('Route is missing the authenticate preHandler');
  }
  return request.principal;
}

/** preHandler factory: 403 unless the caller holds one of these roles. */
export function requireRole(...roles: Role[]) {
  return async function roleGuard(request: FastifyRequest, reply: FastifyReply): Promise<void> {
    const principal = request.principal;
    if (!principal) {
      await reply.code(401).send({ error: 'UNAUTHENTICATED', message: 'Missing bearer token.' });
      return;
    }
    if (!roles.includes(principal.role)) {
      await reply.code(403).send({
        error: 'FORBIDDEN',
        message: `This action requires one of: ${roles.join(', ')}.`,
      });
    }
  };
}

/**
 * Ownership check (no IDOR). Admins pass; everyone else must belong to the org
 * they are acting on.
 */
export function assertOwnOrg(principal: Principal, orgId: string): void {
  if (principal.role === 'admin') return;
  if (principal.orgId !== orgId) {
    const err = new Error('You can only act on your own organisation.');
    err.name = 'ForbiddenError';
    throw err;
  }
}

/** The org the caller acts for, or undefined for roles that have none. */
export function requireOwnOrgId(principal: Principal): string {
  if (!principal.orgId) {
    const err = new Error('This account is not linked to an organisation.');
    err.name = 'ForbiddenError';
    throw err;
  }
  return principal.orgId;
}

/**
 * Ownership of an org the caller NAMED by id (docs/AUTH_MATRIX.md).
 *
 * Another org's resource answers 404, never 403: "that exists but is not yours"
 * is itself the leak (AGENTS.md rule 11). Another org and a non-existent one get
 * the identical answer. Admins pass. Wrong ROLE is still 403, via requireRole,
 * because that is about the actor and reveals nothing about the row.
 */
// No details echoed: the body for another org and a missing one is byte-identical.
export function assertOwnNamedOrg(
  principal: Principal,
  orgId: string,
  kind: 'centre' | 'shelter',
): void {
  if (principal.role === 'admin') return;
  if (principal.orgId !== orgId) {
    throw kind === 'centre'
      ? new DomainError('CENTRE_NOT_FOUND', 'No such centre.')
      : new DomainError('SHELTER_NOT_FOUND', 'No such shelter.');
  }
}
