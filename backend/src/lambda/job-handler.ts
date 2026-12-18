/**
 * A scheduled-job Lambda, as a factory so it can be tested without AWS.
 *
 * EventBridge Scheduler invokes it; it runs the SAME core job that node-cron
 * runs locally and that POST /admin/jobs/:name/run runs on demand. A failure is
 * rethrown so the invocation counts as an error (and Scheduler's retry and the
 * Errors metric both see it).
 *
 * The expiry job is safe to run twice at once: every expiry is a conditional
 * transaction pinned to the claim's status and qty, so a second runner's write
 * for the same claim is refused, never double-applied.
 */

import { findJob, type JobDeps, type JobSummary } from '../core/jobs/index.js';
import type { JobName } from '../core/jobs/index.js';

export type JobHandler = () => Promise<JobSummary>;

export function makeJobHandler(name: JobName, getDeps: () => Promise<JobDeps>): JobHandler {
  const job = findJob(name);
  if (!job) throw new Error(`No such job: ${name}`);

  return async () => {
    const deps = await getDeps();
    const summary = await job.run(deps);
    // One structured line per run, for the log group and Logs Insights.
    console.log(JSON.stringify({ msg: 'job finished', ...summary }));
    return summary;
  };
}
