/**
 * Key and byte rules shared by both storage adapters (disk and S3), so the two
 * cannot drift apart on what a safe key or a real image is.
 */

import { PROOF_MAGIC } from '../../core/proof.js';

/**
 * Keys are paths on disk locally and object keys on S3, so this is a security
 * boundary, not a tidiness check: no absolute paths, no traversal, no
 * backslashes, no empty segments.
 */
const KEY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,399}$/;

export function isSafeKey(key: string): boolean {
  if (!KEY_PATTERN.test(key)) return false;
  if (key.includes('..')) return false;
  if (key.includes('//')) return false;
  if (key.endsWith('/')) return false;
  return true;
}

/** True when the first bytes really are the image type they claim to be. */
export function looksLike(contentType: string, body: Uint8Array): boolean {
  const magic = PROOF_MAGIC[contentType];
  if (!magic) return false;
  if (body.length < magic.length) return false;
  return magic.every((byte, i) => body[i] === byte);
}

/** The longest magic sequence: how many bytes a sniff has to read. */
export const SNIFF_BYTES = Math.max(...Object.values(PROOF_MAGIC).map((m) => m.length));
