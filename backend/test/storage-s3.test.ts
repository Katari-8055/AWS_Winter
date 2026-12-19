/**
 * S7 (docs/BUGS.md): the S3 storage adapter.
 *
 * A presigned PUT can pin the key and the Content-Type, but NOT the size and
 * NOT what the bytes really are. So the adapter's `head()` - which core calls at
 * the DELIVERED transition - does HeadObject plus a ranged GET of the first 8
 * bytes, and only reports image/jpeg or image/png when the bytes agree. Anything
 * else is reported as application/octet-stream, which core already refuses.
 * Size is reported as stored; core refuses > 5 MB.
 *
 * The S3 client is a real S3Client (presigning is offline maths); only `send`
 * is replaced by an in-memory bucket. The live-bucket run of the shared Storage
 * contract is in storage-aws.test.ts, behind RUN_AWS_TESTS=1.
 */

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  GetObjectCommand,
  HeadObjectCommand,
  NotFound,
  type S3Client,
  type GetObjectCommandInput,
} from '@aws-sdk/client-s3';
import { FakeClock } from '../src/adapters/local/fake-clock.js';
import { createS3Client, makeS3Storage, type S3Storage } from '../src/adapters/aws/storage.js';
import { MAX_PROOF_BYTES } from '../src/core/proof.js';
import { resetDemoData } from '../src/core/seed.js';
import type { DynamoDb } from '../src/adapters/local/db.js';
import { jpegBytes, pngBytes } from './storage-contract.js';
import { makeTestApp, makeTestDb, type TestApp } from './helpers.js';

const BUCKET = 'winterrelief-proofs-123456789012';
const NOW = '2026-12-18T10:00:00.000Z';

/** The bucket, as far as `send` is concerned. */
class FakeBucket {
  readonly objects = new Map<string, { body: Buffer; contentType: string }>();
  readonly calls: { command: string; input: unknown }[] = [];

  put(key: string, body: Buffer, contentType: string): void {
    this.objects.set(key, { body, contentType });
  }

  install(client: S3Client): void {
    (client as unknown as { send: (cmd: unknown) => Promise<unknown> }).send = async (cmd) => {
      if (cmd instanceof HeadObjectCommand) {
        this.calls.push({ command: 'HeadObject', input: cmd.input });
        const obj = this.objects.get(cmd.input.Key!);
        if (!obj) throw new NotFound({ message: 'Not Found', $metadata: { httpStatusCode: 404 } });
        return { ContentLength: obj.body.length, ContentType: obj.contentType };
      }
      if (cmd instanceof GetObjectCommand) {
        const input = cmd.input as GetObjectCommandInput;
        this.calls.push({ command: 'GetObject', input });
        const obj = this.objects.get(input.Key!);
        if (!obj) throw new Error('NoSuchKey');
        const m = /^bytes=(\d+)-(\d+)$/.exec(input.Range ?? '');
        const slice = m ? obj.body.subarray(Number(m[1]), Number(m[2]) + 1) : obj.body;
        return { Body: { transformToByteArray: async () => new Uint8Array(slice) } };
      }
      throw new Error(`unexpected command ${String((cmd as object).constructor?.name)}`);
    };
  }
}

function makeAdapter(clock = new FakeClock(NOW)) {
  // The production client (Phase 8.1), so every test presigns as the Lambda does.
  const client = createS3Client({
    region: 'ap-south-1',
    credentials: { accessKeyId: 'AKIAEXAMPLE', secretAccessKey: 'example-secret' },
  });
  const bucket = new FakeBucket();
  bucket.install(client);
  const storage = makeS3Storage({ bucket: BUCKET, region: 'ap-south-1', clock, client });
  return { storage, bucket, clock };
}

