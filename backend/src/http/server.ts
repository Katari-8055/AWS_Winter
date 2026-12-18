import { loadConfig, corsOrigins } from '../config.js';
import { compose } from '../composition.js';
import { makeNodeCronScheduler } from '../adapters/local/node-cron-scheduler.js';
import { JOBS } from '../core/jobs/index.js';
import { jobDepsFrom } from './jobs.js';
import { buildApp } from './app.js';

/**
 * The long-running server (`npm run dev`). Adapters come from composition.ts,
 * the only module that knows both sets; on AWS the same app runs behind
 * src/lambda/api.ts instead, and EventBridge replaces node-cron.
 */
async function main(): Promise<void> {
  const cfg = loadConfig();
  const { deps, db } = await compose(cfg);
  const jobLog = deps.jobLog ?? ((m: string) => console.log(m));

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
