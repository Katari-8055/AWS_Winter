/**
 * Proof photos on S3 (Phase 8, S7 and S11).
 *
 * The browser code is unchanged from local: ask for an upload URL, PUT the
 * bytes at it with the exact Content-Type that was signed, later GET a
 * time-limited download URL. The bucket is private; only presigned URLs reach it.
 *
 * WHAT A PRESIGNED PUT CANNOT DO. It pins the key, the expiry and the
 * Content-Type header, but not the size and not what the bytes really are. So
 * the checks the local adapter does at upload time happen here at the DELIVERED
 * transition instead, which is the only moment a photo is relied on:
 *
 *   head() = HeadObject (size, stored type)
 *          + a ranged GET of the first 8 bytes, compared with the magic bytes.
 *
 * head() only reports image/jpeg or image/png when the bytes agree; anything
 * else is reported as application/octet-stream, which core's assertProof
 * already refuses (PROOF_INVALID). The size is reported as stored, and core
 * refuses anything over 5 MB. Core is unchanged.
 */

import {
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import type { Clock } from '../../ports/clock.js';
import type { Storage, StorageObjectHead, UploadTarget } from '../../ports/storage.js';
import { isProofContentType, PROOF_ROOT } from '../../core/proof.js';
import { isSafeKey, looksLike, SNIFF_BYTES } from '../shared/proof-bytes.js';

/** What head() reports when it cannot vouch for the bytes. */
export const UNVERIFIED_CONTENT_TYPE = 'application/octet-stream';

export interface S3StorageOptions {
  bucket: string;
  region: string;
  clock: Clock;
  /** Injected in tests; production builds one from the Lambda role. */
  client?: S3Client;
}

function isNotFound(err: unknown): boolean {
  const e = err as { name?: string; $metadata?: { httpStatusCode?: number } };
  return e?.name === 'NotFound' || e?.name === 'NoSuchKey' || e?.$metadata?.httpStatusCode === 404;
}

export class S3Storage implements Storage {
  private readonly bucket: string;
  private readonly clock: Clock;
  readonly client: S3Client;

  constructor(opts: S3StorageOptions) {
    this.bucket = opts.bucket;
    this.clock = opts.clock;
    this.client = opts.client ?? new S3Client({ region: opts.region });
  }

  private assertKey(key: string): void {
    if (!isSafeKey(key)) throw new Error(`Unsafe storage key: ${JSON.stringify(key)}`);
    // The Lambda role may only touch proofs/*; refuse anything else up front.
    if (!key.startsWith(`${PROOF_ROOT}/`)) {
      throw new Error(`Storage key outside ${PROOF_ROOT}/: ${JSON.stringify(key)}`);
    }
  }

  async createUploadUrl(
    key: string,
    contentType: string,
    ttlSeconds: number,
  ): Promise<UploadTarget> {
    this.assertKey(key);
    if (!isProofContentType(contentType)) {
      throw new Error(`Not a proof photo type: ${JSON.stringify(contentType)}`);
    }
    const signingDate = new Date(this.clock.now());
    const url = await getSignedUrl(
      this.client,
      new PutObjectCommand({ Bucket: this.bucket, Key: key, ContentType: contentType }),
      // content-type is a SIGNED header: a PUT with any other type fails at S3.
      { expiresIn: ttlSeconds, signingDate, signableHeaders: new Set(['content-type']) },
    );
    return {
      url,
      key,
      expiresAt: new Date(signingDate.getTime() + ttlSeconds * 1000).toISOString(),
    };
  }

  async createDownloadUrl(key: string, ttlSeconds: number): Promise<string> {
    this.assertKey(key);
    return getSignedUrl(this.client, new GetObjectCommand({ Bucket: this.bucket, Key: key }), {
      expiresIn: ttlSeconds,
      signingDate: new Date(this.clock.now()),
    });
  }

  async head(key: string): Promise<StorageObjectHead | undefined> {
    if (!isSafeKey(key) || !key.startsWith(`${PROOF_ROOT}/`)) return undefined;

    let size: number;
    let declared: string;
    try {
      const res = await this.client.send(new HeadObjectCommand({ Bucket: this.bucket, Key: key }));
      size = res.ContentLength ?? 0;
      declared = res.ContentType ?? UNVERIFIED_CONTENT_TYPE;
    } catch (err) {
      if (isNotFound(err)) return undefined;
      throw err;
    }

    // Nothing to sniff in an empty object (a range read would be a 416), and no
    // point sniffing a type we would refuse anyway.
    if (size === 0 || !isProofContentType(declared)) {
      return { key, size, contentType: UNVERIFIED_CONTENT_TYPE };
    }

    const res = await this.client.send(
      new GetObjectCommand({ Bucket: this.bucket, Key: key, Range: `bytes=0-${SNIFF_BYTES - 1}` }),
    );
    const first = res.Body ? await res.Body.transformToByteArray() : new Uint8Array();
    return {
      key,
      size,
      contentType: looksLike(declared, first) ? declared : UNVERIFIED_CONTENT_TYPE,
    };
  }
}

export function makeS3Storage(opts: S3StorageOptions): S3Storage {
  return new S3Storage(opts);
}
