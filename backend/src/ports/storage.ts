/**
 * Proof photos.
 *
 * Disk + HMAC-signed local URLs now (adapters/local/storage.ts), S3 presigned URLs
 * on AWS. The browser uploads with a plain PUT in both worlds, so the client code
 * never changes between phases.
 *
 * ONE shared contract suite covers both (backend/test/storage-contract.ts).
 */

export interface StorageObjectHead {
  key: string;
  /** Bytes actually stored. */
  size: number;
  /** The content type the object was stored with. */
  contentType: string;
}

export interface UploadTarget {
  /** Where the client PUTs the bytes. */
  url: string;
  key: string;
  /** When the signature stops being accepted, ISO-8601. */
  expiresAt: string;
}

export interface Storage {
  /**
   * A URL the client may PUT exactly this key to, with exactly this content type,
   * until the TTL runs out.
   */
  createUploadUrl(key: string, contentType: string, ttlSeconds: number): Promise<UploadTarget>;
  /** A time-limited URL for reading the object back. */
  createDownloadUrl(key: string, ttlSeconds: number): Promise<string>;
  /** Size and content type, or undefined when the object is not there. */
  head(key: string): Promise<StorageObjectHead | undefined>;
}
