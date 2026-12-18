/**
 * The Storage port contract (AGENTS.md rule 7).
 *
 * ONE suite, run against the local disk adapter today and the S3 adapter in
 * Phase 6. It is a function, not a test file, so both phases import it and pass
 * a harness.
 *
 * The harness uploads and downloads over HTTP on purpose: that is what the
 * browser does with a presigned URL, and it is the part most likely to differ
 * between disk and S3.
 */

import { describe, expect, it } from 'vitest';
import type { Storage } from '../src/ports/storage.js';
import { MAX_PROOF_BYTES, assertProofContentType, assertProofSize } from '../src/core/proof.js';

export interface StorageHarness {
  storage: Storage;
  /** PUT raw bytes at a signed URL, exactly as a browser would. */
  upload(url: string, body: Buffer, contentType: string): Promise<{ status: number }>;
  download(url: string): Promise<{ status: number; body?: Buffer; contentType?: string }>;
  /** Move the adapter's clock forward, so expiry needs no real waiting. */
  advanceSeconds(seconds: number): void;
  /**
   * The adapter's OWN idea of now, in ms. A harness on a FakeClock is pinned to
   * a fixed date, so "expires in the future" has to be judged against that
   * clock - judged against the wall clock, this suite passed on the day it was
   * written and failed the next morning.
   */
  now(): number;
  cleanup(): Promise<void>;
  /**
   * What this backend checks, and where (Phase 8). Leave it out for the local
   * adapter: every default below IS the local behaviour, so the local run
   * asserts exactly what it asserted before.
   */
  capabilities?: StorageCapabilities;
}

export interface StorageCapabilities {
  /**
   * advanceSeconds() really moves the URL verifier's clock (local: yes). Real
   * S3 judges expiry by its own wall clock, so its harness proves expiry with
   * a backdated signer instead (storage-aws.test.ts).
   */
  timeTravel?: boolean;
  /**
   * Oversized, empty and non-image bodies are refused by the upload itself
   * (local: 422). A presigned S3 PUT cannot do that; there the suite asserts
   * the weaker-looking but load-bearing half instead: head() reports the
   * object in a way the DELIVERED check refuses (BUGS.md S7).
   */
  rejectsBadBytesAtUpload?: boolean;
  /** Status for a body sent with another content type than signed (local 400; S3 403). */
  contentTypeMismatchStatus?: number;
}

/**
 * True when the DELIVERED transition would refuse this object (core/proof.ts):
 * too big, empty, or not sniffed as the image it claims to be.
 */
function deliveredWouldRefuse(head: { size: number; contentType: string } | undefined): boolean {
  if (!head) return true;
  if (head.size <= 0) return true;
  try {
    assertProofSize(head.size);
    assertProofContentType(head.contentType);
    return false;
  } catch {
    return true;
  }
}

/** A real, minimal JPEG header followed by filler. */
export function jpegBytes(size = 64): Buffer {
  const body = Buffer.alloc(Math.max(size, 3), 0x20);
  body[0] = 0xff;
  body[1] = 0xd8;
  body[2] = 0xff;
  return body;
}

export function pngBytes(size = 64): Buffer {
  const magic = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  const body = Buffer.alloc(Math.max(size, magic.length), 0x20);
  magic.forEach((byte, i) => {
    body[i] = byte;
  });
  return body;
}

const TTL = 300;

