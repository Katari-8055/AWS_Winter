/**
 * Dates here are built with the LOCAL Date constructor on purpose: the buckets
 * are local hours, so a test written against UTC strings would pass in London
 * and fail in Delhi.
 */

import { describe, expect, it } from 'vitest';
import { hourlyClaimActivity, isFlat, startOfHour, HOUR_MS } from './trend.js';
import type { Claim } from '../api/types.js';

/** 17 Dec 2026, local time. */
const at = (hour: number, minute = 0) => new Date(2026, 11, 17, hour, minute).toISOString();

const NOW = new Date(2026, 11, 17, 12, 30).getTime();

const BASE: Claim = {
  claimId: 'c1',
  requestId: 'r1',
  centreId: 'centre-north',
  itemId: 'BLANKET',
  qty: 5,
  trimmedQty: 0,
  volunteerId: 'vol-demo',
  status: 'CLAIMED',
  createdAt: at(10, 20),
  expiresAt: at(10, 50),
};

function claim(over: Partial<Claim>): Claim {
  return { ...BASE, ...over };
}

describe('hourlyClaimActivity', () => {
  it('returns one bucket per hour, ending with the current hour', () => {
    const buckets = hourlyClaimActivity([], { now: NOW, hours: 4 });

    expect(buckets).toHaveLength(4);
    expect(buckets[3]?.startMs).toBe(startOfHour(NOW));
    expect(buckets[0]?.startMs).toBe(startOfHour(NOW) - 3 * HOUR_MS);
  });

  it('puts every bucket on the top of a local hour', () => {
    const buckets = hourlyClaimActivity([], { now: NOW, hours: 3 });

    for (const bucket of buckets) {
      expect(new Date(bucket.startMs).getMinutes()).toBe(0);
    }
  });

  it('counts a claim in the hour it was created', () => {
    const buckets = hourlyClaimActivity([claim({ createdAt: at(11, 5) })], { now: NOW, hours: 4 });

    expect(buckets.map((b) => b.claimed)).toEqual([0, 0, 1, 0]);
  });

  it('counts creation and confirmation separately, in their own hours', () => {
    const buckets = hourlyClaimActivity(
      [claim({ createdAt: at(10, 10), confirmedAt: at(12, 1), status: 'CONFIRMED' })],
      { now: NOW, hours: 4 },
    );

    expect(buckets.map((b) => b.claimed)).toEqual([0, 1, 0, 0]);
    expect(buckets.map((b) => b.confirmed)).toEqual([0, 0, 0, 1]);
  });

  it('leaves out Proof Lab claims (rule 13)', () => {
    const buckets = hourlyClaimActivity([claim({ lab: true, createdAt: at(12, 5) })], {
      now: NOW,
      hours: 2,
    });

    expect(isFlat(buckets)).toBe(true);
  });

  it('drops anything outside the window instead of clamping it into an edge bucket', () => {
    const buckets = hourlyClaimActivity(
      [
        claim({ createdAt: new Date(2026, 11, 16, 9).toISOString() }),
        claim({ createdAt: new Date(2026, 11, 18, 9).toISOString() }),
      ],
      { now: NOW, hours: 4 },
    );

    expect(isFlat(buckets)).toBe(true);
  });

  it('ignores a timestamp it cannot parse', () => {
    const buckets = hourlyClaimActivity([claim({ createdAt: 'not a date' })], {
      now: NOW,
      hours: 3,
    });

    expect(isFlat(buckets)).toBe(true);
  });
});
