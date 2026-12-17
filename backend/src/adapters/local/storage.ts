/**
 * Local proof-photo storage: files on disk, HMAC-signed URLs.
 *
 * The point is that the BROWSER CODE IS THE SAME as it will be with S3. The
 * client asks for an upload URL, PUTs the bytes straight at it with no auth
 * header, and later GETs a time-limited download URL. Swapping in the S3
 * adapter in Phase 6 changes nothing above this line.
 *
 * The signature covers method + key + expiry + content type, so a URL issued for
 * one key cannot be replayed against another, and an upload cannot change its
 * declared type after the fact.
 */

import { createHmac, timingSafeEqual } from 'node:crypto';
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';
import type { Clock } from '../../ports/clock.js';
import type { Storage, StorageObjectHead, UploadTarget } from '../../ports/storage.js';
import { MAX_PROOF_BYTES, PROOF_MAGIC } from '../../core/proof.js';

export const LOCAL_STORAGE_ROUTE = '/local-storage';

/** Why a signed URL was refused. Returned rather than thrown: the route picks the status. */
export type SignatureFailure = 'BAD_KEY' | 'EXPIRED' | 'BAD_SIGNATURE' | 'CONTENT_TYPE_MISMATCH';

export interface LocalStorageOptions {
  /** Directory the objects live under. Created on demand, gitignored. */
  dir: string;
  /** HMAC key. Never the same value as the JWT secret in a real deployment. */
  secret: string;
  /** Absolute base of this API, e.g. http://localhost:3000. */
  baseUrl: string;
  clock: Clock;
  /** Cap enforced at write time. Defaults to the proof limit. */
  maxBytes?: number;
}

/**
 * Keys are paths on disk, so this is a security boundary, not a tidiness check:
 * no absolute paths, no traversal, no backslashes, no empty segments.
 */
const KEY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,399}$/;

export function isSafeKey(key: string): boolean {
  if (!KEY_PATTERN.test(key)) return false;
  if (key.includes('..')) return false;
  if (key.includes('//')) return false;
  if (key.endsWith('/')) return false;
  return true;
}

