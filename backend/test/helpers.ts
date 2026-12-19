/**
 * Test helpers.
 *
 * Every test FILE gets its own table so files can run in parallel without
 * interfering, and drops it afterwards.
 */

import { randomBytes } from 'node:crypto';
import { DynamoDb } from '../src/adapters/local/db.js';

export const TEST_ENDPOINT = process.env.DDB_ENDPOINT ?? 'http://localhost:8000';
export const TEST_REGION = process.env.AWS_REGION ?? 'ap-south-1';

export function uniqueTableName(tag: string): string {
  return `WinterRelief-test-${tag}-${randomBytes(4).toString('hex')}`;
}

export interface TestDb {
  db: DynamoDb;
  tableName: string;
  cleanup: () => Promise<void>;
}

export async function makeTestDb(tag: string): Promise<TestDb> {
  const tableName = uniqueTableName(tag);
  const db = new DynamoDb({
    tableName,
    region: TEST_REGION,
    endpoint: TEST_ENDPOINT,
    credentials: { accessKeyId: 'local', secretAccessKey: 'local' },
  });
  await db.ensureTable();
  return {
    db,
    tableName,
    cleanup: async () => {
      await db.dropTable();
      db.destroy();
    },
  };
}

/** Skips a DynamoDB-backed suite with a clear message when the local server is down. */
export async function dynamoLocalAvailable(): Promise<boolean> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1500);
    const res = await fetch(TEST_ENDPOINT, { signal: controller.signal });
    clearTimeout(timer);
    return res.status > 0;
  } catch {
    return false;
  }
}

/** Full scan, test-only: lets a test assert on the whole table. */
export async function scanAll(db: DynamoDb): Promise<Record<string, unknown>[]> {
  const { ScanCommand } = await import('@aws-sdk/lib-dynamodb');
  const out: Record<string, unknown>[] = [];
  let startKey: Record<string, unknown> | undefined;
  do {
    const res = await db.doc.send(
      new ScanCommand({
        TableName: db.tableName,
        ...(startKey ? { ExclusiveStartKey: startKey } : {}),
      }),
    );
    out.push(...((res.Items ?? []) as Record<string, unknown>[]));
    startKey = res.LastEvaluatedKey;
  } while (startKey);
  return out;
}

/** Stable "PK|SK" list, sorted, for comparing two table states. */
export function keyFingerprint(items: Record<string, unknown>[]): string[] {
  return items.map((i) => `${String(i.PK)}|${String(i.SK)}`).sort();
}

/* ------------------------------------------------------------------ app */

import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/http/app.js';
import type { AppDeps } from '../src/http/deps.js';
import { makeDemoAuth, type DemoAuth } from '../src/adapters/local/demo-auth.js';
import { systemClock } from '../src/adapters/local/system-clock.js';
import { ulidIdGen } from '../src/adapters/local/ulid-id-gen.js';
import type { Clock } from '../src/ports/clock.js';
import type { IdGen } from '../src/ports/id-gen.js';
import type { Metrics } from '../src/ports/metrics.js';
import type { Auth, Identity, Principal, Role } from '../src/ports/auth.js';
import type { Notifier, OutboundNotification } from '../src/ports/notifier.js';
import type { Storage } from '../src/ports/storage.js';
import type { WeatherSource } from '../src/ports/weather.js';
import { LocalStorage } from '../src/adapters/local/storage.js';
import { LocalNotifier } from '../src/adapters/local/notifier.js';
import { MockWeather } from '../src/adapters/local/mock-weather.js';
import { LocalDirectory } from '../src/adapters/local/directory.js';
import { LocalAccounts } from '../src/adapters/local/local-accounts.js';
import type { Directory } from '../src/ports/directory.js';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const TEST_JWT_SECRET = 'test-secret-not-a-real-one';

type AppDepsOverride = NonNullable<AppDeps['setWeatherOverride']>;

/** Metrics that remember what was emitted, so tests can assert on them. */
export class RecordingMetrics implements Metrics {
  readonly counts: { name: string; value: number; dimensions?: Record<string, string> }[] = [];
  readonly durations: { name: string; ms: number }[] = [];

