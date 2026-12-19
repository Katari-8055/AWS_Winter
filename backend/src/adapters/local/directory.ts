/**
 * Local directory: nothing to write.
 *
 * Locally a token is minted from the USER row at sign-in (POST /auth/local/login),
 * and approval writes that row, so the next sign-in already carries the role.
 * The adapter only remembers what it was asked, so tests can see the grant.
 */

import type { Directory, RoleGrant } from '../../ports/directory.js';

export class LocalDirectory implements Directory {
  readonly grants: RoleGrant[] = [];

  async grantRole(grant: RoleGrant): Promise<void> {
    this.grants.push({ ...grant });
  }
}

export function makeLocalDirectory(): LocalDirectory {
  return new LocalDirectory();
}
