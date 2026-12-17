/** The state machine as data: pure checks, no database. */

import { describe, expect, it } from 'vitest';
import {
  assertOwnership,
  assertRole,
  canViewProof,
  isOwner,
  REQUESTABLE_STATUSES,
  ruleFor,
  TRANSITIONS,
  type Actor,
} from '../src/core/transitions.js';
import { DomainError } from '../src/core/errors.js';
import { CLAIM_STATUSES } from '../src/core/types.js';

const FACTS = { centreId: 'centre-north', volunteerId: 'vol-1', shelterId: 'shelter-a' };

const VOL: Actor = { userId: 'vol-1', role: 'volunteer' };
const CENTRE: Actor = { userId: 'c-user', role: 'centre', orgId: 'centre-north' };
const SHELTER: Actor = { userId: 's-user', role: 'shelter', orgId: 'shelter-a' };
const ADMIN: Actor = { userId: 'a', role: 'admin' };

describe('the claim state machine', () => {
  it('has exactly the four transitions AGENTS.md rule 6 describes', () => {
    expect(TRANSITIONS.map((t) => `${t.from}>${t.to}`)).toEqual([
      'CLAIMED>PICKED_UP',
      'PICKED_UP>IN_TRANSIT',
      'IN_TRANSIT>DELIVERED',
      'DELIVERED>CONFIRMED',
    ]);
  });

  it('gives every target exactly one source, which is what makes {status} enough', () => {
    const targets = TRANSITIONS.map((t) => t.to);
    expect(new Set(targets).size).toBe(targets.length);
  });

  it('does not let an actor ask for EXPIRED or TRIMMED', () => {
    expect(ruleFor('EXPIRED')).toBeUndefined();
    expect(ruleFor('TRIMMED')).toBeUndefined();
    expect(ruleFor('CLAIMED')).toBeUndefined();

    const unreachable = CLAIM_STATUSES.filter((s) => !REQUESTABLE_STATUSES.includes(s));
    expect(unreachable.sort()).toEqual(['CLAIMED', 'EXPIRED', 'TRIMMED']);
  });

  it('requires a proof photo for DELIVERED and nothing else', () => {
    expect(TRANSITIONS.filter((t) => t.requiresProof).map((t) => t.to)).toEqual(['DELIVERED']);
  });

  it('checks the role of each leg', () => {
    expect(() => assertRole(ruleFor('PICKED_UP')!, CENTRE)).not.toThrow();
    expect(() => assertRole(ruleFor('PICKED_UP')!, VOL)).toThrow(DomainError);
    expect(() => assertRole(ruleFor('IN_TRANSIT')!, CENTRE)).toThrow(DomainError);
    expect(() => assertRole(ruleFor('CONFIRMED')!, SHELTER)).not.toThrow();
    expect(() => assertRole(ruleFor('CONFIRMED')!, VOL)).toThrow(DomainError);
  });

  it('lets an admin drive any leg, as it does everywhere else in the app', () => {
    for (const rule of TRANSITIONS) {
      expect(() => assertRole(rule, ADMIN)).not.toThrow();
      expect(isOwner(rule, ADMIN, FACTS)).toBe(true);
    }
  });

  it('matches each leg against the right id', () => {
    expect(isOwner(ruleFor('PICKED_UP')!, CENTRE, FACTS)).toBe(true);
    expect(isOwner(ruleFor('PICKED_UP')!, { ...CENTRE, orgId: 'centre-south' }, FACTS)).toBe(false);

    expect(isOwner(ruleFor('IN_TRANSIT')!, VOL, FACTS)).toBe(true);
    expect(isOwner(ruleFor('IN_TRANSIT')!, { ...VOL, userId: 'vol-2' }, FACTS)).toBe(false);

    expect(isOwner(ruleFor('CONFIRMED')!, SHELTER, FACTS)).toBe(true);
    expect(isOwner(ruleFor('CONFIRMED')!, { ...SHELTER, orgId: 'shelter-b' }, FACTS)).toBe(false);
  });

  it('reports a non-owner as missing, not as forbidden (no IDOR)', () => {
    try {
      assertOwnership(ruleFor('IN_TRANSIT')!, { ...VOL, userId: 'vol-2' }, FACTS, 'c-1');
      throw new Error('should have thrown');
    } catch (err) {
      expect(err).toBeInstanceOf(DomainError);
      expect((err as DomainError).code).toBe('CLAIM_NOT_FOUND');
    }
  });

  it('shows the proof to everyone with a stake and no one else', () => {
    expect(canViewProof(VOL, FACTS)).toBe(true);
    expect(canViewProof(CENTRE, FACTS)).toBe(true);
    expect(canViewProof(SHELTER, FACTS)).toBe(true);
    expect(canViewProof(ADMIN, FACTS)).toBe(true);

    expect(canViewProof({ userId: 'vol-9', role: 'volunteer' }, FACTS)).toBe(false);
    expect(canViewProof({ userId: 'x', role: 'centre', orgId: 'centre-south' }, FACTS)).toBe(false);
    expect(canViewProof({ userId: 'y', role: 'shelter', orgId: 'shelter-b' }, FACTS)).toBe(false);
    expect(canViewProof({ userId: 'z', role: 'shelter' }, FACTS)).toBe(false);
  });
});