describe('S3Storage: presigned URLs', () => {
  it('signs a PUT for exactly this key and content type, for the TTL asked', async () => {
    const { storage } = makeAdapter();
    const target = await storage.createUploadUrl('proofs/c1/a.jpg', 'image/jpeg', 300);
    const url = new URL(target.url);

    expect(url.hostname).toBe(`${BUCKET}.s3.ap-south-1.amazonaws.com`);
    expect(url.pathname).toBe('/proofs/c1/a.jpg');
    expect(url.searchParams.get('X-Amz-Expires')).toBe('300');
    expect(url.searchParams.get('X-Amz-SignedHeaders')).toContain('content-type');
    // Signed at the adapter's clock, so expiry is testable and consistent.
    expect(url.searchParams.get('X-Amz-Date')).toBe('20261218T100000Z');
    expect(target.key).toBe('proofs/c1/a.jpg');
    expect(target.expiresAt).toBe('2026-12-18T10:05:00.000Z');
  });

  it('signs a GET for reading back', async () => {
    const { storage } = makeAdapter();
    const url = new URL(await storage.createDownloadUrl('proofs/c1/a.jpg', 900));
    expect(url.pathname).toBe('/proofs/c1/a.jpg');
    expect(url.searchParams.get('X-Amz-Expires')).toBe('900');
    expect(url.searchParams.get('X-Amz-Signature')).toMatch(/^[0-9a-f]{64}$/);
  });

  it('refuses unsafe keys outright', async () => {
    const { storage } = makeAdapter();
    await expect(storage.createUploadUrl('../escape.jpg', 'image/jpeg', 300)).rejects.toThrow();
    await expect(storage.createUploadUrl('/abs.jpg', 'image/jpeg', 300)).rejects.toThrow();
    await expect(storage.createDownloadUrl('proofs/../x.jpg', 300)).rejects.toThrow();
  });

  it('only signs proof photos: jpeg or png under proofs/', async () => {
    const { storage } = makeAdapter();
    await expect(storage.createUploadUrl('proofs/c1/a.gif', 'image/gif', 300)).rejects.toThrow();
    await expect(storage.createUploadUrl('other/c1/a.jpg', 'image/jpeg', 300)).rejects.toThrow();
  });
});

describe('S3Storage.head: HeadObject plus a magic-byte sniff (S7)', () => {
  let storage: S3Storage;
  let bucket: FakeBucket;

  beforeEach(() => {
    ({ storage, bucket } = makeAdapter());
  });

  it('is undefined when the object is not there', async () => {
    expect(await storage.head('proofs/c1/never.jpg')).toBeUndefined();
  });

  it('is undefined for a traversal key, without calling S3', async () => {
    expect(await storage.head('../../etc/passwd')).toBeUndefined();
    expect(bucket.calls).toHaveLength(0);
  });

  it('vouches for a real JPEG', async () => {
    bucket.put('proofs/c1/a.jpg', jpegBytes(2048), 'image/jpeg');
    expect(await storage.head('proofs/c1/a.jpg')).toEqual({
      key: 'proofs/c1/a.jpg',
      size: 2048,
      contentType: 'image/jpeg',
    });
  });

  it('vouches for a real PNG', async () => {
    bucket.put('proofs/c1/b.png', pngBytes(512), 'image/png');
    expect((await storage.head('proofs/c1/b.png'))?.contentType).toBe('image/png');
  });

  it('reads only the first 8 bytes', async () => {
    bucket.put('proofs/c1/a.jpg', jpegBytes(4096), 'image/jpeg');
    await storage.head('proofs/c1/a.jpg');
    const get = bucket.calls.find((c) => c.command === 'GetObject');
    expect(get?.input).toMatchObject({ Bucket: BUCKET, Key: 'proofs/c1/a.jpg', Range: 'bytes=0-7' });
  });

  it('does not vouch for text uploaded as image/jpeg', async () => {
    bucket.put('proofs/c1/fake.jpg', Buffer.from('<?php echo 1; ?>'), 'image/jpeg');
    expect((await storage.head('proofs/c1/fake.jpg'))?.contentType).toBe(
      'application/octet-stream',
    );
  });

  it('does not vouch for PNG bytes uploaded as image/jpeg', async () => {
    bucket.put('proofs/c1/swap.jpg', pngBytes(64), 'image/jpeg');
    expect((await storage.head('proofs/c1/swap.jpg'))?.contentType).toBe(
      'application/octet-stream',
    );
  });

  it('does not vouch for a type it does not accept, even with real image bytes', async () => {
    bucket.put('proofs/c1/a.jpg', jpegBytes(64), 'image/gif');
    expect((await storage.head('proofs/c1/a.jpg'))?.contentType).toBe('application/octet-stream');
  });

  it('reports the real size of an oversized object, so core refuses it', async () => {
    bucket.put('proofs/c1/big.jpg', jpegBytes(MAX_PROOF_BYTES + 1), 'image/jpeg');
    expect((await storage.head('proofs/c1/big.jpg'))?.size).toBe(MAX_PROOF_BYTES + 1);
  });

  it('does not range-read an empty object (S3 would answer 416)', async () => {
    bucket.put('proofs/c1/empty.jpg', Buffer.alloc(0), 'image/jpeg');
    expect(await storage.head('proofs/c1/empty.jpg')).toEqual({
      key: 'proofs/c1/empty.jpg',
      size: 0,
      contentType: 'application/octet-stream',
    });
    expect(bucket.calls.filter((c) => c.command === 'GetObject')).toHaveLength(0);
  });
});