  count(name: string, value = 1, dimensions?: Record<string, string>): void {
    this.counts.push({ name, value, ...(dimensions ? { dimensions } : {}) });
  }
  duration(name: string, ms: number): void {
    this.durations.push({ name, ms });
  }
  total(name: string): number {
    return this.counts.filter((c) => c.name === name).reduce((sum, c) => sum + c.value, 0);
  }
}

/** Notifier that keeps everything it sent AND writes the real NOTIF rows. */
export class RecordingNotifier implements Notifier {
  readonly sent: OutboundNotification[] = [];
  constructor(private readonly inner?: Notifier) {}

  async send(notification: OutboundNotification): Promise<void> {
    this.sent.push(notification);
    await this.inner?.send(notification);
  }

  async sendMany(notifications: OutboundNotification[]): Promise<void> {
    for (const n of notifications) await this.send(n);
  }

  forUser(userId: string): OutboundNotification[] {
    return this.sent.filter((n) => n.userId === userId);
  }
}

/** A LocalStorage rooted in a throwaway directory, one per test file. */
export function makeTestStorage(tag: string, clock: Clock): LocalStorage {
  return new LocalStorage({
    dir: join(tmpdir(), `winterrelief-test-${tag}-${randomBytes(4).toString('hex')}`),
    secret: 'test-storage-secret',
    baseUrl: 'http://api.test',
    clock,
  });
}

export interface TestApp {
  app: FastifyInstance;
  /** DemoAuth locally; the external stand-in when env is 'aws' (never demo there). */
  auth: Auth;
  metrics: RecordingMetrics;
  notifier: RecordingNotifier;
  storage: LocalStorage;
  /** The mock source, so a test can force a cold snap. */
  mockWeather: MockWeather;
  /** Lines the jobs logged during this test. */
  jobLogs: string[];
  /** The directory the app grants roles through (a LocalDirectory unless overridden). */
  directory: Directory;
  /** Local accounts (APP_ENV=local only); "emails" are captured in `mailLog`. */
  localAccounts?: LocalAccounts;
  mailLog: string[];
  /** Bearer token for one of the seeded demo users. */
  tokenFor: (principal: Principal) => Promise<string>;
  /** `Authorization` header for a seeded demo user id + role. */
  authHeader: (userId: string, role: Role, orgId?: string) => Promise<{ authorization: string }>;
  close: () => Promise<void>;
}

