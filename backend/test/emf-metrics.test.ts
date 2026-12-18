/**
 * Phase 8: CloudWatch Embedded Metric Format.
 *
 * One JSON object per line on stdout; CloudWatch Logs turns it into a metric
 * with no API call and no extra IAM permission. Metrics are dimensionless (one
 * series per name, which is what the dashboard plots); the dimension values a
 * caller passes travel as plain properties, so Logs Insights can still slice
 * on them without multiplying metric series.
 */

import { describe, expect, it } from 'vitest';
import { makeEmfMetrics } from '../src/adapters/aws/emf-metrics.js';
import { FakeClock } from '../src/adapters/local/fake-clock.js';

function capture() {
  const lines: string[] = [];
  const metrics = makeEmfMetrics({
    namespace: 'WinterRelief',
    clock: new FakeClock('2026-12-18T10:00:00.000Z'),
    write: (line) => lines.push(line),
  });
  return { metrics, lines };
}

describe('EMF metrics', () => {
  it('writes a count as one EMF line', () => {
    const { metrics, lines } = capture();
    metrics.count('ClaimSuccess', 1);
    expect(lines).toHaveLength(1);
    expect(lines[0]!.endsWith('\n')).toBe(true);
    expect(JSON.parse(lines[0]!)).toEqual({
      _aws: {
        Timestamp: Date.parse('2026-12-18T10:00:00.000Z'),
        CloudWatchMetrics: [
          {
            Namespace: 'WinterRelief',
            Dimensions: [[]],
            Metrics: [{ Name: 'ClaimSuccess', Unit: 'Count' }],
          },
        ],
      },
      ClaimSuccess: 1,
    });
  });

  it('defaults a count to 1', () => {
    const { metrics, lines } = capture();
    metrics.count('ClaimRetries');
    expect(JSON.parse(lines[0]!).ClaimRetries).toBe(1);
  });

  it('keeps dimension values as properties, not metric dimensions', () => {
    const { metrics, lines } = capture();
    metrics.count('ClaimConflict', 1, { code: 'INSUFFICIENT_STOCK' });
    const doc = JSON.parse(lines[0]!);
    expect(doc._aws.CloudWatchMetrics[0].Dimensions).toEqual([[]]);
    expect(doc.code).toBe('INSUFFICIENT_STOCK');
    expect(doc.ClaimConflict).toBe(1);
  });

  it('a property can never overwrite the metric value or the _aws block', () => {
    const { metrics, lines } = capture();
    metrics.count('ClaimSuccess', 1, { ClaimSuccess: '999', _aws: 'x' });
    const doc = JSON.parse(lines[0]!);
    expect(doc.ClaimSuccess).toBe(1);
    expect(doc._aws.CloudWatchMetrics[0].Namespace).toBe('WinterRelief');
  });

  it('writes a duration in milliseconds', () => {
    const { metrics, lines } = capture();
    metrics.duration('ClaimLatency', 42);
    const doc = JSON.parse(lines[0]!);
    expect(doc._aws.CloudWatchMetrics[0].Metrics).toEqual([
      { Name: 'ClaimLatency', Unit: 'Milliseconds' },
    ]);
    expect(doc.ClaimLatency).toBe(42);
  });

  it('never throws, even if the writer does', () => {
    const metrics = makeEmfMetrics({
      namespace: 'WinterRelief',
      clock: new FakeClock(),
      write: () => {
        throw new Error('stdout closed');
      },
    });
    expect(() => metrics.count('ClaimSuccess')).not.toThrow();
  });
});
