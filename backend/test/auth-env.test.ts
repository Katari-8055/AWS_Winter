/**
 * Phase 7.6 BLOCKER 1: token verification follows APP_ENV.
 *
 * The pre-flight audit forged an admin token with the published local default
 * secret and got 200 on /admin/stock, because server.ts wired the demo verifier
 * whatever APP_ENV said. These tests pin the fix at every layer: config refuses
 * the default secret off-local, composition refuses to build a demo verifier on
 * AWS, buildApp refuses one if handed it anyway, and every protected route
 * answers 401 to the forged token.
 */

import { describe, expect, it, vi } from 'vitest';
import { SignJWT } from 'jose';
import { loadConfig } from '../src/config.js';
import { buildApp, type RegisteredRoute } from '../src/http/app.js';
import { composeAuth } from '../src/http/compose-auth.js';
import { makeDemoAuth, DEMO_ISSUER, DEMO_AUDIENCE } from '../src/adapters/local/demo-auth.js';
import type { AppDeps } from '../src/http/deps.js';
import type { Auth } from '../src/ports/auth.js';
import { makeExternalTestAuth } from './helpers.js';

const OLD_DEFAULT = 'local-dev-only-not-a-secret';

const awsEnv = {
  APP_ENV: 'aws',
  AWS_REGION: 'ap-south-1',
  STORAGE_SIGNING_SECRET: 'a-real-secret-from-secrets-manager',
  DEMO_JWT_SECRET: 'a-different-real-secret-for-demo-tokens',
  CORS_ORIGIN: 'https://winterrelief.example',
  // Phase 8: the AWS adapters' resources are required on AWS.
  COGNITO_USER_POOL_ID: 'ap-south-1_AbCdEf123',
  COGNITO_CLIENT_ID: '1example23456789abcdefghij',
  PROOF_BUCKET: 'winterrelief-proofs-123456789012',
  ALERT_TOPIC_ARN: 'arn:aws:sns:ap-south-1:123456789012:winterrelief-alerts',
} as NodeJS.ProcessEnv;

/** Anything a route touches before auth would throw here and surface as a 500. */
const explode = new Proxy(
  {},
  {
    get: () => () => {
      throw new Error('a protected route did work before verifying the token');
    },
  },
);

function depsFor(env: 'local' | 'aws', auth: Auth): AppDeps {
  return {
    env,
    db: explode as never,
    clock: explode as never,
    idGen: explode as never,
    metrics: explode as never,
    auth,
    directory: explode as never,
    notifier: explode as never,
    storage: explode as never,
    claimTtlSeconds: 900,
    uploadUrlTtlSeconds: 300,
    downloadUrlTtlSeconds: 900,
    weather: explode as never,
    shortageWaitMinutes: 2,
    jobsEnabled: false,
    allowDemoReset: false,
  };
}

async function forgedAdminToken(): Promise<string> {
  return new SignJWT({ role: 'admin' })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject('nobody-at-all')
    .setIssuer(DEMO_ISSUER)
    .setAudience(DEMO_AUDIENCE)
    .setIssuedAt()
    .setExpirationTime('1h')
    .sign(new TextEncoder().encode(OLD_DEFAULT));
}

/** Routes that are public by design. Everything else must demand a valid token. */
const PUBLIC = new Set(['GET /health']);

describe('config refuses demo-token secrets off-local', () => {
  // Rewritten in Phase 8 (owner's decision 1): the demo verifier is refused on
  // AWS whatever the secret, so the secret is not needed there. The published
  // default is still refused if someone sets it (next test), and a forged HS256
  // token is still a 401 on every protected route (below, unchanged).
  it('does not need DEMO_JWT_SECRET on AWS', () => {
    const { DEMO_JWT_SECRET: _omit, ...env } = awsEnv;
    expect(loadConfig(env).APP_ENV).toBe('aws');
  });

  it('throws on AWS when DEMO_JWT_SECRET is the published default', () => {
    expect(() => loadConfig({ ...awsEnv, DEMO_JWT_SECRET: OLD_DEFAULT })).toThrow(
      /DEMO_JWT_SECRET/,
    );
  });

  it('accepts an AWS config with real secrets', () => {
    expect(loadConfig(awsEnv).APP_ENV).toBe('aws');
  });

  it('still allows the default locally', () => {
    expect(loadConfig({ APP_ENV: 'local' }).DEMO_JWT_SECRET).toBe(OLD_DEFAULT);
  });
});

