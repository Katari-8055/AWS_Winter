/**
 * What every job shares.
 *
 * A job returns a SUMMARY rather than nothing: the admin trigger endpoint shows
 * it, the tests assert on it, and "ran and did nothing" has to be
 * distinguishable from "ran and did three things".
 */

import type { Clock } from '../../ports/clock.js';
import type { Db } from '../../ports/db.js';
import type { IdGen } from '../../ports/id-gen.js';
import type { Metrics } from '../../ports/metrics.js';
import type { Notifier } from '../../ports/notifier.js';
import type { WeatherSource } from '../../ports/weather.js';

/**
 * Logging is a capability like any other (see src/core/README.md), so it is
 * injected rather than reached for. Jobs log the things an operator needs to see
 * — a weather service that went away, a claim that lost a race — and a test can
 * capture them instead of printing them.
 */
export type JobLogger = (message: string, detail?: unknown) => void;

export interface JobDeps {
  db: Db;
  clock: Clock;
  idGen: IdGen;
  metrics: Metrics;
  notifier: Notifier;
  weather: WeatherSource;
  /** Minutes a CRITICAL/HIGH request may go uncovered before admins are told. */
  shortageWaitMinutes: number;
  /** Optional: jobs are silent when it is absent. */
  log?: JobLogger;
}

export interface JobSummary {
  job: string;
  /** How many things the job actually changed. Zero is the normal answer. */
  changed: number;
  /** Things it looked at. `examined > 0, changed === 0` is a healthy idle run. */
  examined: number;
  /** Anything that failed without failing the job. */
  skipped?: string[];
  details?: Record<string, unknown>;
}
