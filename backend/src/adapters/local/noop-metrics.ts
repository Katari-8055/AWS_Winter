import type { Metrics } from '../../ports/metrics.js';

/** Local default. The AWS adapter emits EMF to CloudWatch instead. */
export const noopMetrics: Metrics = {
  count: () => undefined,
  duration: () => undefined,
};
