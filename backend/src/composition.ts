/**
 * The composition root: the ONLY module that knows both adapter sets.
 *
 *   APP_ENV=local  DynamoDB Local, disk storage + its signed-URL file server,
 *                  console + in-app notifier, demo JWT auth, no-op metrics.
 *   APP_ENV=aws    DynamoDB (role credentials, no endpoint), S3, SNS + in-app
 *                  notifier, Cognito ID-token verification, EMF metrics.
 *
 * Both share: the DynamoDB adapter, the clock and id generator, and the weather
 * source (Open-Meteo or the fixed mock) wrapped in the DynamoDB-backed admin
 * override (pre-flight S6).
 *
 * The scheduler is not here: locally server.ts starts node-cron, on AWS
 * EventBridge Scheduler invokes the job Lambdas. Both run the same core jobs.
 */

import type { Config } from './config.js';
import type { AppDeps } from './http/deps.js';
import { composeAuth } from './http/compose-auth.js';
import type { WeatherSource } from './ports/weather.js';
import { makeDynamoDb, type DynamoDb } from './adapters/shared/db.js';
import { systemClock } from './adapters/shared/system-clock.js';
import { ulidIdGen } from './adapters/shared/ulid-id-gen.js';
import { makeMockWeather } from './adapters/shared/mock-weather.js';
import { makeOpenMeteoWeather } from './adapters/shared/open-meteo-weather.js';
import { makeOverridableWeather } from './adapters/shared/override-weather.js';
import { makeLocalStorage } from './adapters/local/storage.js';
import { makeLocalNotifier } from './adapters/local/notifier.js';
import { noopMetrics } from './adapters/local/noop-metrics.js';
import { makeCognitoAuth } from './adapters/aws/cognito-auth.js';
import { makeS3Storage } from './adapters/aws/storage.js';
import { makeSnsNotifier } from './adapters/aws/notifier.js';
import { makeEmfMetrics } from './adapters/aws/emf-metrics.js';
import { makeCognitoDirectory } from './adapters/aws/cognito-directory.js';
import { makeLocalDirectory } from './adapters/local/directory.js';
import { makeLocalAccounts } from './adapters/local/local-accounts.js';

export interface Composition {
  cfg: Config;
  deps: AppDeps;
  db: DynamoDb;
  /** Releases the DynamoDB client's sockets. */
  destroy: () => void;
}

export interface ComposeOptions {
  /** Where operator lines go (job logs, warnings). Default console. */
  log?: (message: string, detail?: unknown) => void;
  /** Locally, create the table if it is missing (default true). Never on AWS. */
  ensureTable?: boolean;
}

export async function compose(cfg: Config, opts: ComposeOptions = {}): Promise<Composition> {
  const log =
    opts.log ??
    ((message: string, detail?: unknown) =>
      detail === undefined ? console.log(message) : console.warn(message, detail));
  const jobLog = (message: string, detail?: unknown) => log(`[jobs] ${message}`, detail);

  const db = makeDynamoDb({
    tableName: cfg.TABLE_NAME,
    region: cfg.AWS_REGION,
    ...(cfg.DDB_ENDPOINT ? { endpoint: cfg.DDB_ENDPOINT } : {}),
    ...(cfg.APP_ENV === 'local'
      ? { credentials: { accessKeyId: 'local', secretAccessKey: 'local' } }
      : {}),
  });

  if (cfg.APP_ENV === 'local' && opts.ensureTable !== false) {
    const created = await db.ensureTable();
    log(
      created
        ? `[db] created table ${cfg.TABLE_NAME} with GSI1-GSI4`
        : `[db] table ${cfg.TABLE_NAME} already present`,
    );
  }

  const inner: WeatherSource =
    cfg.WEATHER_MODE === 'live'
      ? makeOpenMeteoWeather({
          url: cfg.OPEN_METEO_URL,
          timeoutMs: cfg.WEATHER_TIMEOUT_MS,
          log: jobLog,
        })
      : makeMockWeather();
  const weather = makeOverridableWeather({
    db,
    clock: systemClock,
    inner,
    holdMinutes: cfg.WEATHER_OVERRIDE_MINUTES,
  });

  const shared = {
    db,
    clock: systemClock,
    idGen: ulidIdGen,
    claimTtlSeconds: cfg.CLAIM_TTL_SECONDS,
    uploadUrlTtlSeconds: cfg.UPLOAD_URL_TTL_SECONDS,
    downloadUrlTtlSeconds: cfg.DOWNLOAD_URL_TTL_SECONDS,
    weather: weather.weather,
    setWeatherOverride: weather.setOverride,
    shortageWaitMinutes: cfg.SHORTAGE_WAIT_MINUTES,
    jobsEnabled: cfg.JOBS_ENABLED,
    allowDemoReset: cfg.ALLOW_DEMO_RESET,
    jobLog,
  };

  let deps: AppDeps;
  if (cfg.APP_ENV === 'aws') {
    // Refined in config.ts: all four are present when APP_ENV=aws.
    const need = (value: string | undefined, name: string): string => {
      if (!value) throw new Error(`${name} is required when APP_ENV=aws`);
      return value;
    };
    deps = {
      ...shared,
      env: 'aws',
      metrics: makeEmfMetrics({ namespace: cfg.METRICS_NAMESPACE, clock: systemClock }),
      // Pre-flight BLOCKER 1: composeAuth refuses anything but an external verifier here.
      auth: composeAuth(cfg, {
        warn: (m) => log(m),
        aws: makeCognitoAuth({
          userPoolId: need(cfg.COGNITO_USER_POOL_ID, 'COGNITO_USER_POOL_ID'),
          clientId: need(cfg.COGNITO_CLIENT_ID, 'COGNITO_CLIENT_ID'),
        }),
      }),
      directory: makeCognitoDirectory({
        userPoolId: need(cfg.COGNITO_USER_POOL_ID, 'COGNITO_USER_POOL_ID'),
        region: cfg.AWS_REGION,
      }),
      notifier: makeSnsNotifier({
        db,
        clock: systemClock,
        idGen: ulidIdGen,
        topicArn: need(cfg.ALERT_TOPIC_ARN, 'ALERT_TOPIC_ARN'),
        region: cfg.AWS_REGION,
        log: (m) => log(m),
      }),
      storage: makeS3Storage({
        bucket: need(cfg.PROOF_BUCKET, 'PROOF_BUCKET'),
        region: cfg.AWS_REGION,
        clock: systemClock,
      }),
      // No `files`: the browser talks to S3 directly; /local-storage is not mounted.
    };
  } else {
    const storage = makeLocalStorage({
      dir: cfg.UPLOAD_DIR,
      secret: cfg.STORAGE_SIGNING_SECRET,
      baseUrl: cfg.PUBLIC_API_URL,
      clock: systemClock,
    });
    deps = {
      ...shared,
      env: 'local',
      metrics: noopMetrics,
      auth: composeAuth(cfg, { warn: (m) => log(m) }),
      directory: makeLocalDirectory(),
      localAccounts: makeLocalAccounts({ db, clock: systemClock, idGen: ulidIdGen, log }),
      notifier: makeLocalNotifier({ db, clock: systemClock, idGen: ulidIdGen }),
      storage,
      files: storage,
    };
  }

  return { cfg, deps, db, destroy: () => db.destroy() };
}
