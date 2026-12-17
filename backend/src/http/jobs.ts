/**
 * Bridge from the HTTP layer's deps to the jobs' deps.
 *
 * Jobs take ports, not an AppDeps: core must not know that an HTTP layer exists.
 * This one function is the whole adaptation, so the admin trigger and the cron
 * scheduler cannot end up handing a job two different sets of capabilities.
 */

import type { JobDeps } from '../core/jobs/index.js';
import type { AppDeps } from './deps.js';

export function jobDepsFrom(deps: AppDeps): JobDeps {
  return {
    db: deps.db,
    clock: deps.clock,
    idGen: deps.idGen,
    metrics: deps.metrics,
    notifier: deps.notifier,
    weather: deps.weather,
    shortageWaitMinutes: deps.shortageWaitMinutes,
    ...(deps.jobLog ? { log: deps.jobLog } : {}),
  };
}