export function describeStorageContract(
  name: string,
  makeHarness: () => Promise<StorageHarness>,
): void {
  describe(`Storage port contract: ${name}`, () => {
    /** Per-test, because the harness is built per test. */
    const caps = (h: StorageHarness): Required<StorageCapabilities> => ({
      timeTravel: h.capabilities?.timeTravel ?? true,
      rejectsBadBytesAtUpload: h.capabilities?.rejectsBadBytesAtUpload ?? true,
      contentTypeMismatchStatus: h.capabilities?.contentTypeMismatchStatus ?? 400,
    });

    async function withHarness<T>(fn: (h: StorageHarness) => Promise<T>): Promise<T> {
      const harness = await makeHarness();
      try {
        return await fn(harness);
      } finally {
        await harness.cleanup();
      }
    }

    it('head is undefined before anything is uploaded', async () => {
      await withHarness(async ({ storage }) => {
        expect(await storage.head('proofs/c1/never.jpg')).toBeUndefined();
      });
    });

    it('createUploadUrl names the key and expires in the future', async () => {
      await withHarness(async (h) => {
        const target = await h.storage.createUploadUrl('proofs/c1/a.jpg', 'image/jpeg', TTL);
        expect(target.key).toBe('proofs/c1/a.jpg');
        expect(target.url).toContain('proofs/c1/a.jpg');
        const expiresAt = new Date(target.expiresAt).getTime();
        expect(expiresAt).toBeGreaterThan(h.now());
        // And it really is the TTL that was asked for, not some default.
        expect(expiresAt - h.now()).toBeLessThanOrEqual(TTL * 1000 + 1000);
      });
    });

    it('upload then head reports the real size and content type', async () => {
      await withHarness(async (h) => {
        const body = jpegBytes(2048);
        const target = await h.storage.createUploadUrl('proofs/c1/a.jpg', 'image/jpeg', TTL);

        const put = await h.upload(target.url, body, 'image/jpeg');
        expect(put.status).toBe(200);

        const head = await h.storage.head('proofs/c1/a.jpg');
        expect(head).toEqual({ key: 'proofs/c1/a.jpg', size: 2048, contentType: 'image/jpeg' });
      });
    });

    it('a download URL returns the exact bytes that were uploaded', async () => {
      await withHarness(async (h) => {
        const body = pngBytes(512);
        const target = await h.storage.createUploadUrl('proofs/c2/b.png', 'image/png', TTL);
        await h.upload(target.url, body, 'image/png');

        const url = await h.storage.createDownloadUrl('proofs/c2/b.png', TTL);
        const got = await h.download(url);

        expect(got.status).toBe(200);
        expect(got.contentType).toBe('image/png');
        expect(got.body?.equals(body)).toBe(true);
      });
    });

    it('a download URL for a key that was never written is 404', async () => {
      await withHarness(async (h) => {
        const url = await h.storage.createDownloadUrl('proofs/c3/missing.jpg', TTL);
        expect((await h.download(url)).status).toBe(404);
      });
    });

    it('an expired upload URL is refused', async () => {
      await withHarness(async (h) => {
        if (!caps(h).timeTravel) return; // proven with a backdated signer instead
        const target = await h.storage.createUploadUrl('proofs/c4/late.jpg', 'image/jpeg', 60);
        h.advanceSeconds(61);

        const put = await h.upload(target.url, jpegBytes(), 'image/jpeg');
        expect(put.status).toBe(403);
        expect(await h.storage.head('proofs/c4/late.jpg')).toBeUndefined();
      });
    });

    it('an expired download URL is refused', async () => {
      await withHarness(async (h) => {
        if (!caps(h).timeTravel) return; // proven with a backdated signer instead
        const target = await h.storage.createUploadUrl('proofs/c5/ok.jpg', 'image/jpeg', TTL);
        await h.upload(target.url, jpegBytes(), 'image/jpeg');

        const url = await h.storage.createDownloadUrl('proofs/c5/ok.jpg', 60);
        h.advanceSeconds(61);
        expect((await h.download(url)).status).toBe(403);
      });
    });

    it('a tampered signature is refused', async () => {
      await withHarness(async (h) => {
        const target = await h.storage.createUploadUrl('proofs/c6/x.jpg', 'image/jpeg', TTL);
        // Case-insensitive so it also finds S3's X-Amz-Signature; the local URL
        // carries `signature=` and is tampered exactly as before.
        const tampered = target.url.replace(/(signature=)[0-9a-f]+/i, `$1${'d'.repeat(64)}`);
        expect(tampered).not.toBe(target.url);

        expect((await h.upload(tampered, jpegBytes(), 'image/jpeg')).status).toBe(403);
      });
    });

    it('a URL signed for one key cannot be replayed against another', async () => {
      await withHarness(async (h) => {
        const target = await h.storage.createUploadUrl('proofs/c7/mine.jpg', 'image/jpeg', TTL);
        const swapped = target.url.replace('proofs/c7/mine.jpg', 'proofs/c8/theirs.jpg');

        expect((await h.upload(swapped, jpegBytes(), 'image/jpeg')).status).toBe(403);
        expect(await h.storage.head('proofs/c8/theirs.jpg')).toBeUndefined();
      });
    });

    it('uploading a different content type than the URL was signed for is refused', async () => {
      await withHarness(async (h) => {
        const target = await h.storage.createUploadUrl('proofs/c9/x.jpg', 'image/jpeg', TTL);
        const { contentTypeMismatchStatus } = caps(h);
        expect((await h.upload(target.url, pngBytes(), 'image/png')).status).toBe(
          contentTypeMismatchStatus,
        );
        expect(await h.storage.head('proofs/c9/x.jpg')).toBeUndefined();
      });
    });

    it('a file over the 5 MB cap is refused', async () => {
      await withHarness(async (h) => {
        const target = await h.storage.createUploadUrl('proofs/c10/big.jpg', 'image/jpeg', TTL);
        const put = await h.upload(target.url, jpegBytes(MAX_PROOF_BYTES + 1), 'image/jpeg');

        if (caps(h).rejectsBadBytesAtUpload) {
          expect(put.status).toBe(422);
          expect(await h.storage.head('proofs/c10/big.jpg')).toBeUndefined();
        } else {
          const head = await h.storage.head('proofs/c10/big.jpg');
          expect(head?.size).toBe(MAX_PROOF_BYTES + 1);
          expect(deliveredWouldRefuse(head)).toBe(true);
        }
      });
    });

    it('bytes that are not actually an image are refused', async () => {
      await withHarness(async (h) => {
        const target = await h.storage.createUploadUrl('proofs/c11/fake.jpg', 'image/jpeg', TTL);
        const put = await h.upload(target.url, Buffer.from('<?php echo 1; ?>'), 'image/jpeg');

        if (caps(h).rejectsBadBytesAtUpload) {
          expect(put.status).toBe(422);
          expect(await h.storage.head('proofs/c11/fake.jpg')).toBeUndefined();
        } else {
          expect(deliveredWouldRefuse(await h.storage.head('proofs/c11/fake.jpg'))).toBe(true);
        }
      });
    });

    it('an empty file is refused', async () => {
      await withHarness(async (h) => {
        const target = await h.storage.createUploadUrl('proofs/c12/empty.jpg', 'image/jpeg', TTL);
        const put = await h.upload(target.url, Buffer.alloc(0), 'image/jpeg');
        if (caps(h).rejectsBadBytesAtUpload) {
          expect(put.status).toBe(422);
        } else {
          expect(deliveredWouldRefuse(await h.storage.head('proofs/c12/empty.jpg'))).toBe(true);
        }
      });
    });

    it('head is undefined for a traversal key rather than reaching outside', async () => {
      await withHarness(async ({ storage }) => {
        expect(await storage.head('../../etc/passwd')).toBeUndefined();
        expect(await storage.head('proofs/../../secret.jpg')).toBeUndefined();
      });
    });

    it('createUploadUrl refuses an unsafe key outright', async () => {
      await withHarness(async ({ storage }) => {
        await expect(storage.createUploadUrl('../escape.jpg', 'image/jpeg', TTL)).rejects.toThrow();
      });
    });
  });
}
