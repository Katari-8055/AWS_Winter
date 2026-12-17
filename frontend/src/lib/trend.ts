/**
 * Claim activity by the hour, for the dashboard's line chart.
 *
 * This DERIVES from timestamps the API already returns on every claim
 * (`createdAt`, `confirmedAt`). There is no trend endpoint and nothing here
 * estimates, smooths or back-fills a figure: an hour with no claims is a zero,
 * not a guess. Proof Lab claims are excluded (AGENTS.md rule 13).
 */

import type { Claim } from '../api/types.js';

export const HOUR_MS = 3_600_000;

export interface HourBucket {
  /** Start of the hour, in ms since the epoch. */
  startMs: number;
  /** Claims created in this hour. */
  claimed: number;
  /** Claims a shelter confirmed receipt of in this hour. */
  confirmed: number;
}

/**
 * The floor of `ms` to the top of its hour, in the READER'S timezone.
 *
 * Flooring on the UTC grid instead would label every bucket at half past the
 * hour for anyone in Delhi (UTC+5:30), which is where this runs.
 */
export function startOfHour(ms: number): number {
  const at = new Date(ms);
  at.setMinutes(0, 0, 0);
  return at.getTime();
}

export function hourlyClaimActivity(
  claims: readonly Claim[],
  options: { now: number; hours?: number },
): HourBucket[] {
  const hours = Math.max(1, options.hours ?? 12);
  const lastStart = startOfHour(options.now);
  const firstStart = lastStart - (hours - 1) * HOUR_MS;

  const buckets: HourBucket[] = Array.from({ length: hours }, (_, i) => ({
    startMs: firstStart + i * HOUR_MS,
    claimed: 0,
    confirmed: 0,
  }));

  const put = (iso: string | undefined, field: 'claimed' | 'confirmed') => {
    if (!iso) return;
    const ts = Date.parse(iso);
    if (Number.isNaN(ts)) return;
    const index = Math.floor((startOfHour(ts) - firstStart) / HOUR_MS);
    const bucket = buckets[index];
    // Anything older than the window, or dated in the future, is left out
    // rather than squeezed into the nearest bar.
    if (bucket) bucket[field] += 1;
  };

  for (const claim of claims) {
    if (claim.lab === true) continue;
    put(claim.createdAt, 'claimed');
    put(claim.confirmedAt, 'confirmed');
  }

  return buckets;
}

/** Whether there is anything at all to draw. */
export function isFlat(buckets: readonly HourBucket[]): boolean {
  return buckets.every((b) => b.claimed === 0 && b.confirmed === 0);
}
