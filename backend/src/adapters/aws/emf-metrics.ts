/**
 * CloudWatch Embedded Metric Format (Phase 8).
 *
 * Each metric is one JSON line on stdout. CloudWatch Logs extracts it into a
 * metric in the namespace below: no PutMetricData call, no extra latency, no
 * extra IAM permission. Written with process.stdout.write rather than
 * console.log, so the Lambda runtime does not prefix the line and the log
 * event is exactly the JSON document EMF expects.
 *
 * Dimensionless on purpose: one series per metric name, which is what the
 * dashboard plots (ClaimSuccess vs ClaimConflict). Dimension values the caller
 * passes (e.g. the conflict code) travel as plain properties, so Logs Insights
 * can slice on them without multiplying metric series.
 *
 * Metrics emitted by core: ClaimSuccess, ClaimConflict, ClaimRetries,
 * ClaimReplay, ClaimsExpired, ClaimExpiryRaced, ShortagesAlerted,
 * AreasWeatherUpdated, WeatherFetchFailed.
 */

import type { Clock } from '../../ports/clock.js';
import type { Metrics } from '../../ports/metrics.js';

export interface EmfMetricsOptions {
  namespace: string;
  clock: Clock;
  /** Defaults to process.stdout. Injected in tests. */
  write?: (line: string) => void;
}

export class EmfMetrics implements Metrics {
  private readonly write: (line: string) => void;

  constructor(private readonly opts: EmfMetricsOptions) {
    this.write = opts.write ?? ((line) => void process.stdout.write(line));
  }

  private emit(
    name: string,
    value: number,
    unit: 'Count' | 'Milliseconds',
    props?: Record<string, string>,
  ): void {
    try {
      const doc = {
        ...(props ?? {}),
        // Last, so a property can never overwrite the metric or its metadata.
        _aws: {
          Timestamp: this.opts.clock.now(),
          CloudWatchMetrics: [
            { Namespace: this.opts.namespace, Dimensions: [[]], Metrics: [{ Name: name, Unit: unit }] },
          ],
        },
        [name]: value,
      };
      this.write(`${JSON.stringify(doc)}\n`);
    } catch {
      // Metrics must never break the operation they measure.
    }
  }

  count(name: string, value = 1, dimensions?: Record<string, string>): void {
    this.emit(name, value, 'Count', dimensions);
  }

  duration(name: string, ms: number, dimensions?: Record<string, string>): void {
    this.emit(name, ms, 'Milliseconds', dimensions);
  }
}

export function makeEmfMetrics(opts: EmfMetricsOptions): EmfMetrics {
  return new EmfMetrics(opts);
}
