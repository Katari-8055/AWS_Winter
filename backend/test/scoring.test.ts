/** Pure scoring tests (AGENTS.md rule 5). No database, no real clock. */

import { describe, expect, it } from 'vitest';
import {
  DISTANCE_HORIZON_KM,
  MAX_COLD,
  MAX_DISTANCE,
  MAX_URGENCY,
  MAX_WAITING,
  haversineKm,
  hoursBetween,
  scoreTask,
  urgencyPoints,
} from '../src/core/scoring.js';
import { FakeClock } from '../src/adapters/local/fake-clock.js';
import type { Urgency } from '../src/core/types.js';

const clock = new FakeClock('2026-12-16T12:00:00.000Z');

const CENTRE = { lat: 28.6942, lng: 77.1314 }; // Pitampura
const SAME_SPOT = CENTRE;

function base(overrides: Partial<Parameters<typeof scoreTask>[0]> = {}) {
  return scoreTask({
    urgency: 'NORMAL',
    coldBoost: 0,
    centre: CENTRE,
    requestCreatedAt: clock.nowIso(),
    nowMs: clock.now(),
    ...overrides,
  });
}

describe('urgency factor', () => {
  it('scores the four levels exactly as specified', () => {
    expect(urgencyPoints('CRITICAL')).toBe(40);
    expect(urgencyPoints('HIGH')).toBe(30);
    expect(urgencyPoints('NORMAL')).toBe(15);
    expect(urgencyPoints('LOW')).toBe(5);
  });

  it('orders CRITICAL > HIGH > NORMAL > LOW with everything else equal', () => {
    const order: Urgency[] = ['CRITICAL', 'HIGH', 'NORMAL', 'LOW'];
    const scores = order.map((urgency) => base({ urgency }).score);
    expect(scores).toEqual([...scores].sort((a, b) => b - a));
    expect(new Set(scores).size).toBe(4);
  });
});

describe('cold factor', () => {
  it('adds the area cold boost', () => {
    expect(base({ coldBoost: 12 }).breakdown.find((f) => f.factor === 'cold')?.points).toBe(12);
  });

  it('caps the boost at 20 even if the area row says more', () => {
    const cold = base({ coldBoost: 99 }).breakdown.find((f) => f.factor === 'cold');
    expect(cold?.points).toBe(MAX_COLD);
  });

  it('treats a missing area row as no boost', () => {
    const cold = base({ coldBoost: undefined }).breakdown.find((f) => f.factor === 'cold');
    expect(cold?.points).toBe(0);
  });

  it("names the temperature in the reason, using the weather row's own wording", () => {
    // A volunteer deciding between two bundles wants to know HOW cold, not
    // just that a boost applied.
    const cold = base({ coldBoost: 20, coldReason: 'Cold area 4C' }).breakdown.find(
      (f) => f.factor === 'cold',
    );
    expect(cold?.reason).toBe('Cold area 4C (+20)');
  });

  it('still explains itself when the area has no reading', () => {
    const cold = base({ coldBoost: 20 }).breakdown.find((f) => f.factor === 'cold');
    expect(cold?.reason).toBe("Cold alert in the shelter's area (+20)");
  });

  it('passes the no-alert wording through when the boost is zero', () => {
    const cold = base({ coldBoost: 0, coldReason: 'No cold alert, 19C' }).breakdown.find(
      (f) => f.factor === 'cold',
    );
    expect(cold?.reason).toBe('No cold alert, 19C');
  });
});

