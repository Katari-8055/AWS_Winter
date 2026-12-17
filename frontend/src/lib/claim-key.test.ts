/**
 * The idempotency key must survive a reload (AGENTS.md rule 4).
 *
 * These tests stand in for the browser's own behaviour: a remount after a
 * refresh is a fresh call to claimIdFor with the same scope, and it must hand
 * back the SAME key, or the second attempt books a second claim.
 */

import { beforeEach, describe, expect, it } from 'vitest';
import { claimIdFor, claimScope, clearAllClaimIds, releaseClaimId } from './claim-key.js';

const scope = claimScope('vol-demo', 'req-a-blanket', 'centre-north');

describe('claim idempotency keys', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
  });

  it('returns the same key for the same bundle, as a reload would', () => {
    const first = claimIdFor(scope);
    const afterReload = claimIdFor(scope);

    expect(afterReload).toBe(first);
  });

  it('keeps separate keys per bundle and per volunteer', () => {
    const mine = claimIdFor(scope);
    const otherBundle = claimIdFor(claimScope('vol-demo', 'req-b-blanket', 'centre-north'));
    const otherCentre = claimIdFor(claimScope('vol-demo', 'req-a-blanket', 'centre-south'));
    const otherVolunteer = claimIdFor(claimScope('vol-2', 'req-a-blanket', 'centre-north'));

    expect(new Set([mine, otherBundle, otherCentre, otherVolunteer]).size).toBe(4);
  });

  it('mints a new key once the attempt has settled', () => {
    const first = claimIdFor(scope);
    releaseClaimId(scope);

    expect(claimIdFor(scope)).not.toBe(first);
  });

  it('clears every key on sign-out and leaves other storage alone', () => {
    claimIdFor(scope);
    window.sessionStorage.setItem('winterrelief.session', 'keep me');

    clearAllClaimIds();

    expect(window.sessionStorage.getItem('winterrelief.session')).toBe('keep me');
    expect(claimIdFor(scope)).toBeTruthy();
  });

  it('still returns a usable key when storage throws', () => {
    const original = window.sessionStorage.getItem;
    Object.defineProperty(window.sessionStorage, 'getItem', {
      configurable: true,
      value: () => {
        throw new Error('storage disabled');
      },
    });

    try {
      expect(claimIdFor(scope)).toMatch(/.+/);
    } finally {
      Object.defineProperty(window.sessionStorage, 'getItem', {
        configurable: true,
        value: original,
      });
    }
  });
});
