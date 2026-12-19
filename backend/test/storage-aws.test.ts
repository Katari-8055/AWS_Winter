/**
 * The Storage port contract against REAL S3 (AGENTS.md rule 7, Phase 8).
 *
 * Skipped unless RUN_AWS_TESTS=1. Uses the stack's proof bucket (output
 * BucketName) and writes only keys under proofs/c<number>/, which no real
 * claim id can produce (claim ids are ULIDs); it deletes them afterwards.
 *
 *   RUN_AWS_TESTS=1 AWS_TEST_BUCKET=<BucketName> AWS_REGION=ap-southeast-2 \
 *     npx vitest run test/storage-aws.test.ts
 *
 * What differs from the local adapter, by design (StorageCapabilities):
 * - S3 judges URL expiry by its own clock, so expiry is proven below with a
 *   signer whose clock is backdated, not by advancing a fake clock.
 * - A presigned PUT cannot refuse big, empty or non-image bodies; the suite
 *   asserts that head() reports them so the DELIVERED check refuses (S7).
 * - A content-type mismatch is S3's 403 SignatureDoesNotMatch, not 400.
 */

import {
  DeleteObjectsCommand,
  ListObjectsV2Command,
  type S3Client,
} from '@aws-sdk/client-s3';
import { describe, expect, it } from 'vitest';
import { createS3Client, makeS3Storage } from '../src/adapters/aws/storage.js';
import { FakeClock } from '../src/adapters/local/fake-clock.js';
import { systemClock } from '../src/adapters/shared/system-clock.js';
import { describeStorageContract, jpegBytes, type StorageHarness } from './storage-contract.js';

const RUN = process.env.RUN_AWS_TESTS === '1';
// Phase 9: no fallback region. The project account's SCP allows only its home
// region, so a silent default would fail (or, worse, write somewhere else).
const REGION = process.env.AWS_REGION ?? '';
if (RUN && !REGION) throw new Error('RUN_AWS_TESTS=1 needs AWS_REGION (e.g. ap-southeast-2).');
const BUCKET = process.env.AWS_TEST_BUCKET ?? '';

/** Deletes everything this suite can have written: proofs/c<n>/... only. */
async function deleteContractObjects(client: S3Client): Promise<void> {
  const res = await client.send(new ListObjectsV2Command({ Bucket: BUCKET, Prefix: 'proofs/c' }));
  const keys = (res.Contents ?? [])
    .map((o) => o.Key ?? '')
    .filter((k) => /^proofs\/c\d+\//.test(k));
  if (keys.length === 0) return;
  await client.send(
    new DeleteObjectsCommand({ Bucket: BUCKET, Delete: { Objects: keys.map((Key) => ({ Key })) } }),
  );
}

async function put(url: string, body: Buffer, contentType: string): Promise<{ status: number }> {
  const res = await fetch(url, { method: 'PUT', body, headers: { 'content-type': contentType } });
  await res.arrayBuffer();
  return { status: res.status };
}

if (RUN) {
  if (!BUCKET) throw new Error('RUN_AWS_TESTS=1 needs AWS_TEST_BUCKET (the stack output BucketName).');

  describeStorageContract('AWS S3', async (): Promise<StorageHarness> => {
    // The production client (checksums WHEN_REQUIRED, P8-6), so the suite
    // presigns exactly what the Lambda presigns.
    const client = createS3Client({ region: REGION });
    const storage = makeS3Storage({ bucket: BUCKET, region: REGION, clock: systemClock, client });
    return {
      storage,
      upload: put,
      download: async (url) => {
        const res = await fetch(url);
        const body = Buffer.from(await res.arrayBuffer());
        return {
          status: res.status,
          ...(res.ok ? { body, contentType: res.headers.get('content-type') ?? undefined } : {}),
        };
      },
      advanceSeconds: () => undefined,
      now: () => Date.now(),
      cleanup: async () => {
        await deleteContractObjects(client);
      },
      capabilities: {
        timeTravel: false,
        rejectsBadBytesAtUpload: false,
        contentTypeMismatchStatus: 403,
      },
    };
  });

  describe('S3 expiry (backdated signer)', () => {
    it('refuses an upload URL whose lifetime has passed', async () => {
      // The production client (checksums WHEN_REQUIRED, P8-6), so the suite
    // presigns exactly what the Lambda presigns.
    const client = createS3Client({ region: REGION });
      // Signed two minutes ago for 60 s: already expired by S3's clock.
      const past = new FakeClock(new Date(Date.now() - 120_000).toISOString());
      const storage = makeS3Storage({ bucket: BUCKET, region: REGION, clock: past, client });
      try {
        const target = await storage.createUploadUrl('proofs/c40/late.jpg', 'image/jpeg', 60);
        expect((await put(target.url, jpegBytes(), 'image/jpeg')).status).toBe(403);
        expect(await storage.head('proofs/c40/late.jpg')).toBeUndefined();
      } finally {
        await deleteContractObjects(client);
      }
    });
  });
} else {
  describe.skip('Storage port contract: AWS S3 (set RUN_AWS_TESTS=1)', () => {
    it('skipped by default', () => undefined);
  });
}
