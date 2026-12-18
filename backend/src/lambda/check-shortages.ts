/** Scheduled job Lambda entry point (template.yaml: CheckShortagesFunction, rate(15 minutes)). */

import { jobDepsFrom } from '../http/jobs.js';
import { makeJobHandler } from './job-handler.js';
import { composition } from './runtime.js';

export const handler = makeJobHandler('checkShortages', async () => jobDepsFrom((await composition()).deps));
