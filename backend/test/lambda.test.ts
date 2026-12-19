/**
 * Phase 8: the Lambda entry points.
 *
 *  - API: the SAME Fastify app behind @fastify/aws-lambda, HTTP API payload v2.
 *    Built once and reused across warm invocations.
 *  - Jobs: three tiny handlers that call the SAME core jobs as node-cron and
 *    POST /admin/jobs/:name/run.
 *  - composition: the only module that knows both adapter sets.
 */

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { APIGatewayProxyEventV2 } from 'aws-lambda';
import { makeApiHandler } from '../src/lambda/api-handler.js';
import { makeJobHandler } from '../src/lambda/job-handler.js';
import { compose } from '../src/composition.js';
import { corsOrigins, loadConfig } from '../src/config.js';
import { buildApp } from '../src/http/app.js';
import { resetDemoData } from '../src/core/seed.js';
import { CognitoAuth } from '../src/adapters/aws/cognito-auth.js';
import { CognitoDirectory } from '../src/adapters/aws/cognito-directory.js';
import { LocalDirectory } from '../src/adapters/local/directory.js';
import { S3Storage } from '../src/adapters/aws/storage.js';
import { SnsNotifier } from '../src/adapters/aws/notifier.js';
import { EmfMetrics } from '../src/adapters/aws/emf-metrics.js';
import { LocalStorage } from '../src/adapters/local/storage.js';
import type { DynamoDb } from '../src/adapters/local/db.js';
import { makeTestApp, makeTestDb, type TestApp } from './helpers.js';
import { AWS_ENV } from './aws-env.js';

function v2Event(
  method: string,
  path: string,
  headers: Record<string, string> = {},
  body?: string,
): APIGatewayProxyEventV2 {
  return {
    version: '2.0',
    routeKey: '$default',
    rawPath: path,
    rawQueryString: '',
    headers: { host: 'abc.execute-api.ap-south-1.amazonaws.com', ...headers },
    requestContext: {
      accountId: '123456789012',
      apiId: 'abc',
      domainName: 'abc.execute-api.ap-south-1.amazonaws.com',
      domainPrefix: 'abc',
      http: { method, path, protocol: 'HTTP/1.1', sourceIp: '203.0.113.9', userAgent: 'test' },
      requestId: 'r-1',
      routeKey: '$default',
      stage: '$default',
      time: '18/Dec/2026:10:00:00 +0000',
      timeEpoch: 0,
    },
    isBase64Encoded: false,
    ...(body !== undefined ? { body } : {}),
  };
}

const ctx = {} as never;

let h: { db: DynamoDb; cleanup: () => Promise<void> };
let t: TestApp;

beforeAll(async () => {
  h = await makeTestDb('lambda');
  t = await makeTestApp({ db: h.db, tag: 'lambda' });
  await resetDemoData(h.db);
});

afterAll(async () => {
  await t.close();
  await h.cleanup();
});

describe('API handler (@fastify/aws-lambda, payload v2)', () => {
  it('answers through the same Fastify app and builds it once across invocations', async () => {
    const build = vi.fn(async () => t.app);
    const handler = makeApiHandler(build);

    const first = await handler(v2Event('GET', '/health'), ctx);
    const second = await handler(v2Event('GET', '/health'), ctx);

    expect(first.statusCode).toBe(200);
    expect(JSON.parse(first.body!)).toMatchObject({ ok: true });
    expect(second.statusCode).toBe(200);
    expect(build).toHaveBeenCalledTimes(1);
  });

  it('builds once even when the first invocations arrive together', async () => {
    const build = vi.fn(async () => t.app);
    const handler = makeApiHandler(build);
    await Promise.all([1, 2, 3].map(() => handler(v2Event('GET', '/health'), ctx)));
    expect(build).toHaveBeenCalledTimes(1);
  });

  it('passes the Authorization header and the JSON body through', async () => {
    const handler = makeApiHandler(async () => t.app);
    const headers = {
      ...(await t.authHeader('vol-demo', 'volunteer')),
      'content-type': 'application/json',
    };

    const me = await handler(v2Event('GET', '/auth/me', headers), ctx);
    expect(me.statusCode).toBe(200);
    expect(JSON.parse(me.body!)).toMatchObject({ userId: 'vol-demo', role: 'volunteer' });

    const claim = await handler(
      v2Event(
        'POST',
        '/claims',
        headers,
        JSON.stringify({
          claimId: 'c-lambda-1',
          requestId: 'req-a-blanket',
          centreId: 'centre-north',
          qty: 1,
        }),
      ),
      ctx,
    );
    expect(claim.statusCode, claim.body).toBe(201);
  });

  it('is a 401 without a token, as through the gateway', async () => {
    const handler = makeApiHandler(async () => t.app);
    expect((await handler(v2Event('GET', '/tasks'), ctx)).statusCode).toBe(401);
  });
});

