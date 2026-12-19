/**
 * docs/AUTH_MATRIX.md is the policy; this file holds the code to it.
 *
 * Phase 8: moved here from auth-matrix.test.ts, unchanged, so the SAME probes
 * and expectations also run with APP_ENV=aws and real Cognito-shaped tokens
 * through the Cognito verifier (auth-matrix-aws.test.ts). In aws mode the two
 * "local only" rows are not fired (they do not exist there; the local run
 * checks that), and the route-table checks run in the local suite only.
 *
 *  1. Every route Fastify registers has a row, and every row is a real route.
 *  2. Every row x caller answers exactly the status the matrix says, fired at
 *     real DynamoDB Local with freshly seeded sample data.
 *  3. On APP_ENV=aws exactly the "local only" rows are absent.
 *
 * Probes are defined here, keyed by "METHOD PATH PROBE". A row with no probe
 * fails, so the matrix cannot grow a row nobody checks.
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { DynamoDb } from '../src/adapters/local/db.js';
import { buildApp, type RegisteredRoute } from '../src/http/app.js';
import { resetDemoData } from '../src/core/seed.js';
import { registrationToRow } from '../src/core/rows.js';
import type { Principal } from '../src/ports/auth.js';
import { makeExternalTestAuth, makeTestApp, makeTestDb, type TestApp } from './helpers.js';
import type { LocalStorage } from '../src/adapters/local/storage.js';
import { makeCognitoTestKit } from './cognito-tokens.js';

export type MatrixMode = 'local' | 'aws';

const NOW_SEED = { now: new Date().toISOString() };
/** Meets the Cognito password policy the local accounts copy. */
const MX_PASSWORD = 'MatrixPassw0rd!';
const MATRIX = fileURLToPath(new URL('../../docs/AUTH_MATRIX.md', import.meta.url));

const CALLERS = ['volunteer', 'shelter', 'centre', 'admin', 'anonymous'] as const;
type Caller = (typeof CALLERS)[number];

const WHO: Record<Exclude<Caller, 'anonymous'>, Principal> = {
  volunteer: { userId: 'vol-demo', role: 'volunteer' },
  shelter: { userId: 'shelter-demo', role: 'shelter', orgId: 'shelter-a' },
  centre: { userId: 'centre-demo', role: 'centre', orgId: 'centre-north' },
  admin: { userId: 'admin-demo', role: 'admin' },
};
// Other parties used only to build fixtures.
const VOL2: Principal = { userId: 'vol-demo-2', role: 'volunteer' };
const CENTRE_S: Principal = { userId: 'centre-s-user', role: 'centre', orgId: 'centre-south' };

interface Row {
  method: string;
  path: string;
  probe: string;
  expected: Record<Caller, number>;
  rule: string;
}

function readMatrix(): Row[] {
  const text = readFileSync(MATRIX, 'utf8');
  const body = text.split('<!-- matrix:start -->')[1]?.split('<!-- matrix:end -->')[0];
  if (!body) throw new Error('AUTH_MATRIX.md has no matrix:start/end block');
  return body
    .split('\n')
    .filter((l) => l.startsWith('|'))
    .map((l) =>
      l
        .split('|')
        .slice(1, -1)
        .map((c) => c.trim()),
    )
    .filter((cells) => /^(GET|POST|PUT|PATCH|DELETE)$/.test(cells[0] ?? ''))
    .map((c) => ({
      method: c[0]!,
      path: c[1]!.replace(/\\\*/g, '*'),
      probe: c[2]!,
      expected: {
        volunteer: Number(c[3]),
        shelter: Number(c[4]),
        centre: Number(c[5]),
        admin: Number(c[6]),
        anonymous: Number(c[7]),
      },
      rule: c[8] ?? '',
    }));
}

interface Fire {
  method: string;
  url: string;
  payload?: unknown;
  headers?: Record<string, string>;
}
interface Probe {
  /** Build the fixture once per row (after a fresh seed). */
  setup?: () => Promise<Record<string, string>>;
  /** The request a given caller fires. */
  fire: (ctx: Record<string, string>, caller: Caller) => Fire;
}