describe('S7 at the DELIVERED transition, through the real app and core', () => {
  let h: { db: DynamoDb; cleanup: () => Promise<void> };
  let t: TestApp;
  let bucket: FakeBucket;
  const clock = new FakeClock(NOW);
  const VOL = { userId: 'vol-demo', role: 'volunteer' as const };
  const CENTRE = { userId: 'centre-demo', role: 'centre' as const, orgId: 'centre-north' };

  beforeAll(async () => {
    h = await makeTestDb('storage-s3');
    const adapter = makeAdapter(clock);
    bucket = adapter.bucket;
    t = await makeTestApp({ db: h.db, clock, tag: 'storage-s3', storage: adapter.storage });
  });

  afterAll(async () => {
    await t.close();
    await h.cleanup();
  });

  beforeEach(async () => {
    await resetDemoData(h.db, { now: NOW });
    bucket.objects.clear();
  });

  async function inject(method: 'POST' | 'PATCH', url: string, who: typeof VOL | typeof CENTRE, payload: object) {
    return t.app.inject({
      method,
      url,
      headers: await t.authHeader(who.userId, who.role, 'orgId' in who ? who.orgId : undefined),
      payload,
    });
  }

  async function toInTransitWithKey(claimId: string): Promise<string> {
    const claim = await inject('POST', '/claims', VOL, {
      claimId,
      requestId: 'req-a-blanket',
      centreId: 'centre-north',
      qty: 5,
    });
    expect(claim.statusCode, claim.body).toBe(201);
    expect((await inject('PATCH', `/claims/${claimId}/status`, CENTRE, { status: 'PICKED_UP' })).statusCode).toBe(200);
    expect((await inject('PATCH', `/claims/${claimId}/status`, VOL, { status: 'IN_TRANSIT' })).statusCode).toBe(200);
    const url = await inject('POST', '/uploads/proof-url', VOL, { claimId, contentType: 'image/jpeg' });
    expect(url.statusCode, url.body).toBe(201);
    expect(new URL(url.json().url).hostname).toBe(`${BUCKET}.s3.ap-south-1.amazonaws.com`);
    return url.json().key as string;
  }

  it('refuses a "JPEG" whose bytes are not one', async () => {
    const key = await toInTransitWithKey('c-s3-fake');
    bucket.put(key, Buffer.from('<?php echo 1; ?>'), 'image/jpeg');

    const res = await inject('PATCH', '/claims/c-s3-fake/status', VOL, { status: 'DELIVERED', proofKey: key });
    expect(res.statusCode).toBe(422);
    expect(res.json().error).toBe('PROOF_INVALID');
  });

  it('refuses an object over 5 MB', async () => {
    const key = await toInTransitWithKey('c-s3-big');
    bucket.put(key, jpegBytes(MAX_PROOF_BYTES + 1), 'image/jpeg');

    const res = await inject('PATCH', '/claims/c-s3-big/status', VOL, { status: 'DELIVERED', proofKey: key });
    expect(res.statusCode).toBe(422);
    expect(res.json().error).toBe('PROOF_INVALID');
  });

  it('refuses when nothing was uploaded', async () => {
    const key = await toInTransitWithKey('c-s3-none');
    const res = await inject('PATCH', '/claims/c-s3-none/status', VOL, { status: 'DELIVERED', proofKey: key });
    expect(res.statusCode).toBe(422);
  });

  it('accepts a real JPEG', async () => {
    const key = await toInTransitWithKey('c-s3-ok');
    bucket.put(key, jpegBytes(4096), 'image/jpeg');

    const res = await inject('PATCH', '/claims/c-s3-ok/status', VOL, { status: 'DELIVERED', proofKey: key });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().claim.status).toBe('DELIVERED');
  });
});

