/**
 * The job registry.
 *
 * ONE list, read by both the scheduler adapter and POST /admin/jobs/:name/run,
 * so a job cannot be scheduled but un-triggerable, or triggerable but never
 * scheduled. Adding a job here is the only step needed to get both.
 */

import { CHECK_SHORTAGES, CHECK_SHORTAGES_CRON, checkShortages } from './check-shortages.js';
import { EXPIRE_CLAIMS, EXPIRE_CLAIMS_CRON, expireClaims } from './expire-claims.js';
import { UPDATE_WEATHER, UPDATE_WEATHER_CRON, updateWeather } from './update-weather.js';
import type { JobDeps, JobSummary } from './types.js';

export type JobName = typeof EXPIRE_CLAIMS | typeof UPDATE_WEATHER | typeof CHECK_SHORTAGES;

export interface JobDefinition {
  name: JobName;
  /** Standard five-field cron expression. */
  cron: string;
  /** What the admin trigger shows and the README explains. */
  description: string;
  run(deps: JobDeps): Promise<JobSummary>;
}

export const JOBS: readonly JobDefinition[] = [
  {
    name: EXPIRE_CLAIMS,
    cron: EXPIRE_CLAIMS_CRON,
    description: 'Return stock from claims nobody picked up before their TTL.',
    run: (deps) => expireClaims(deps),
  },
  {
    name: UPDATE_WEATHER,
    cron: UPDATE_WEATHER_CRON,
    description: "Refresh each shelter area's cold boost.",
    run: (deps) => updateWeather(deps),
  },
  {
    name: CHECK_SHORTAGES,
    cron: CHECK_SHORTAGES_CRON,
    description: 'Alert on CRITICAL/HIGH requests still uncovered after the wait window.',
    run: (deps) => checkShortages(deps),
  },
];

export const JOB_NAMES: readonly JobName[] = JOBS.map((j) => j.name);

export function findJob(name: string): JobDefinition | undefined {
  return JOBS.find((j) => j.name === name);
}

export { checkShortages, expireClaims, updateWeather };
export { CHECK_SHORTAGES, EXPIRE_CLAIMS, UPDATE_WEATHER };
export { COLD_BANDS, coldBoostFor, reasonFor } from './update-weather.js';
export type { JobDeps, JobLogger, JobSummary } from './types.js';
