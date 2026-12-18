/**
 * Pre-flight N4: Fastify logged every request URL in full, so a signed proof
 * URL's signature (a bearer credential until it expires) landed in the logs.
 * The same applies to S3 presigned URLs on AWS. Request logs must keep the
 * path and the non-secret params, and redact the secret ones.
 */

import { Writable } from 'node:stream';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { DynamoDb } from '../src/adapters/local/db.js';
import { resetDemoData } from '../src/core/seed.js';
import { redactUrl } from '../src/http/app.js';
import { makeTestApp, makeTestDb, type TestApp } from './helpers.js';

describe('redactUrl', () => {
  it('redacts signature and token params and keeps the rest', () => {
    expect(
      redactUrl(
        '/local-storage/proofs/c1/a.jpg?expires=123&signature=abc&contentType=image%2Fjpeg',
      ),
    ).toBe(
      '/local-storage/proofs/c1/a.jpg?expires=123&signature=%5BREDACTED%5D&contentType=image%2Fjpeg',
    );
    expect(redactUrl('/x?token=t0k&a=1')).toBe('/x?token=%5BREDACTED%5D&a=1');
  });

  it('redacts S3 presigned credentials, whatever their case', () => {
    const out = redactUrl(
      '/p?X-Amz-Signature=s1&X-Amz-Credential=c1&X-Amz-Security-Token=st1&x-amz-signature=s2&X-Amz-Expires=300',
    );
    for (const secret of ['s1', 'c1', 'st1', 's2'])
      expect(out).not.toMatch(new RegExp(`=${secret}(&|$)`));
    expect(out).toContain('X-Amz-Expires=300');
  });

  it('leaves URLs without secrets untouched', () => {
    expect(redactUrl('/requests?status=open')).toBe('/requests?status=open');
    expect(redactUrl('/health')).toBe('/health');
  });
});

describe('request logs never carry a URL signature', () => {
  let db: DynamoDb;
  let cleanup: () => Promise<void>;
  let t: TestApp;
  const lines: string[] = [];

  beforeAll(async () => {
    ({ db, cleanup } = await makeTestDb('log-redaction'));
    await resetDemoData(db, { now: new Date().toISOString() });
    const logStream = new Writable({
      write(chunk, _enc, done) {
        lines.push(String(chunk));
        done();
      },
    });
    t = await makeTestApp({ db, tag: 'log-redaction', logStream });
  });

  afterAll(async () => {
    await t.close();
    await cleanup();
  });

  it('logs the signed upload and download as [REDACTED]', async () => {
    const vol = await t.authHeader('vol-demo', 'volunteer');
    const centre = await t.authHeader('centre-demo', 'centre', 'centre-north');
    const claimId = 'log-redaction-1';
    const claim = await t.app.inject({
      method: 'POST',
      url: '/claims',
      headers: vol,
      payload: { claimId, requestId: 'req-a-blanket', centreId: 'centre-north', qty: 1 },
    });
    expect(claim.statusCode).toBe(201);
    for (const [h, status] of [
      [centre, 'PICKED_UP'],
      [vol, 'IN_TRANSIT'],
    ] as const) {
      const r = await t.app.inject({
        method: 'PATCH',
        url: `/claims/${claimId}/status`,
        headers: h,
        payload: { status },
      });
      expect(r.statusCode).toBe(200);
    }

    const up = await t.app.inject({
      method: 'POST',
      url: '/uploads/proof-url',
      headers: vol,
      payload: { claimId, contentType: 'image/jpeg' },
    });
    expect(up.statusCode).toBe(201);
    const uploadUrl = new URL(up.json().url);
    const uploadSig = uploadUrl.searchParams.get('signature')!;
    expect(uploadSig.length).toBeGreaterThan(10);

    const put = await t.app.inject({
      method: 'PUT',
      url: uploadUrl.pathname + uploadUrl.search,
      headers: { 'content-type': 'image/jpeg' },
      payload: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70, 0, 1]),
    });
    expect(put.statusCode).toBe(200);

    const delivered = await t.app.inject({
      method: 'PATCH',
      url: `/claims/${claimId}/status`,
      headers: vol,
      payload: { status: 'DELIVERED', proofKey: up.json().key },
    });
    expect(delivered.statusCode).toBe(200);

    const dl = await t.app.inject({
      method: 'GET',
      url: `/claims/${claimId}/proof-url`,
      headers: vol,
    });
    expect(dl.statusCode).toBe(200);
    const downloadUrl = new URL(dl.json().url);
    const downloadSig = downloadUrl.searchParams.get('signature')!;
    const get = await t.app.inject({
      method: 'GET',
      url: downloadUrl.pathname + downloadUrl.search,
    });
    expect(get.statusCode).toBe(200);

    const log = lines.join('');
    // The requests were logged at all (otherwise "no signature" proves nothing)...
    expect(log).toContain(uploadUrl.pathname);
    expect(log).toContain('signature=%5BREDACTED%5D');
    // ...and neither signature appears anywhere in them.
    expect(log).not.toContain(uploadSig);
    expect(log).not.toContain(downloadSig);
    // Nor does any bearer token.
    expect(log).not.toContain(vol.authorization.slice('Bearer '.length));
  });
});