/* ------------------------------------------------------------ Phase 8.1 */

describe('Phase 8.1: checksums only when required', () => {
  const creds = { accessKeyId: 'AKIAEXAMPLE', secretAccessKey: 'example-secret' };

  it('the production client is configured WHEN_REQUIRED both ways', async () => {
    const client = createS3Client({ region: 'ap-south-1', credentials: creds });
    expect(await client.config.requestChecksumCalculation()).toBe('WHEN_REQUIRED');
    expect(await client.config.responseChecksumValidation()).toBe('WHEN_REQUIRED');
  });

  it('a presigned PUT URL carries no x-amz-checksum* or x-amz-sdk-checksum* parameter', async () => {
    const client = createS3Client({ region: 'ap-south-1', credentials: creds });
    const storage = makeS3Storage({ bucket: BUCKET, region: 'ap-south-1', clock: new FakeClock(NOW), client });
    const target = await storage.createUploadUrl('proofs/c1/a.jpg', 'image/jpeg', 300);
    const names = [...new URL(target.url).searchParams.keys()].map((n) => n.toLowerCase());
    expect(names.filter((n) => n.startsWith('x-amz-checksum') || n.startsWith('x-amz-sdk-checksum'))).toEqual([]);
    // And the signed headers do not name one either.
    const signed = new URL(target.url).searchParams.get('X-Amz-SignedHeaders') ?? '';
    expect(signed).not.toMatch(/checksum/i);
  });
});

describe('Phase 8.1: head() treats 403 like 404', () => {
  function adapterThatDenies(status: 403 | 404, on: 'head' | 'get') {
    const { storage, bucket } = makeAdapter();
    bucket.put('proofs/c1/a.jpg', jpegBytes(), 'image/jpeg');
    const inner = (storage.client as unknown as { send: (c: unknown) => Promise<unknown> }).send;
    (storage.client as unknown as { send: (c: unknown) => Promise<unknown> }).send = async (cmd) => {
      const hit = on === 'head' ? cmd instanceof HeadObjectCommand : cmd instanceof GetObjectCommand;
      if (hit) {
        throw Object.assign(new Error(status === 403 ? 'Forbidden' : 'NotFound'), {
          name: status === 403 ? 'Forbidden' : 'NotFound',
          $metadata: { httpStatusCode: status },
        });
      }
      return inner(cmd);
    };
    return storage;
  }

  it('HeadObject 403 (no s3:ListBucket on a missing key) reports the object missing', async () => {
    expect(await adapterThatDenies(403, 'head').head('proofs/c1/a.jpg')).toBeUndefined();
  });

  it('a 403 or 404 on the sniff GET (deleted in between) also reports it missing', async () => {
    expect(await adapterThatDenies(403, 'get').head('proofs/c1/a.jpg')).toBeUndefined();
    expect(await adapterThatDenies(404, 'get').head('proofs/c1/a.jpg')).toBeUndefined();
  });

  it('other failures still throw', async () => {
    const { storage } = makeAdapter();
    (storage.client as unknown as { send: () => Promise<unknown> }).send = async () => {
      throw Object.assign(new Error('SlowDown'), { name: 'SlowDown', $metadata: { httpStatusCode: 503 } });
    };
    await expect(storage.head('proofs/c1/a.jpg')).rejects.toThrow('SlowDown');
  });
});
