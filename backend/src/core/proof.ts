/**
 * Proof photo rules. Pure: no fs, no fetch, no Storage call.
 *
 * A proof key is `proofs/<claimId>/<ulid>.<ext>`. The claimId is IN the key, so a
 * volunteer cannot attach a photo they had issued for a different claim: the
 * prefix check is a string comparison, not a database lookup.
 */

import { DomainError } from './errors.js';
import { isSafeId } from './schemas.js';

/** AGENTS.md / Phase 3 spec: proof photos are capped at 5 MB. */
export const MAX_PROOF_BYTES = 5 * 1024 * 1024;

/** The only content types a phone camera upload may declare. */
export const PROOF_CONTENT_TYPES: Readonly<Record<string, string>> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
};

export const PROOF_ROOT = 'proofs';

/**
 * Magic bytes, checked at upload time. `head()` can only report the content type
 * the object was STORED with, so without this a client could declare image/jpeg
 * and upload anything at all.
 */
export const PROOF_MAGIC: Readonly<Record<string, readonly number[]>> = {
  'image/jpeg': [0xff, 0xd8, 0xff],
  'image/png': [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
};

export function isProofContentType(contentType: string): boolean {
  return Object.prototype.hasOwnProperty.call(PROOF_CONTENT_TYPES, contentType);
}

/** Throws INVALID_INPUT rather than returning false: callers always want the 400. */
export function assertProofContentType(contentType: string): string {
  const ext = PROOF_CONTENT_TYPES[contentType];
  if (!ext) {
    throw new DomainError('INVALID_INPUT', 'A proof photo must be a JPEG or a PNG.', {
      contentType,
      allowed: Object.keys(PROOF_CONTENT_TYPES),
    });
  }
  return ext;
}

export function proofPrefix(claimId: string): string {
  return `${PROOF_ROOT}/${claimId}/`;
}

/**
 * Defence in depth. The route validates the claimId with zod, but this module
 * builds a PATH out of it, so it checks for itself rather than trusting that
 * every future caller validated first.
 */
function assertSafeClaimId(claimId: string): string {
  if (!isSafeId(claimId)) {
    throw new DomainError('INVALID_INPUT', 'That is not a valid claim id.', { claimId });
  }
  return claimId;
}

export function buildProofKey(claimId: string, id: string, contentType: string): string {
  assertSafeClaimId(claimId);
  const ext = assertProofContentType(contentType);
  return `${proofPrefix(claimId)}${id}.${ext}`;
}

/** True only for a key this exact claim could have been issued. */
export function isProofKeyForClaim(key: string, claimId: string): boolean {
  if (!isSafeId(claimId)) return false;
  const prefix = proofPrefix(claimId);
  if (!key.startsWith(prefix)) return false;
  const rest = key.slice(prefix.length);
  // One path segment, a plain name plus extension. No traversal, no nesting.
  return /^[A-Za-z0-9_-]+\.(jpg|png)$/.test(rest);
}

/** The claimId a proof key belongs to, or undefined if it is not a proof key. */
export function claimIdOfProofKey(key: string): string | undefined {
  const parts = key.split('/');
  if (parts.length !== 3 || parts[0] !== PROOF_ROOT) return undefined;
  const claimId = parts[1];
  if (!claimId) return undefined;
  return isProofKeyForClaim(key, claimId) ? claimId : undefined;
}

/** Bytes check, shared by the upload route and the DELIVERED transition. */
export function assertProofSize(size: number): void {
  if (size <= 0) {
    throw new DomainError('PROOF_INVALID', 'The proof photo is empty.', { size });
  }
  if (size > MAX_PROOF_BYTES) {
    throw new DomainError(
      'PROOF_INVALID',
      `The proof photo is larger than ${Math.floor(MAX_PROOF_BYTES / (1024 * 1024))} MB.`,
      { size, maxBytes: MAX_PROOF_BYTES },
    );
  }
}
