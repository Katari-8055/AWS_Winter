import { loadConfig, corsOrigins } from '../config.js';
import { makeDynamoDb } from '../adapters/local/db.js';
import { systemClock } from '../adapters/local/system-clock.js';
import { ulidIdGen } from '../adapters/local/ulid-id-gen.js';
import { noopMetrics } from '../adapters/local/noop-metrics.js';
import { composeAuth } from './compose-auth.js';
import { makeLocalNotifier } from '../adapters/local/notifier.js';
import { makeLocalStorage } from '../adapters/local/storage.js';
import { makeMockWeather, MockWeather } from '../adapters/local/mock-weather.js';
import { makeOpenMeteoWeather } from '../adapters/local/open-meteo-weather.js';
import { makeNodeCronScheduler } from '../adapters/local/node-cron-scheduler.js';
import { JOBS } from '../core/jobs/index.js';
import { jobDepsFrom } from './jobs.js';
import type { AppDeps } from './deps.js';
import { buildApp } from './app.js';

async function main(): Promise<void> {
  const cfg = loadConfig();

  const db = makeDynamoDb({
    tableName: cfg.TABLE_NAME,
    region: cfg.AWS_REGION,
    ...(cfg.DDB_ENDPOINT ? { endpoint: cfg.DDB_ENDPOINT } : {}),
    ...(cfg.APP_ENV === 'local'
      ? { credentials: { accessKeyId: 'local', secretAccessKey: 'local' } }
      : {}),
  });

  if (cfg.APP_ENV === 'local') {
    const created = await db.ensureTable();
    console.log(
      created
        ? `[db] created table ${cfg.TABLE_NAME} with GSI1-GSI4`
        : `[db] table ${cfg.TABLE_NAME} already present`,
    );
  }

  const storage = makeLocalStorage({
    dir: cfg.UPLOAD_DIR,
    secret: cfg.STORAGE_SIGNING_SECRET,
    baseUrl: cfg.PUBLIC_API_URL,
    clock: systemClock,
  });

  const jobLog = (message: string, detail?: unknown): void => {
    if (detail === undefined) console.log(`[jobs] ${message}`);
    else console.warn(`[jobs] ${message}`, detail);
  };

  /*
   * Mock is the default. Delhi reads about 18 C on a December afternoon, which
   * scores no cold boost at all, so live mode would make the cold factor
   * invisible in exactly the demo it exists for.
   */
  const weather =
    cfg.WEATHER_MODE === 'live'
      ? makeOpenMeteoWeather({
          url: cfg.OPEN_METEO_URL,
          timeoutMs: cfg.WEATHER_TIMEOUT_MS,
          log: jobLog,
        })
      : makeMockWeather();

  const deps: AppDeps = {
    env: cfg.APP_ENV,
    db,
    clock: systemClock,
    idGen: ulidIdGen,
    metrics: noopMetrics,
    // Pre-flight BLOCKER 1: the verifier follows APP_ENV. On AWS this throws
    // until the Phase 8 Cognito adapter is passed in as `aws`.
    auth: composeAuth(cfg, { warn: (m) => console.warn(m) }),
    notifier: makeLocalNotifier({ db, clock: systemClock, idGen: ulidIdGen }),
    storage,
    // The local adapter serves the bytes; the S3 adapter will not.
    ...(cfg.APP_ENV === 'local' ? { files: storage } : {}),
    claimTtlSeconds: cfg.CLAIM_TTL_SECONDS,
    uploadUrlTtlSeconds: cfg.UPLOAD_URL_TTL_SECONDS,
    downloadUrlTtlSeconds: cfg.DOWNLOAD_URL_TTL_SECONDS,
    weather,
    shortageWaitMinutes: cfg.SHORTAGE_WAIT_MINUTES,
    jobsEnabled: cfg.JOBS_ENABLED,
    allowDemoReset: cfg.ALLOW_DEMO_RESET,
    ...(weather instanceof MockWeather
      ? { setWeatherOverride: (area: string, tempC: number) => weather.setOverride(area, tempC) }
      : {}),
    jobLog,
  };

  const app = await buildApp({
    deps,
    corsOrigins: corsOrigins(cfg),
    logLevel: cfg.LOG_LEVEL,
  });

  /*
   * Cron is started HERE and nowhere else. buildApp stays timer-free so no test
   * ever has a background sweep running underneath it; tests reach the same code
   * through POST /admin/jobs/:name/run or by calling the job function directly.
   */
  const scheduler = makeNodeCronScheduler({ log: jobLog });
  if (cfg.JOBS_ENABLED) {
    for (const job of JOBS) {
      scheduler.every(job.cron, job.name, async () => {
        const summary = await job.run(jobDepsFrom(deps));
        jobLog(`${summary.job}: examined ${summary.examined}, changed ${summary.changed}`);
      });
    }
    scheduler.start();
  } else {
    console.log('[jobs] JOBS_ENABLED=false, cron not started');
  }

  await app.listen({ port: cfg.PORT, host: '0.0.0.0' });

  const shutdown = async (signal: string): Promise<void> => {
    app.log.info(`${signal} received, shutting down`);
    await scheduler.stop();
    await app.close();
    db.destroy();
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((err) => {
  console.error('Failed to start:', err);
  process.exit(1);
});
