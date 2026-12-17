/**
 * Who should hear about something.
 *
 * Notifications go to USERS, but requests and stock belong to ORGS, so every
 * alert needs this translation. Both lookups are one GSI2 query (see
 * keys.ts:userGsi2) rather than a scan.
 */

import type { Db } from '../ports/db.js';
import * as k from './keys.js';
import { rowToUser } from './rows.js';
import type { Role, User } from './types.js';

/** Every user holding a role. Used for "tell the admins". */
export async function usersWithRole(db: Db, role: Role): Promise<User[]> {
  const rows = await db.queryAll({ index: 'GSI2', pk: k.usersOfRolePartition(role) });
  return rows.map(rowToUser);
}

/** The users of one org, filtered to a role. Used for "tell this shelter". */
export async function usersOfOrg(db: Db, role: Role, orgId: string): Promise<User[]> {
  const rows = await db.queryAll({
    index: 'GSI2',
    pk: k.usersOfRolePartition(role),
    sk: { op: 'beginsWith', value: k.orgUsersPrefix(orgId) },
  });
  return rows.map(rowToUser);
}

/** Ids only, de-duplicated, for handing straight to Notifier.sendMany. */
export function idsOf(users: readonly User[]): string[] {
  return [...new Set(users.map((u) => u.userId))];
}
