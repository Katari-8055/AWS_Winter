import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/http/app.js';
import { FakeClock } from '../src/adapters/local/fake-clock.js';
import { SequentialIdGen } from '../src/adapters/local/ulid-id-gen.js';
import { noopMetrics } from '../src/adapters/local/noop-metrics.js';
import { makeDemoAuth } from '../src/adapters/local/demo-auth.js';
import type { Db } from '../src/ports/db.js';
import type { Directory } from '../src/ports/directory.js';
import type { Notifier } from '../src/ports/notifier.js';
import type { Storage } from '../src/ports/storage.js';
import type { WeatherSource } from '../src/ports/weather.js';

/** /health must not touch the database, so an unimplemented Db is the right stub. */
const unusedDb = new Proxy({} as Db, {
  get() {
    throw new Error('/health must not touch the database');
  },
});

/** Same argument for the other side effects: /health talks to nothing. */
function forbidden<T extends object>(what: string): T {
  return new Proxy({} as T, {
    get() {
      throw new Error(`/health must not touch ${what}`);
    },
  });
}

describe('GET /health', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await buildApp({
      deps: {
        env: 'local',
        db: unusedDb,
        clock: new FakeClock('2026-12-16T00:00:00.000Z'),
        idGen: new SequentialIdGen(),
        metrics: noopMetrics,
        auth: makeDemoAuth({ secret: 'test-secret-not-a-real-one' }),
        directory: forbidden<Directory>('the directory'),
        notifier: forbidden<Notifier>('the notifier'),
        storage: forbidden<Storage>('storage'),
        weather: forbidden<WeatherSource>('the weather service'),
        claimTtlSeconds: 900,
        uploadUrlTtlSeconds: 300,
        downloadUrlTtlSeconds: 900,
        shortageWaitMinutes: 2,
        jobsEnabled: false,
        allowDemoReset: false,
      },
      logLevel: 'silent',
    });
  });

  afterAll(async () => {
    await app.close();
  });

  it('returns ok and the environment', async () => {
    const res = await app.inject({ method: 'GET', url: '/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      ok: true,
      env: 'local',
      time: '2026-12-16T00:00:00.000Z',
    });
  });
});