function constantTimeEquals(a: string, b: string): boolean {
  const left = Buffer.from(a, 'utf8');
  const right = Buffer.from(b, 'utf8');
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

/** True when the first bytes really are the image type they claim to be. */
export function looksLike(contentType: string, body: Buffer): boolean {
  const magic = PROOF_MAGIC[contentType];
  if (!magic) return false;
  if (body.length < magic.length) return false;
  return magic.every((byte, i) => body[i] === byte);
}

export interface VerifiedRequest {
  key: string;
  contentType?: string;
}

export class LocalStorage implements Storage {
  readonly dir: string;
  private readonly secret: string;
  private readonly baseUrl: string;
  private readonly clock: Clock;
  private readonly maxBytes: number;

  constructor(opts: LocalStorageOptions) {
    this.dir = resolve(opts.dir);
    this.secret = opts.secret;
    this.baseUrl = opts.baseUrl.replace(/\/+$/, '');
    this.clock = opts.clock;
    this.maxBytes = opts.maxBytes ?? MAX_PROOF_BYTES;
  }

  /* ------------------------------------------------------------ signing */

  private sign(method: 'PUT' | 'GET', key: string, expires: number, contentType?: string): string {
    return createHmac('sha256', this.secret)
      .update([method, key, String(expires), contentType ?? ''].join('\n'))
      .digest('hex');
  }

  private url(method: 'PUT' | 'GET', key: string, expires: number, contentType?: string): string {
    const params = new URLSearchParams({ expires: String(expires) });
    if (contentType) params.set('contentType', contentType);
    params.set('signature', this.sign(method, key, expires, contentType));
    return `${this.baseUrl}${LOCAL_STORAGE_ROUTE}/${key}?${params.toString()}`;
  }

  /**
   * Checks a signed URL. Returns the failure reason rather than a boolean so the
   * route can tell "you waited too long" from "that signature is wrong".
   */
  verify(
    method: 'PUT' | 'GET',
    key: string,
    query: { expires?: string; signature?: string; contentType?: string },
    actualContentType?: string,
  ): SignatureFailure | undefined {
    if (!isSafeKey(key)) return 'BAD_KEY';

    const expires = Number(query.expires);
    if (!Number.isFinite(expires) || !query.signature) return 'BAD_SIGNATURE';

    const expected = this.sign(method, key, expires, query.contentType);
    if (!constantTimeEquals(expected, query.signature)) return 'BAD_SIGNATURE';

    // Signature first, expiry second: an unsigned URL should never learn whether
    // a key existed at some point.
    if (expires * 1000 <= this.clock.now()) return 'EXPIRED';

    if (method === 'PUT') {
      if (!query.contentType) return 'CONTENT_TYPE_MISMATCH';
      if (actualContentType !== undefined && actualContentType !== query.contentType) {
        return 'CONTENT_TYPE_MISMATCH';
      }
    }
    return undefined;
  }

  /* --------------------------------------------------------- Storage port */

  async createUploadUrl(
    key: string,
    contentType: string,
    ttlSeconds: number,
  ): Promise<UploadTarget> {
    if (!isSafeKey(key)) throw new Error(`Unsafe storage key: ${JSON.stringify(key)}`);
    const expires = Math.floor(this.clock.now() / 1000) + ttlSeconds;
    return {
      url: this.url('PUT', key, expires, contentType),
      key,
      expiresAt: new Date(expires * 1000).toISOString(),
    };
  }

  async createDownloadUrl(key: string, ttlSeconds: number): Promise<string> {
    if (!isSafeKey(key)) throw new Error(`Unsafe storage key: ${JSON.stringify(key)}`);
    const expires = Math.floor(this.clock.now() / 1000) + ttlSeconds;
    return this.url('GET', key, expires);
  }

  async head(key: string): Promise<StorageObjectHead | undefined> {
    if (!isSafeKey(key)) return undefined;
    try {
      const info = await stat(this.pathFor(key));
      const meta = await this.readMeta(key);
      return {
        key,
        size: info.size,
        contentType: meta?.contentType ?? 'application/octet-stream',
      };
    } catch {
      return undefined;
    }
  }

  /* ----------------------------------------------------------- the files */

  private pathFor(key: string): string {
    const full = resolve(join(this.dir, key));
    // resolve() after join() is the actual guard; KEY_PATTERN is the first line.
    if (full !== this.dir && !full.startsWith(this.dir + sep)) {
      throw new Error(`Storage key escapes the upload directory: ${JSON.stringify(key)}`);
    }
    return full;
  }

  private metaPathFor(key: string): string {
    return `${this.pathFor(key)}.meta.json`;
  }

  private async readMeta(key: string): Promise<{ contentType: string } | undefined> {
    try {
      const raw = await readFile(this.metaPathFor(key), 'utf8');
      const parsed: unknown = JSON.parse(raw);
      if (
        typeof parsed === 'object' &&
        parsed !== null &&
        typeof (parsed as { contentType?: unknown }).contentType === 'string'
      ) {
        return { contentType: (parsed as { contentType: string }).contentType };
      }
      return undefined;
    } catch {
      return undefined;
    }
  }

  /** Why a write was refused. */
  async write(
    key: string,
    body: Buffer,
    contentType: string,
  ): Promise<'TOO_LARGE' | 'EMPTY' | 'NOT_AN_IMAGE' | undefined> {
    if (body.length === 0) return 'EMPTY';
    if (body.length > this.maxBytes) return 'TOO_LARGE';
    // The declared type is a claim; the bytes are the evidence.
    if (!looksLike(contentType, body)) return 'NOT_AN_IMAGE';

    const path = this.pathFor(key);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, body);
    await writeFile(
      this.metaPathFor(key),
      JSON.stringify({ contentType, size: body.length, storedAt: this.clock.nowIso() }),
      'utf8',
    );
    return undefined;
  }

  async read(key: string): Promise<{ body: Buffer; contentType: string } | undefined> {
    const head = await this.head(key);
    if (!head) return undefined;
    try {
      return { body: await readFile(this.pathFor(key)), contentType: head.contentType };
    } catch {
      return undefined;
    }
  }

  /** Test and reset only. */
  async deleteAll(): Promise<void> {
    await rm(this.dir, { recursive: true, force: true });
  }
}

export function makeLocalStorage(opts: LocalStorageOptions): LocalStorage {
  return new LocalStorage(opts);
}
