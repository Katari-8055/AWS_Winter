/** Scheduled job Lambda entry point (template.yaml: ExpireClaimsFunction, rate(1 minute)). */

import { jobDepsFrom } from '../http/jobs.js';
import { makeJobHandler } from './job-handler.js';
import { composition } from './runtime.js';

export const handler = makeJobHandler('expireClaims', async () => jobDepsFrom((await composition()).deps));