describe('job handlers', () => {
  it('runs the same core job and returns its summary', async () => {
    const getDeps = vi.fn(async () => ({
      db: h.db,
      clock: { now: () => Date.now(), nowIso: () => new Date().toISOString() },
      idGen: { next: () => `id-${Math.random().toString(36).slice(2)}` },
      metrics: { count: () => {}, duration: () => {} },
      notifier: { send: async () => {}, sendMany: async () => {} },
      weather: { mode: 'mock' as const, currentTempC: async () => 3 },
      shortageWaitMinutes: 60,
    }));
    for (const name of ['expireClaims', 'updateWeather', 'checkShortages'] as const) {
      const handler = makeJobHandler(name, getDeps);
      const summary = await handler();
      expect(summary.job).toBe(name);
      expect(summary.examined).toBeGreaterThanOrEqual(0);
    }
  });

  it('refuses an unknown job at load time, not at 3am', () => {
    expect(() => makeJobHandler('noSuchJob' as never, async () => ({}) as never)).toThrow(
      /noSuchJob/,
    );
  });

  it('lets a job failure fail the invocation, so the Errors alarm sees it', async () => {
    const handler = makeJobHandler('expireClaims', async () => {
      throw new Error('table gone');
    });
    await expect(handler()).rejects.toThrow('table gone');
  });
});

describe('composition: the only file that knows both adapter sets', () => {
  it('APP_ENV=aws wires Cognito, S3, SNS and EMF, and no local file server', async () => {
    const c = await compose(loadConfig(AWS_ENV), { log: () => {} });
    expect(c.deps.env).toBe('aws');
    expect(c.deps.auth).toBeInstanceOf(CognitoAuth);
    expect(c.deps.storage).toBeInstanceOf(S3Storage);
    expect(c.deps.notifier).toBeInstanceOf(SnsNotifier);
    expect(c.deps.metrics).toBeInstanceOf(EmfMetrics);
    expect(c.deps.files).toBeUndefined();
    // Self sign-up on AWS: approvals go to Cognito; no local password store.
    expect(c.deps.directory).toBeInstanceOf(CognitoDirectory);
    expect(c.deps.localAccounts).toBeUndefined();
    expect(c.deps.weather.mode).toBe('live');
    expect(c.deps.setWeatherOverride).toBeTypeOf('function');
    expect(c.deps.allowDemoReset).toBe(false);
    c.destroy();
  });

  it('APP_ENV=local wires the demo verifier, disk storage and its file server', async () => {
    const c = await compose(loadConfig({ APP_ENV: 'local', JOBS_ENABLED: 'false' }), {
      log: () => {},
      ensureTable: false,
    });
    expect(c.deps.env).toBe('local');
    expect(c.deps.auth.kind).toBe('demo');
    expect(c.deps.storage).toBeInstanceOf(LocalStorage);
    expect(c.deps.files).toBe(c.deps.storage);
    expect(c.deps.directory).toBeInstanceOf(LocalDirectory);
    expect(c.deps.localAccounts).toBeDefined();
    expect(c.deps.weather.mode).toBe('mock');
    c.destroy();
  });
});

/*
 * Phase 9: the live smoke test found the browser preflight answered 401. The
 * HTTP API's only catch-all route is ANY /{proxy+} with the JWT authorizer,
 * and ANY matches OPTIONS, so the authorizer ran before API Gateway's CORS
 * handling. template.yaml now adds OPTIONS /{proxy+} with no authorizer, which
 * sends preflights here. This pins what the Lambda then does with them: the
 * real AWS composition answers a preflight with no token, for CORS_ORIGIN only.
 */
describe('Phase 9: CORS preflight reaches the Lambda without a token', () => {
  const preflight = (origin: string) =>
    v2Event('OPTIONS', '/claims', {
      origin,
      'access-control-request-method': 'POST',
      'access-control-request-headers': 'authorization,content-type',
    });

  it('answers 204 with the allowed origin, and no allow-origin for any other', async () => {
    const cfg = loadConfig(AWS_ENV);
    const c = await compose(cfg, { log: () => {} });
    const handler = makeApiHandler(() =>
      buildApp({ deps: c.deps, corsOrigins: corsOrigins(cfg), logLevel: 'fatal' }),
    );
    try {
      const ok = await handler(preflight(AWS_ENV.CORS_ORIGIN!), ctx);
      expect(ok.statusCode).toBe(204);
      expect(ok.headers?.['access-control-allow-origin']).toBe(AWS_ENV.CORS_ORIGIN);

      const evil = await handler(preflight('https://evil.example'), ctx);
      expect(evil.statusCode).not.toBe(401);
      expect(evil.headers?.['access-control-allow-origin']).toBeUndefined();
    } finally {
      c.destroy();
    }
  });
});
