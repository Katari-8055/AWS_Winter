/** Scheduled job Lambda entry point (template.yaml: UpdateWeatherFunction, rate(30 minutes)). */

import { jobDepsFrom } from '../http/jobs.js';
import { makeJobHandler } from './job-handler.js';
import { composition } from './runtime.js';

export const handler = makeJobHandler('updateWeather', async () => jobDepsFrom((await composition()).deps));
