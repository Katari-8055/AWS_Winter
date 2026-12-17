/**
 * Looking an organisation up by id.
 *
 * The task board, claims and requests carry org NAMES but not their verified
 * flag - only `GET /orgs` has that. Rather than widen four backend payloads,
 * the frontend caches the org list once and resolves the flag here.
 */

import type { Org } from '../api/types.js';

export interface OrgIndex {
  byId: Map<string, Org>;
  isVerified: (orgId: string | undefined) => boolean;
  nameOf: (orgId: string | undefined, fallback?: string) => string;
}

export function indexOrgs(orgs: readonly Org[] | undefined): OrgIndex {
  const byId = new Map((orgs ?? []).map((o) => [o.orgId, o] as const));
  return {
    byId,
    isVerified: (orgId) => (orgId ? (byId.get(orgId)?.verified ?? false) : false),
    nameOf: (orgId, fallback = '') => (orgId ? (byId.get(orgId)?.name ?? fallback) : fallback),
  };
}