export async function makeTestApp(options: {
  db: DynamoDb;
  clock?: Clock;
  idGen?: IdGen;
  claimTtlSeconds?: number;
  env?: 'local' | 'aws';
  /** Defaults to a temp-directory LocalStorage; override to inject failures. */
  storage?: Storage;
  tag?: string;
  uploadUrlTtlSeconds?: number;
  downloadUrlTtlSeconds?: number;
  /** Defaults to MockWeather; override to inject a failing source. */
  weather?: WeatherSource;
  shortageWaitMinutes?: number;
  allowDemoReset?: boolean;
  /**
   * Phase 8: an external verifier and its token issuer (the Cognito test kit).
   * Defaults to the RS256 stand-in when env is 'aws'.
   */
  externalAuth?: { auth: Auth; issue: (principal: Principal) => Promise<string> };
  /** Mount the /local-storage routes (default true). Off for an AWS-shaped app. */
  serveFiles?: boolean;
  /** Defaults to the in-memory mock override; Phase 8 passes the DynamoDB-backed one. */
  setWeatherOverride?: AppDepsOverride;
  /** Capture request logs (level info) instead of silencing them. */
  logStream?: NodeJS.WritableStream;
  /** Defaults to a LocalDirectory; override to inject a failing provider. */
  directory?: Directory;
}): Promise<TestApp> {
  // APP_ENV=aws must never see the demo verifier (buildApp refuses it), so an
  // aws-mode test app gets the RS256 stand-in for Cognito instead.
  const demo: DemoAuth | undefined =
    options.env === 'aws' ? undefined : makeDemoAuth({ secret: TEST_JWT_SECRET });
  const external = demo ? undefined : (options.externalAuth ?? makeExternalTestAuth());
  const auth: Auth = demo ?? external!.auth;
  const metrics = new RecordingMetrics();
  const clock = options.clock ?? systemClock;
  const idGen = options.idGen ?? ulidIdGen;

  const storage = makeTestStorage(options.tag ?? 'app', clock);
  const notifier = new RecordingNotifier(
    new LocalNotifier({ db: options.db, clock, idGen, log: false }),
  );
  const mockWeather = new MockWeather();
  const weather = options.weather ?? mockWeather;
  // Captured rather than printed, so a test can assert a job logged a failure.
  const jobLogs: string[] = [];
  const directory = options.directory ?? new LocalDirectory();
  const mailLog: string[] = [];
  const localAccounts =
    (options.env ?? 'local') === 'local'
      ? new LocalAccounts({ db: options.db, clock, idGen, log: (m) => mailLog.push(m) })
      : undefined;

  const app = await buildApp({
    deps: {
      env: options.env ?? 'local',
      db: options.db,
      clock,
      idGen,
      metrics,
      auth,
      directory,
      ...(localAccounts ? { localAccounts } : {}),
      notifier,
      storage: options.storage ?? storage,
      ...(options.serveFiles === false ? {} : { files: storage }),
      claimTtlSeconds: options.claimTtlSeconds ?? 900,
      uploadUrlTtlSeconds: options.uploadUrlTtlSeconds ?? 300,
      downloadUrlTtlSeconds: options.downloadUrlTtlSeconds ?? 900,
      weather,
      shortageWaitMinutes: options.shortageWaitMinutes ?? 2,
      // No test may start a timer; jobs are driven explicitly.
      jobsEnabled: false,
      allowDemoReset: options.allowDemoReset ?? false,
      setWeatherOverride:
        options.setWeatherOverride ?? ((area, tempC) => mockWeather.setOverride(area, tempC)),
      jobLog: (message) => jobLogs.push(message),
    },
    logLevel: options.logStream ? 'info' : 'silent',
    ...(options.logStream ? { logStream: options.logStream } : {}),
  });

  const tokenFor = (principal: Principal) =>
    demo ? demo.issueDemoToken(principal) : external!.issue(principal);

  const authHeader = async (userId: string, role: Role, orgId?: string) => ({
    authorization: `Bearer ${await tokenFor({ userId, role, ...(orgId ? { orgId } : {}) })}`,
  });

  return {
    app,
    auth,
    metrics,
    notifier,
    storage,
    mockWeather,
    jobLogs,
    directory,
    ...(localAccounts ? { localAccounts } : {}),
    mailLog,
    tokenFor,
    authHeader,
    close: async () => {
      await app.close();
      await storage.deleteAll();
    },
  };
}

/** The seeded demo principals, by role. */
export const DEMO = {
  volunteer: { userId: 'vol-demo', role: 'volunteer' as const },
  shelter: { userId: 'shelter-demo', role: 'shelter' as const, orgId: 'shelter-a' },
  centre: { userId: 'centre-demo', role: 'centre' as const, orgId: 'centre-north' },
  admin: { userId: 'admin-demo', role: 'admin' as const },
};

/** Reads STATS.conflictsPrevented, defaulting to 0 when the row is absent. */
export async function conflictsPrevented(db: DynamoDb): Promise<number> {
  const { statsKey } = await import('../src/core/keys.js');
  const row = await db.get<{ conflictsPrevented?: number }>(statsKey());
  return row?.conflictsPrevented ?? 0;
}

/* ------------------------------------------------- the rule 8 invariant */

import * as keys from '../src/core/keys.js';
import { rowToClaim, rowToRequest } from '../src/core/rows.js';
import { expectedRemaining } from '../src/core/request-status.js';
import { ACTIVE_CLAIM_STATUSES } from '../src/core/types.js';
import { expect } from 'vitest';

export interface InvariantSnapshot {
  qtyNeeded: number;
  remaining: number;
  expected: number;
  activeQuantities: number[];
}

/**
 * AGENTS.md rule 8:
 *   remaining = qtyNeeded - Σ qty of claims in CLAIMED|PICKED_UP|IN_TRANSIT|DELIVERED|CONFIRMED
 *
 * Reconciliation breaks this briefly between its per-claim transactions, so call
 * it only once an operation has returned. Every reconcile and lifecycle test ends
 * with this.
 */