describe('distance factor', () => {
  it('is full marks at the centre itself', () => {
    const distance = base({ volunteer: SAME_SPOT }).breakdown.find((f) => f.factor === 'distance');
    expect(distance?.points).toBe(MAX_DISTANCE);
  });

  it('decays linearly with distance', () => {
    const near = base({ volunteer: { lat: 28.7032, lng: 77.1314 } }); // ~1 km north
    const far = base({ volunteer: { lat: 28.7842, lng: 77.1314 } }); // ~10 km north

    const nearPoints = near.breakdown.find((f) => f.factor === 'distance')?.points ?? 0;
    const farPoints = far.breakdown.find((f) => f.factor === 'distance')?.points ?? 0;

    expect(nearPoints).toBeGreaterThan(farPoints);
    expect(far.distanceKm).toBeGreaterThan(9);
    expect(far.distanceKm).toBeLessThan(11);

    // ~10 km of a 20 km horizon is about half the points. Factors are integers,
    // so the exact value is round(25 * (1 - km/20)) for whatever km haversine gives.
    const expectedFar = Math.round(
      MAX_DISTANCE * (1 - (far.distanceKm as number) / DISTANCE_HORIZON_KM),
    );
    expect(farPoints).toBe(expectedFar);
    expect(farPoints).toBeGreaterThanOrEqual(12);
    expect(farPoints).toBeLessThanOrEqual(13);
  });

  it('is linear: halving the distance roughly halves the gap to full marks', () => {
    const at5 = base({ volunteer: { lat: 28.7392, lng: 77.1314 } }); // ~5 km
    const at15 = base({ volunteer: { lat: 28.8292, lng: 77.1314 } }); // ~15 km

    const p5 = at5.breakdown.find((f) => f.factor === 'distance')?.points ?? 0;
    const p15 = at15.breakdown.find((f) => f.factor === 'distance')?.points ?? 0;

    // 5 km -> 25 * 0.75 ~ 19 ; 15 km -> 25 * 0.25 ~ 6
    expect(p5).toBeGreaterThanOrEqual(18);
    expect(p5).toBeLessThanOrEqual(19);
    expect(p15).toBeGreaterThanOrEqual(6);
    expect(p15).toBeLessThanOrEqual(7);
  });

  it('scores 0 at or beyond the 20 km horizon, never negative', () => {
    const faraway = base({ volunteer: { lat: 29.5, lng: 77.1314 } }); // ~90 km
    const distance = faraway.breakdown.find((f) => f.factor === 'distance');
    expect(distance?.points).toBe(0);
    expect(faraway.distanceKm).toBeGreaterThan(DISTANCE_HORIZON_KM);
  });

  it('scores 0 with an explanation when the volunteer has no location', () => {
    const result = base({ volunteer: undefined });
    const distance = result.breakdown.find((f) => f.factor === 'distance');
    expect(distance?.points).toBe(0);
    expect(distance?.reason).toMatch(/location unknown/i);
    expect(result.distanceKm).toBeUndefined();
  });
});

describe('waiting factor', () => {
  it('is 0 for a request raised just now', () => {
    expect(base().breakdown.find((f) => f.factor === 'waiting')?.points).toBe(0);
  });

  it('is half marks at 12 hours, rounded to a whole point', () => {
    const twelveHoursAgo = new Date(clock.now() - 12 * 3_600_000).toISOString();
    const waiting = base({ requestCreatedAt: twelveHoursAgo }).breakdown.find(
      (f) => f.factor === 'waiting',
    );
    // 15 / 2 = 7.5. Factors are integers so the breakdown can sum to the score.
    expect(waiting?.points).toBe(Math.round(MAX_WAITING / 2));
    expect(waiting?.points).toBe(8);
  });

  it('grows monotonically with age up to the cap', () => {
    const points = [0, 4, 8, 12, 18, 24, 36].map(
      (hours) =>
        base({
          requestCreatedAt: new Date(clock.now() - hours * 3_600_000).toISOString(),
        }).breakdown.find((f) => f.factor === 'waiting')?.points ?? 0,
    );
    for (let i = 1; i < points.length; i++) {
      expect(points[i]).toBeGreaterThanOrEqual(points[i - 1] as number);
    }
    expect(points.at(-1)).toBe(MAX_WAITING);
  });

  it('caps at 24 hours however old the request is', () => {
    const atCap = new Date(clock.now() - 24 * 3_600_000).toISOString();
    const wayPast = new Date(clock.now() - 400 * 3_600_000).toISOString();
    expect(
      base({ requestCreatedAt: atCap }).breakdown.find((f) => f.factor === 'waiting')?.points,
    ).toBe(MAX_WAITING);
    expect(
      base({ requestCreatedAt: wayPast }).breakdown.find((f) => f.factor === 'waiting')?.points,
    ).toBe(MAX_WAITING);
  });

  it('never goes negative for a future timestamp', () => {
    const future = new Date(clock.now() + 5 * 3_600_000).toISOString();
    expect(
      base({ requestCreatedAt: future }).breakdown.find((f) => f.factor === 'waiting')?.points,
    ).toBe(0);
  });
});

