import type { Role } from '../core/types.js';

export interface RoleGrant {
  /** Opaque user id (Cognito `sub`). */
  userId: string;
  /** The provider's username for the account (Cognito `cognito:username`). */
  loginName: string;
  role: Role;
  /** The centre or shelter the user acts for. Volunteers have none. */
  orgId?: string;
}

/**
 * The identity provider's user directory: where a user's role and org live,
 * so that the NEXT token they get carries them (AGENTS.md rule 11: role and
 * orgId come only from the verified token).
 *
 *   local  tokens are minted from the USER row at sign-in, so there is nothing
 *          to write: the adapter records the grant and returns.
 *   aws    Cognito: add the user to the role's group, set custom:orgId.
 *
 * Must be idempotent: an approval that failed half-way is retried by calling
 * it again with the same grant.
 */
export interface Directory {
  grantRole(grant: RoleGrant): Promise<void>;
}
