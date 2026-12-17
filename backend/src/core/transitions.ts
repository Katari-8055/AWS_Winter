/**
 * The claim state machine as data (AGENTS.md rule 6).
 *
 *   CLAIMED > PICKED_UP (centre) > IN_TRANSIT (volunteer)
 *           > DELIVERED + proof (volunteer) > CONFIRMED (shelter)
 *
 * plus EXPIRED (only from CLAIMED, by the job) and TRIMMED (qty reduced to 0),
 * neither of which is reachable through this table: they are not something an
 * actor asks for.
 *
 * Pure. Every rule here is a comparison on data the caller has already loaded,
 * so the HTTP layer and the core transaction cannot disagree about who may do what.
 */

import { DomainError } from './errors.js';
import type { ClaimStatus, Role } from './types.js';

/** Whose id must match, and against which field. */
export type OwnerKind =
  /** principal.orgId === claim.centreId */
  | 'centre'
  /** principal.userId === claim.volunteerId */
  | 'volunteer'
  /** principal.orgId === request.shelterId */
  | 'shelter';

export interface TransitionRule {
  from: ClaimStatus;
  to: ClaimStatus;
  role: Role;
  owner: OwnerKind;
  /** DELIVERED cannot happen without a photo. */
  requiresProof: boolean;
}

/** The only transitions an actor can ask for. Order is the lifecycle order. */
export const TRANSITIONS: readonly TransitionRule[] = [
  { from: 'CLAIMED', to: 'PICKED_UP', role: 'centre', owner: 'centre', requiresProof: false },
  {
    from: 'PICKED_UP',
    to: 'IN_TRANSIT',
    role: 'volunteer',
    owner: 'volunteer',
    requiresProof: false,
  },
  {
    from: 'IN_TRANSIT',
    to: 'DELIVERED',
    role: 'volunteer',
    owner: 'volunteer',
    requiresProof: true,
  },
  { from: 'DELIVERED', to: 'CONFIRMED', role: 'shelter', owner: 'shelter', requiresProof: false },
];

/** Targets a client may ask for. Anything else is rejected by the schema. */
export const REQUESTABLE_STATUSES: readonly ClaimStatus[] = TRANSITIONS.map((t) => t.to);

/**
 * Each target has exactly ONE source, which is what makes `{ status }` a complete
 * instruction: the client never has to say where it is coming from.
 */
export function ruleFor(to: ClaimStatus): TransitionRule | undefined {
  return TRANSITIONS.find((t) => t.to === to);
}

export interface Actor {
  userId: string;
  role: Role;
  orgId?: string;
}

/** What the rule needs to check ownership. Loaded by the caller. */
export interface OwnershipFacts {
  centreId: string;
  volunteerId: string;
  shelterId: string;
}

/**
 * Role check. Admin may drive any transition: it is the break-glass account and
 * `assertOwnOrg` already treats it that way everywhere else.
 */
export function assertRole(rule: TransitionRule, actor: Actor): void {
  if (actor.role === 'admin') return;
  if (actor.role !== rule.role) {
    throw new DomainError(
      'FORBIDDEN',
      `Only the ${rule.role} can mark a claim ${rule.to.toLowerCase().replace('_', ' ')}.`,
      { requiredRole: rule.role, actualRole: actor.role },
    );
  }
}

/** True when this actor owns the claim for the purposes of this rule. */
export function isOwner(rule: TransitionRule, actor: Actor, facts: OwnershipFacts): boolean {
  if (actor.role === 'admin') return true;
  switch (rule.owner) {
    case 'centre':
      return actor.orgId === facts.centreId;
    case 'volunteer':
      return actor.userId === facts.volunteerId;
    case 'shelter':
      return actor.orgId === facts.shelterId;
  }
}

/**
 * Not the owner is a 404, not a 403: telling a stranger "that exists but is not
 * yours" is itself a leak (AGENTS.md rule 11, no IDOR).
 */
export function assertOwnership(
  rule: TransitionRule,
  actor: Actor,
  facts: OwnershipFacts,
  claimId: string,
): void {
  if (!isOwner(rule, actor, facts)) {
    throw new DomainError('CLAIM_NOT_FOUND', 'No such claim.', { claimId });
  }
}

/** Anyone with a legitimate interest in a claim's proof photo. */
export function canViewProof(actor: Actor, facts: OwnershipFacts): boolean {
  if (actor.role === 'admin') return true;
  if (actor.role === 'volunteer') return actor.userId === facts.volunteerId;
  if (actor.role === 'centre') return actor.orgId === facts.centreId;
  if (actor.role === 'shelter') return actor.orgId === facts.shelterId;
  return false;
}
