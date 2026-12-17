/** Pure proof-key rules. No fs, no storage: this is all string reasoning. */

import { describe, expect, it } from 'vitest';
import {
  assertProofContentType,
  assertProofSize,
  buildProofKey,
  claimIdOfProofKey,
  isProofContentType,
  isProofKeyForClaim,
  MAX_PROOF_BYTES,
} from '../src/core/proof.js';
import { DomainError } from '../src/core/errors.js';

describe('proof keys', () => {
  it('builds proofs/<claimId>/<id>.<ext>', () => {
    expect(buildProofKey('c-1', '01JABCDEF', 'image/jpeg')).toBe('proofs/c-1/01JABCDEF.jpg');
    expect(buildProofKey('c-1', '01JABCDEF', 'image/png')).toBe('proofs/c-1/01JABCDEF.png');
  });

  it('refuses to build a key for a type we do not accept', () => {
    expect(() => buildProofKey('c-1', 'x', 'application/pdf')).toThrow(DomainError);
    expect(() => buildProofKey('c-1', 'x', 'image/gif')).toThrow(DomainError);
    expect(() => buildProofKey('c-1', 'x', 'image/jpeg; charset=utf-8')).toThrow(DomainError);
  });

  it('accepts only jpeg and png', () => {
    expect(isProofContentType('image/jpeg')).toBe(true);
    expect(isProofContentType('image/png')).toBe(true);
    expect(isProofContentType('image/webp')).toBe(false);
    expect(assertProofContentType('image/png')).toBe('png');
  });

  it('matches a key to its own claim and nothing else', () => {
    const key = buildProofKey('c-1', 'abc', 'image/jpeg');
    expect(isProofKeyForClaim(key, 'c-1')).toBe(true);
    expect(isProofKeyForClaim(key, 'c-2')).toBe(false);
    // A prefix of another claim id must not pass.
    expect(isProofKeyForClaim('proofs/c-10/abc.jpg', 'c-1')).toBe(false);
  });

  it('refuses traversal and nesting inside a key', () => {
    for (const bad of [
      'proofs/c-1/../c-2/abc.jpg',
      'proofs/c-1/sub/abc.jpg',
      'proofs/c-1/abc.exe',
      'proofs/c-1/',
      'proofs/c-1/abc',
      '/proofs/c-1/abc.jpg',
      'uploads/c-1/abc.jpg',
    ]) {
      expect(isProofKeyForClaim(bad, 'c-1'), bad).toBe(false);
    }
  });

  it('reads the claim id back out of a valid key only', () => {
    expect(claimIdOfProofKey('proofs/c-7/abc.png')).toBe('c-7');
    expect(claimIdOfProofKey('proofs/c-7/abc.gif')).toBeUndefined();
    expect(claimIdOfProofKey('elsewhere/c-7/abc.png')).toBeUndefined();
    expect(claimIdOfProofKey('proofs/abc.png')).toBeUndefined();
  });

  it('enforces the 5 MB cap and rejects an empty file', () => {
    expect(() => assertProofSize(1)).not.toThrow();
    expect(() => assertProofSize(MAX_PROOF_BYTES)).not.toThrow();
    expect(() => assertProofSize(MAX_PROOF_BYTES + 1)).toThrow(DomainError);
    expect(() => assertProofSize(0)).toThrow(DomainError);
    expect(MAX_PROOF_BYTES).toBe(5 * 1024 * 1024);
  });
});

describe('wording', () => {
  it('pluralises item names without producing "sockss"', async () => {
    const { countOf, plural } = await import('../src/core/text.js');
    expect(countOf(30, 'blanket')).toBe('30 blankets');
    expect(countOf(1, 'blanket')).toBe('1 blanket');
    expect(countOf(0, 'blanket')).toBe('0 blankets');
    expect(countOf(12, 'socks')).toBe('12 socks');
    expect(countOf(1, 'socks')).toBe('1 socks');
    expect(countOf(3, 'jacket (l)')).toBe('3 jacket (l)s');
    expect(plural(2, 'sweater (m)')).toBe('sweater (m)s');
  });
});
