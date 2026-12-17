/** Runs the shared Storage contract against the local disk adapter. Phase 6 reruns it on S3. */

import Fastify from 'fastify';
import { randomBytes } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { LocalStorage } from '../src/adapters/local/storage.js';
import { FakeClock } from '../src/adapters/local/fake-clock.js';
import { localStorageRoutes } from '../src/http/routes/local-storage.js';
import { describeStorageContract, type StorageHarness } from './storage-contract.js';

describeStorageContract('local disk adapter', async (): Promise<StorageHarness> => {
  const clock = new FakeClock('2026-12-16T12:00:00.000Z');
  const dir = join(tmpdir(), `winterrelief-storage-${randomBytes(6).toString('hex')}`);
  const storage = new LocalStorage({
    dir,
    secret: 'contract-test-secret',
    baseUrl: 'http://storage.test',
    clock,
  });

  // The real PUT/GET routes, so the contract exercises the whole path the
  // browser takes, not just the class.
  const app = Fastify({ logger: false });
  await app.register(localStorageRoutes, { files: storage });
  await app.ready();

  const pathOf = (url: string): string => url.replace('http://storage.test', '');

  return {
    storage,
    upload: async (url, body, contentType) => {
      const res = await app.inject({
        method: 'PUT',
        url: pathOf(url),
        headers: { 'content-type': contentType },
        payload: body,
      });
      return { status: res.statusCode };
    },
    download: async (url) => {
      const res = await app.inject({ method: 'GET', url: pathOf(url) });
      return {
        status: res.statusCode,
        body: res.rawPayload,
        contentType: (res.headers['content-type'] as string | undefined)?.split(';')[0],
      };
    },
    advanceSeconds: (seconds) => {
      clock.advanceMs(seconds * 1000);
    },
    now: () => clock.now(),
    cleanup: async () => {
      await app.close();
      await storage.deleteAll();
    },
  };
});