export async function assertRequestInvariant(
  db: DynamoDb,
  reqId: string,
): Promise<InvariantSnapshot> {
  const row = await db.get(keys.requestKey(reqId));
  expect(row, `request ${reqId} should exist`).toBeDefined();
  const request = rowToRequest(row);

  const claimRows = await db.queryAll({ index: 'GSI2', pk: keys.requestClaimsPartition(reqId) });
  const claims = claimRows.map(rowToClaim);
  const activeQuantities = claims
    .filter((c) => ACTIVE_CLAIM_STATUSES.includes(c.status))
    .map((c) => c.qty);

  const expected = expectedRemaining(request.qtyNeeded, activeQuantities);
  const held = activeQuantities.reduce((a, b) => a + b, 0);
  const because = `rule 8 invariant for ${reqId}: remaining ${request.remaining}, qtyNeeded ${request.qtyNeeded}, held ${held}`;

  if (expected >= 0) {
    expect(request.remaining, because).toBe(expected);
  } else {
    /*
     * Only reachable in a race where more was delivered than the shelter ended
     * up needing. `remaining` is a counter and cannot go negative, so its floor
     * is the honest answer; the discrepancy lives in confirmedQty, not here.
     */
    expect(request.remaining, `${because} (over-delivered, so remaining sits at its floor)`).toBe(
      0,
    );
  }
  expect(request.remaining, 'remaining must never go negative').toBeGreaterThanOrEqual(0);

  return {
    qtyNeeded: request.qtyNeeded,
    remaining: request.remaining,
    expected,
    activeQuantities,
  };
}

/** Stock must never go negative, in either column. */
export async function assertStockSane(db: DynamoDb, centreId: string, itemId: string) {
  const { rowToStock } = await import('../src/core/rows.js');
  const row = await db.get(keys.stockKey(centreId, itemId));
  expect(row, `stock ${centreId}/${itemId} should exist`).toBeDefined();
  const stock = rowToStock(row);
  expect(stock.available, 'available must never go negative').toBeGreaterThanOrEqual(0);
  expect(stock.reserved, 'reserved must never go negative').toBeGreaterThanOrEqual(0);
  return stock;
}

/* -------------------------------------------- Phase 7.6: external verifier */

import { SignJWT, generateKeyPair, jwtVerify } from 'jose';

const EXTERNAL_ISSUER = 'test-external-idp';

/**
 * A stand-in for Cognito: RS256 tokens from a key pair only this test holds.
 * Used wherever a test needs APP_ENV=aws, so the demo verifier never appears
 * there. A token signed with any HS256 secret is refused by construction.
 */
export function makeExternalTestAuth(): {
  auth: Auth;
  issue: (principal: Principal) => Promise<string>;
} {
  const keys = generateKeyPair('RS256');
  const auth: Auth = {
    kind: 'external',
    async verify(token: string): Promise<Principal> {
      const { publicKey } = await keys;
      try {
        const { payload } = await jwtVerify(token, publicKey, {
          algorithms: ['RS256'],
          issuer: EXTERNAL_ISSUER,
        });
        const role = payload.role as Role;
        if (!payload.sub || !role) throw new Error('incomplete token');
        return {
          userId: payload.sub,
          role,
          ...(typeof payload.orgId === 'string' ? { orgId: payload.orgId } : {}),
        };
      } catch {
        throw new Error('Invalid token');
      }
    },
    async identify(token: string): Promise<Identity> {
      const principal = await auth.verify(token);
      return { userId: principal.userId, loginName: principal.userId, principal };
    },
  };
  const issue = async (principal: Principal): Promise<string> =>
    new SignJWT({ role: principal.role, ...(principal.orgId ? { orgId: principal.orgId } : {}) })
      .setProtectedHeader({ alg: 'RS256' })
      .setSubject(principal.userId)
      .setIssuer(EXTERNAL_ISSUER)
      .setIssuedAt()
      .setExpirationTime('1h')
      .sign((await keys).privateKey);
  return { auth, issue };
}