describe('composeAuth', () => {
  it('builds the demo verifier locally, and warns when the secret is the default', () => {
    const warn = vi.fn();
    const auth = composeAuth(loadConfig({ APP_ENV: 'local' }), { warn });
    expect(auth.kind).toBe('demo');
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/DEMO_JWT_SECRET/));
  });

  it('does not warn locally when a real secret is set', () => {
    const warn = vi.fn();
    composeAuth(loadConfig({ APP_ENV: 'local', DEMO_JWT_SECRET: 'my-own-local-secret' }), {
      warn,
    });
    expect(warn).not.toHaveBeenCalled();
  });

  it('refuses to start on AWS without an external verifier', () => {
    expect(() => composeAuth(loadConfig(awsEnv), { warn: () => {} })).toThrow(/Cognito|AWS/);
  });

  it('never hands back the demo verifier on AWS', () => {
    const external = makeExternalTestAuth();
    const auth = composeAuth(loadConfig(awsEnv), { warn: () => {}, aws: external.auth });
    expect(auth).toBe(external.auth);
    expect(auth.kind).not.toBe('demo');
    expect(auth.issueDemoToken).toBeUndefined();
  });

  it('refuses a demo verifier smuggled in as the AWS one', () => {
    const demo = makeDemoAuth({ secret: 'whatever-secret' });
    expect(() => composeAuth(loadConfig(awsEnv), { warn: () => {}, aws: demo })).toThrow(/demo/i);
  });
});

describe('buildApp on AWS', () => {
  it('refuses the demo verifier outright', async () => {
    await expect(
      buildApp({ deps: depsFor('aws', makeDemoAuth({ secret: OLD_DEFAULT })), logLevel: 'silent' }),
    ).rejects.toThrow(/demo/i);
  });

  it('does not register /auth/demo-login at all', async () => {
    const routes: RegisteredRoute[] = [];
    const app = await buildApp({
      deps: depsFor('aws', makeExternalTestAuth().auth),
      logLevel: 'silent',
      onRoute: (r) => routes.push(r),
    });
    expect(routes.some((r) => r.url === '/auth/demo-login')).toBe(false);
    expect(app.hasRoute({ method: 'POST', url: '/auth/demo-login' })).toBe(false);
    await app.close();
  });

  it('answers 401 to a forged HS256 admin token on EVERY protected route', async () => {
    const routes: RegisteredRoute[] = [];
    const app = await buildApp({
      deps: depsFor('aws', makeExternalTestAuth().auth),
      logLevel: 'silent',
      onRoute: (r) => routes.push(r),
    });
    const token = await forgedAdminToken();

    const protectedRoutes = routes.filter(
      (r) => r.method !== 'HEAD' && r.method !== 'OPTIONS' && !PUBLIC.has(`${r.method} ${r.url}`),
    );
    // A vacuous pass would be worse than a failure.
    // 31 AWS routes (no demo-login, no local-storage) minus the public /health.
    // Phase 8: + POST /admin/lab/burst (29 -> 30), the same route the matrix
    // test counts (33 -> 34). Still an exact count, still every route probed.
    // Self sign-up: + GET /registrations/me, POST /registrations, and the
    // admin list / approve / reject (30 -> 35). The 5 /auth/local/* routes
    // exist only on APP_ENV=local, so they are not here.
    expect(protectedRoutes.length).toBe(35);

    const wrong: string[] = [];
    for (const r of protectedRoutes) {
      const url = r.url.replace(/:[A-Za-z]+/g, 'probe-id').replace('*', 'probe');
      const res = await app.inject({
        method: r.method as 'GET',
        url,
        headers: { authorization: `Bearer ${token}` },
        ...(r.method === 'GET' ? {} : { payload: {} }),
      });
      if (res.statusCode !== 401) wrong.push(`${r.method} ${r.url} -> ${res.statusCode}`);
    }
    expect(wrong).toEqual([]);
    await app.close();
  });

  it('the same forged token is also refused locally, where the secret is not the default', async () => {
    const app = await buildApp({
      deps: depsFor('local', makeDemoAuth({ secret: 'a-local-secret-nobody-published' })),
      logLevel: 'silent',
    });
    const res = await app.inject({
      method: 'GET',
      url: '/admin/stock',
      headers: { authorization: `Bearer ${await forgedAdminToken()}` },
    });
    expect(res.statusCode).toBe(401);
    await app.close();
  });

  it('a genuine token from the external verifier is accepted on AWS', async () => {
    const external = makeExternalTestAuth();
    const app = await buildApp({ deps: depsFor('aws', external.auth), logLevel: 'silent' });
    // /auth/me touches no port, so it proves the token path end to end.
    const token = await external.issue({ userId: 'cognito-sub-1', role: 'volunteer' });
    const res = await app.inject({
      method: 'GET',
      url: '/auth/me',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ userId: 'cognito-sub-1', role: 'volunteer' });
    await app.close();
  });
});