describe('the breakdown is the score', () => {
  const cases = [
    { urgency: 'CRITICAL' as const, coldBoost: 20, volunteer: SAME_SPOT, agedHours: 24 },
    { urgency: 'LOW' as const, coldBoost: 0, volunteer: undefined, agedHours: 0 },
    { urgency: 'HIGH' as const, coldBoost: 7, volunteer: { lat: 28.75, lng: 77.2 }, agedHours: 5 },
    {
      urgency: 'NORMAL' as const,
      coldBoost: 13,
      volunteer: { lat: 28.6, lng: 77.0 },
      agedHours: 13,
    },
  ];

  it.each(cases)('breakdown sums to score for %o', (c) => {
    const result = base({
      urgency: c.urgency,
      coldBoost: c.coldBoost,
      ...(c.volunteer ? { volunteer: c.volunteer } : {}),
      requestCreatedAt: new Date(clock.now() - c.agedHours * 3_600_000).toISOString(),
    });
    const sum = result.breakdown.reduce((total, f) => total + f.points, 0);
    expect(sum).toBe(result.score);
    expect(Number.isInteger(result.score)).toBe(true);
  });

  it('always returns all four factors, in a stable order', () => {
    expect(base().breakdown.map((f) => f.factor)).toEqual([
      'urgency',
      'cold',
      'distance',
      'waiting',
    ]);
  });

  it('stays inside 0..100 at both extremes', () => {
    const best = base({
      urgency: 'CRITICAL',
      coldBoost: MAX_COLD,
      volunteer: SAME_SPOT,
      requestCreatedAt: new Date(clock.now() - 48 * 3_600_000).toISOString(),
    });
    expect(best.score).toBe(MAX_URGENCY + MAX_COLD + MAX_DISTANCE + MAX_WAITING);
    expect(best.score).toBe(100);

    const worst = base({ urgency: 'LOW', coldBoost: 0, volunteer: undefined });
    expect(worst.score).toBe(5);
    expect(worst.score).toBeGreaterThanOrEqual(0);
  });

  it('never reports a point total above a factor maximum', () => {
    const result = base({ urgency: 'CRITICAL', coldBoost: 50, volunteer: SAME_SPOT });
    for (const factor of result.breakdown) {
      expect(factor.points).toBeLessThanOrEqual(factor.max);
      expect(factor.points).toBeGreaterThanOrEqual(0);
    }
  });
});

describe('haversine', () => {
  it('is zero for the same point', () => {
    expect(haversineKm(CENTRE, CENTRE)).toBe(0);
  });

  it('matches a known Delhi distance within a few percent', () => {
    // Pitampura -> Saket is roughly 20 km as the crow flies.
    const km = haversineKm({ lat: 28.6942, lng: 77.1314 }, { lat: 28.5245, lng: 77.2066 });
    expect(km).toBeGreaterThan(18);
    expect(km).toBeLessThan(22);
  });

  it('is symmetric', () => {
    const a = { lat: 28.69, lng: 77.13 };
    const b = { lat: 28.52, lng: 77.2 };
    expect(haversineKm(a, b)).toBeCloseTo(haversineKm(b, a), 9);
  });
});

describe('hoursBetween', () => {
  it('handles a malformed timestamp as zero rather than NaN', () => {
    expect(hoursBetween('not-a-date', clock.now())).toBe(0);
  });
});