export function describeAuthMatrix(mode: MatrixMode): void {
  describe(
    mode === 'local'
      ? 'auth matrix (docs/AUTH_MATRIX.md)'
      : 'auth matrix on APP_ENV=aws with Cognito tokens (docs/AUTH_MATRIX.md)',
    () => {
      let db: DynamoDb;
      let cleanup: () => Promise<void>;
      let t: TestApp;
      const routes: RegisteredRoute[] = [];
      const rows = readMatrix();
      let n = 0;

      beforeAll(async () => {
        ({ db, cleanup } = await makeTestDb('auth-matrix'));
        if (mode === 'local') {
          t = await makeTestApp({ db, tag: 'matrix', allowDemoReset: true });
        } else {
          // The real Cognito verifier (aws-jwt-verify) on Cognito-shaped ID tokens.
          const kit = await makeCognitoTestKit();
          t = await makeTestApp({
            db,
            tag: 'matrix-aws',
            allowDemoReset: true,
            env: 'aws',
            externalAuth: {
              auth: kit.auth,
              issue: (p) =>
                kit.mint({
                  sub: p.userId,
                  groups: [p.role],
                  ...(p.orgId ? { orgId: p.orgId } : {}),
                }),
            },
            // No /local-storage routes on AWS; fixtures write the photo directly.
            serveFiles: false,
          });
        }
        // Enumerate the same route table through the onRoute hook on a local build.
        const probeApp = await buildApp({
          deps: localDepsFor(),
          logLevel: 'silent',
          onRoute: (r) => routes.push(r),
        });
        await probeApp.close();
      });

      afterAll(async () => {
        await t.close();
        await cleanup();
      });

      /** A deps object good enough to register routes (nothing is called). */
      function localDepsFor() {
        const unused = new Proxy({}, { get: () => () => Promise.reject(new Error('unused')) });
        return {
          env: 'local' as const,
          db: unused as never,
          clock: unused as never,
          idGen: unused as never,
          metrics: unused as never,
          auth: t.auth,
          directory: unused as never,
          localAccounts: unused as never,
          notifier: unused as never,
          storage: unused as never,
          files: unused as never,
          claimTtlSeconds: 900,
          uploadUrlTtlSeconds: 300,
          downloadUrlTtlSeconds: 900,
          weather: unused as never,
          shortageWaitMinutes: 2,
          jobsEnabled: false,
          allowDemoReset: true,
        };
      }

      /* ----------------------------------------------------- fixture helpers */

      async function as(p: Principal, f: Fire) {
        const res = await t.app.inject({
          method: f.method as 'GET',
          url: f.url,
          headers: { ...(await t.authHeader(p.userId, p.role, p.orgId)), ...(f.headers ?? {}) },
          ...(f.payload !== undefined ? { payload: f.payload as object } : {}),
        });
        if (res.statusCode >= 300) {
          throw new Error(`fixture step ${f.method} ${f.url} -> ${res.statusCode} ${res.body}`);
        }
        return res.json();
      }

      async function claim(by: Principal, reqId: string, centreId: string): Promise<string> {
        const claimId = `mx-${++n}`;
        await as(by, {
          method: 'POST',
          url: '/claims',
          payload: { claimId, requestId: reqId, centreId, qty: 1 },
        });
        return claimId;
      }
      const step = (by: Principal, id: string, status: string, proofKey?: string) =>
        as(by, {
          method: 'PATCH',
          url: `/claims/${id}/status`,
          payload: { status, ...(proofKey ? { proofKey } : {}) },
        });

      /** Claim -> picked up -> in transit -> photo -> delivered, all through the API. */
      async function delivered(vol: Principal, centre: Principal, reqId: string): Promise<string> {
        const id = await claim(vol, reqId, centre.orgId!);
        await step(centre, id, 'PICKED_UP');
        await step(vol, id, 'IN_TRANSIT');
        const up = await as(vol, {
          method: 'POST',
          url: '/uploads/proof-url',
          payload: { claimId: id, contentType: 'image/jpeg' },
        });
        const photo = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70, 0, 1]);
        if (mode === 'aws') {
          // On AWS the browser PUTs to S3, never through the API.
          const refused = await (t.storage as LocalStorage).write(up.key, photo, 'image/jpeg');
          if (refused) throw new Error(`proof write refused: ${refused}`);
        } else {
          const url = new URL(up.url);
          const put = await t.app.inject({
            method: 'PUT',
            url: url.pathname + url.search,
            headers: { 'content-type': 'image/jpeg' },
            payload: photo,
          });
          if (put.statusCode !== 200) throw new Error(`proof PUT ${put.statusCode} ${put.body}`);
        }
        await step(vol, id, 'DELIVERED', up.key);
        return id;
      }

      /** A request with no token at all (the local account routes ignore one anyway). */
      async function anonymous(method: string, url: string, payload: unknown) {
        const res = await t.app.inject({ method: method as 'POST', url, payload: payload as object });
        if (res.statusCode >= 300) {
          throw new Error(`fixture step ${method} ${url} -> ${res.statusCode} ${res.body}`);
        }
        return res.json();
      }

      /** Signs up a local account; returns the emailed code. */
      async function localSignUp(email = `mx-${++n}@example.test`): Promise<string> {
        const body = await anonymous('POST', '/auth/local/signup', {
          email,
          password: MX_PASSWORD,
          name: 'Matrix Person',
        });
        return mode === 'local' ? (body.devCode as string) : email;
      }

      /** A PENDING sign-up, written straight to the table. */
      async function pendingRegistration(): Promise<string> {
        const userId = `mx-reg-${++n}`;
        const now = new Date().toISOString();
        await db.put(
          registrationToRow({
            userId,
            loginName: userId,
            email: `${userId}@example.test`,
            role: 'shelter',
            name: 'Matrix Person',
            phone: '+91 98100 00000',
            area: 'Okhla',
            lat: 28.53,
            lng: 77.27,
            orgName: 'Matrix Shelter',
            address: '1 Matrix Road',
            status: 'PENDING',
            createdAt: now,
            updatedAt: now,
          }),
        );
        return userId;
      }

      /* --------------------------------------------------------------- probes */

      const simple = (method: string, url: string, payload?: unknown): Probe => ({
        fire: () => ({ method, url, ...(payload !== undefined ? { payload } : {}) }),
      });

      const PROBES: Record<string, Probe> = {
        'GET /health -': simple('GET', '/health'),
        'POST /auth/demo-login -': simple('POST', '/auth/demo-login', { userId: 'vol-demo' }),
        'GET /auth/me -': simple('GET', '/auth/me'),
        'POST /auth/local/signup -': {
          fire: (_ctx, caller) => ({
            method: 'POST',
            url: '/auth/local/signup',
            payload: { email: `mx-${caller}-${++n}@example.test`, password: MX_PASSWORD, name: 'Matrix Person' },
          }),
        },
        'POST /auth/local/resend -': {
          setup: async () => {
            // localSignUp returns the code, not the email: pick the email here.
            const email = `mx-resend-${++n}@example.test`;
            await localSignUp(email);
            return { email };
          },
          fire: (ctx) => ({ method: 'POST', url: '/auth/local/resend', payload: { email: ctx.email } }),
        },
        'POST /auth/local/confirm -': {
          setup: async () => {
            const email = `mx-confirm-${++n}@example.test`;
            const code = await localSignUp(email);
            return { email, code };
          },
          fire: (ctx) => ({
            method: 'POST',
            url: '/auth/local/confirm',
            payload: { email: ctx.email, code: ctx.code },
          }),
        },
        'POST /auth/local/login -': {
          setup: async () => {
            const email = `mx-login-${++n}@example.test`;
            const code = await localSignUp(email);
            await anonymous('POST', '/auth/local/confirm', { email, code });
            return { email };
          },
          fire: (ctx) => ({
            method: 'POST',
            url: '/auth/local/login',
            payload: { email: ctx.email, password: MX_PASSWORD },
          }),
        },
        'POST /auth/local/refresh -': simple('POST', '/auth/local/refresh', {}),
        'GET /registrations/me -': simple('GET', '/registrations/me'),
        'POST /registrations -': simple('POST', '/registrations', {
          role: 'volunteer',
          name: 'Matrix Person',
          phone: '+91 98100 00000',
          area: 'Okhla',
          lat: 28.53,
          lng: 77.27,
        }),
        'GET /admin/registrations -': simple('GET', '/admin/registrations'),
        'POST /admin/registrations/:userId/approve pending': {
          setup: async () => ({ id: await pendingRegistration() }),
          fire: (ctx) => ({ method: 'POST', url: `/admin/registrations/${ctx.id}/approve`, payload: {} }),
        },
        'POST /admin/registrations/:userId/reject pending': {
          setup: async () => ({ id: await pendingRegistration() }),
          fire: (ctx) => ({
            method: 'POST',
            url: `/admin/registrations/${ctx.id}/reject`,
            payload: { reason: 'matrix' },
          }),
        },
        'GET /activity -': simple('GET', '/activity'),
        'GET /stats -': simple('GET', '/stats'),
        'GET /catalog -': simple('GET', '/catalog'),
        'GET /orgs -': simple('GET', '/orgs'),
        'PATCH /orgs/:id/verify other-org': simple('PATCH', '/orgs/shelter-b/verify', {
          verified: true,
        }),
        'GET /tasks -': simple('GET', '/tasks'),
        'POST /claims -': {
          fire: (_ctx, caller) => ({
            method: 'POST',
            url: '/claims',
            payload: {
              claimId: `mx-new-${caller}-${++n}`,
              requestId: 'req-a-blanket',
              centreId: 'centre-north',
              qty: 1,
            },
          }),
        },
        'GET /claims -': simple('GET', '/claims'),
        'PATCH /claims/:id/status pickup-own': {
          setup: async () => ({ id: await claim(WHO.volunteer, 'req-a-blanket', 'centre-north') }),
          fire: (ctx) => ({
            method: 'PATCH',
            url: `/claims/${ctx.id}/status`,
            payload: { status: 'PICKED_UP' },
          }),
        },
        'PATCH /claims/:id/status pickup-other-centre': {
          setup: async () => ({ id: await claim(WHO.volunteer, 'req-a-blanket', 'centre-south') }),
          fire: (ctx) => ({
            method: 'PATCH',
            url: `/claims/${ctx.id}/status`,
            payload: { status: 'PICKED_UP' },
          }),
        },
        'PATCH /claims/:id/status transit-other-volunteer': {
          setup: async () => {
            const id = await claim(VOL2, 'req-a-blanket', 'centre-north');
            await step(WHO.centre, id, 'PICKED_UP');
            return { id };
          },
          fire: (ctx) => ({
            method: 'PATCH',
            url: `/claims/${ctx.id}/status`,
            payload: { status: 'IN_TRANSIT' },
          }),
        },
        'PATCH /claims/:id/status confirm-other-shelter': {
          setup: async () => ({ id: await delivered(VOL2, CENTRE_S, 'req-b-blanket') }),
          fire: (ctx) => ({
            method: 'PATCH',
            url: `/claims/${ctx.id}/status`,
            payload: { status: 'CONFIRMED' },
          }),
        },
        'GET /claims/:id/proof-url own': {
          setup: async () => ({ id: await delivered(WHO.volunteer, WHO.centre, 'req-a-blanket') }),
          fire: (ctx) => ({ method: 'GET', url: `/claims/${ctx.id}/proof-url` }),
        },
        'GET /claims/:id/proof-url other-org': {
          setup: async () => ({ id: await delivered(VOL2, CENTRE_S, 'req-b-blanket') }),
          fire: (ctx) => ({ method: 'GET', url: `/claims/${ctx.id}/proof-url` }),
        },
        'POST /uploads/proof-url own': {
          setup: async () => {
            const id = await claim(WHO.volunteer, 'req-a-blanket', 'centre-north');
            await step(WHO.centre, id, 'PICKED_UP');
            await step(WHO.volunteer, id, 'IN_TRANSIT');
            return { id };
          },
          fire: (ctx) => ({
            method: 'POST',
            url: '/uploads/proof-url',
            payload: { claimId: ctx.id, contentType: 'image/jpeg' },
          }),
        },
        'POST /uploads/proof-url other-volunteer': {
          setup: async () => {
            const id = await claim(VOL2, 'req-a-blanket', 'centre-north');
            await step(WHO.centre, id, 'PICKED_UP');
            await step(VOL2, id, 'IN_TRANSIT');
            return { id };
          },
          fire: (ctx) => ({
            method: 'POST',
            url: '/uploads/proof-url',
            payload: { claimId: ctx.id, contentType: 'image/jpeg' },
          }),
        },
        'POST /centre/stock own': simple('POST', '/centre/stock', { itemId: 'BLANKET', delta: 1 }),
        'POST /centre/stock other-org': simple('POST', '/centre/stock', {
          itemId: 'BLANKET',
          delta: 1,
          centreId: 'centre-south',
        }),
        'GET /centre/stock own': simple('GET', '/centre/stock'),
        'GET /centre/stock other-org': simple('GET', '/centre/stock?centreId=centre-south'),
        'GET /centre/ledger own': simple('GET', '/centre/ledger'),
        'GET /centre/ledger other-org': simple('GET', '/centre/ledger?centreId=centre-south'),
        'POST /requests own': simple('POST', '/requests', {
          itemId: 'BLANKET',
          qtyNeeded: 5,
          urgency: 'LOW',
          peopleCount: 1,
        }),
        'POST /requests other-org': simple('POST', '/requests', {
          itemId: 'BLANKET',
          qtyNeeded: 5,
          urgency: 'LOW',
          peopleCount: 1,
          shelterId: 'shelter-b',
        }),
        'GET /requests -': simple('GET', '/requests'),
        'PATCH /requests/:id own': simple('PATCH', '/requests/req-a-blanket', { urgency: 'HIGH' }),
        'PATCH /requests/:id other-org': simple('PATCH', '/requests/req-b-blanket', {
          urgency: 'HIGH',
        }),
        'POST /requests/:id/cancel own': simple('POST', '/requests/req-a-blanket/cancel', {}),
        'POST /requests/:id/cancel other-org': simple('POST', '/requests/req-b-blanket/cancel', {}),
        'GET /notifications -': simple('GET', '/notifications'),
        'POST /notifications/read -': simple('POST', '/notifications/read', {}),
        'GET /admin/jobs -': simple('GET', '/admin/jobs'),
        'POST /admin/jobs/:name/run -': simple('POST', '/admin/jobs/expireClaims/run', {}),
        'GET /admin/stock -': simple('GET', '/admin/stock'),
        'GET /admin/deliveries -': simple('GET', '/admin/deliveries'),
        'POST /admin/weather/override -': simple('POST', '/admin/weather/override', {
          area: 'Okhla',
          tempC: 2,
        }),
        'POST /admin/reset-demo -': simple('POST', '/admin/reset-demo', {}),
        'POST /admin/lab/burst -': simple('POST', '/admin/lab/burst', {}),
        'POST /lab/reset -': simple('POST', '/lab/reset', {}),
        'GET /lab/state -': simple('GET', '/lab/state'),
        'PUT /local-storage/* unsigned': {
          fire: () => ({
            method: 'PUT',
            url: '/local-storage/proofs/mx-1/01JAAAAAAAAAAAAAAAAAAAAAAA.jpg',
            headers: { 'content-type': 'image/jpeg' },
            payload: Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
          }),
        },
        'GET /local-storage/* unsigned': {
          fire: () => ({
            method: 'GET',
            url: '/local-storage/proofs/mx-1/01JAAAAAAAAAAAAAAAAAAAAAAA.jpg',
          }),
        },
      };

      const keyOf = (r: { method: string; path: string; probe: string }) =>
        `${r.method} ${r.path} ${r.probe}`;

      /* ---------------------------------------------------------------- tests */

      it.skipIf(mode === 'aws')(
        'the matrix has a row for every registered route, and only for those',
        () => {
          const registered = new Set(
            routes
              .filter((r) => r.method !== 'HEAD' && r.method !== 'OPTIONS')
              .map((r) => `${r.method} ${r.url}`),
          );
          const documented = new Set(rows.map((r) => `${r.method} ${r.path}`));
          // Phase 8: + POST /admin/lab/burst. Registration: + 5 shared, + 5 local accounts.
          expect(registered.size, 'registered routes (local)').toBe(44);
          expect(
            [...registered].filter((r) => !documented.has(r)),
            'registered but not in the matrix',
          ).toEqual([]);
          expect(
            [...documented].filter((r) => !registered.has(r)),
            'in the matrix but not registered',
          ).toEqual([]);
        },
      );

      it('every matrix row has a probe, and every probe a row', () => {
        const rowKeys = new Set(rows.map(keyOf));
        expect(
          rows.map(keyOf).filter((key) => !PROBES[key]),
          'rows without a probe',
        ).toEqual([]);
        expect(
          Object.keys(PROBES).filter((key) => !rowKeys.has(key)),
          'probes without a row',
        ).toEqual([]);
      });

      it('every caller gets exactly the documented status on every row', async () => {
        const wrong: string[] = [];
        const skippedLocalOnly: string[] = [];
        for (const row of rows) {
          const probe = PROBES[keyOf(row)];
          if (!probe) continue; // reported by the test above
          if (mode === 'aws' && /local only/i.test(row.rule)) {
            skippedLocalOnly.push(keyOf(row));
            continue;
          }
          await resetDemoData(db, NOW_SEED);
          const ctx = probe.setup ? await probe.setup() : {};
          for (const caller of CALLERS) {
            const f = probe.fire(ctx, caller);
            const who = caller === 'anonymous' ? undefined : WHO[caller];
            const res = await t.app.inject({
              method: f.method as 'GET',
              url: f.url,
              headers: {
                ...(who ? await t.authHeader(who.userId, who.role, who.orgId) : {}),
                ...(f.headers ?? {}),
              },
              ...(f.payload !== undefined ? { payload: f.payload as object } : {}),
            });
            if (res.statusCode !== row.expected[caller]) {
              wrong.push(
                `${keyOf(row)} as ${caller}: matrix says ${row.expected[caller]}, got ${res.statusCode} ${res.body.slice(0, 120)}`,
              );
            }
          }
        }
        expect(wrong).toEqual([]);
        // Only the rows the matrix itself marks local only are left out on AWS.
        expect(skippedLocalOnly).toEqual(
          mode === 'aws'
            ? [
                'POST /auth/demo-login -',
                'POST /auth/local/signup -',
                'POST /auth/local/resend -',
                'POST /auth/local/confirm -',
                'POST /auth/local/login -',
                'POST /auth/local/refresh -',
                'PUT /local-storage/* unsigned',
                'GET /local-storage/* unsigned',
              ]
            : [],
        );
        // Every row wipes and reseeds the table, so the budget grows with the
        // matrix: about 30 s a row on a busy DynamoDB Local, never under 15 min.
      }, Math.max(900_000, rows.length * 30_000));

      it.skipIf(mode === 'aws')(
        'on APP_ENV=aws exactly the "local only" rows are absent',
        async () => {
          const awsRoutes: RegisteredRoute[] = [];
          const { files: _localOnly, localAccounts: _localAccounts, ...shared } = localDepsFor();
          const awsApp = await buildApp({
            deps: { ...shared, env: 'aws', auth: makeExternalTestAuth().auth },
            logLevel: 'silent',
            onRoute: (r) => awsRoutes.push(r),
          });
          await awsApp.close();
          const registered = new Set(awsRoutes.map((r) => `${r.method} ${r.url}`));
          const expected = new Set(
            rows.filter((r) => !/local only/i.test(r.rule)).map((r) => `${r.method} ${r.path}`),
          );
          const listed = [...registered].filter(
            (r) => !r.startsWith('HEAD ') && !r.startsWith('OPTIONS '),
          );
          expect(listed.sort()).toEqual([...expected].sort());
        },
      );
    },
  );
}
