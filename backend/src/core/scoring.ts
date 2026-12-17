/**
 * Match scoring (AGENTS.md rule 5). Pure: no clock, no I/O, no config.
 *
 *   score (0-100) = urgency + cold + distance + waiting
 *     urgency  (0-40): CRITICAL 40, HIGH 30, NORMAL 15, LOW 5
 *     cold     (0-20): AREA(shelter.area).coldBoost, capped at 20
 *     distance (0-25): 25 * (1 - min(km, 20) / 20), volunteer -> centre
 *     waiting  (0-15): 15 * min(hoursSinceCreated, 24) / 24
 *
 * Each factor is rounded to an integer and the score is their SUM, so the
 * "Why this match" breakdown always adds up to the number shown. Rounding a
 * float total instead would let the panel disagree with the headline figure.
 */

import type { ScoreFactor, Urgency } from './types.js';

export const MAX_URGENCY = 40;
export const MAX_COLD = 20;
export const MAX_DISTANCE = 25;
export const MAX_WAITING = 15;

/** Beyond this distance the distance factor is 0. */
export const DISTANCE_HORIZON_KM = 20;
/** Beyond this age the waiting factor is at its maximum. */
export const WAITING_HORIZON_HOURS = 24;

const URGENCY_POINTS: Record<Urgency, number> = {
  CRITICAL: 40,
  HIGH: 30,
  NORMAL: 15,
  LOW: 5,
};

export interface LatLng {
  lat: number;
  lng: number;
}

export interface ScoreInput {
  urgency: Urgency;
  /** AREA(shelter.area).coldBoost. Missing area row counts as 0. */
  coldBoost?: number;
  /**
   * AREA(shelter.area).reason, e.g. "Cold area 4C".
   *
   * The temperature itself, so the card can say how cold it is rather than
   * only that a boost applied. Optional: an area with no reading has none.
   */
  coldReason?: string;
  /** Volunteer position. Undefined when the profile has no location. */
  volunteer?: LatLng;
  /** Centre position: the volunteer travels to the centre to collect. */
  centre: LatLng;
  /** ISO timestamp the request was raised. */
  requestCreatedAt: string;
  /** Milliseconds since epoch, from the Clock port. Never Date.now() in here. */
  nowMs: number;
}

export interface ScoreResult {
  score: number;
  breakdown: ScoreFactor[];
  /** Undefined when the volunteer has no location. */
  distanceKm?: number;
}

const EARTH_RADIUS_KM = 6371;

const toRadians = (degrees: number): number => (degrees * Math.PI) / 180;

/** Great-circle distance in kilometres. */
export function haversineKm(a: LatLng, b: LatLng): number {
  const dLat = toRadians(b.lat - a.lat);
  const dLng = toRadians(b.lng - a.lng);
  const lat1 = toRadians(a.lat);
  const lat2 = toRadians(b.lat);

  const h = Math.sin(dLat / 2) ** 2 + Math.sin(dLng / 2) ** 2 * Math.cos(lat1) * Math.cos(lat2);
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function hoursBetween(fromIso: string, toMs: number): number {
  const fromMs = new Date(fromIso).getTime();
  if (Number.isNaN(fromMs)) return 0;
  return Math.max(0, (toMs - fromMs) / 3_600_000);
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

const round = (n: number): number => Math.round(n);

export function urgencyPoints(urgency: Urgency): number {
  return URGENCY_POINTS[urgency];
}

export function scoreTask(input: ScoreInput): ScoreResult {
  const breakdown: ScoreFactor[] = [];

  // --- urgency ---
  const urgency = urgencyPoints(input.urgency);
  breakdown.push({
    factor: 'urgency',
    points: urgency,
    max: MAX_URGENCY,
    reason: `Request marked ${input.urgency}`,
  });

  // --- cold ---
  const cold = round(clamp(input.coldBoost ?? 0, 0, MAX_COLD));
  breakdown.push({
    factor: 'cold',
    points: cold,
    max: MAX_COLD,
    reason:
      cold > 0
        ? // Prefer the weather row's own wording, which names the temperature.
          `${input.coldReason ?? "Cold alert in the shelter's area"} (+${cold})`
        : (input.coldReason ?? 'No cold alert in this area'),
  });

  // --- distance ---
  let distanceKm: number | undefined;
  let distance = 0;
  let distanceReason = 'Volunteer location unknown, so distance scores 0';
  if (input.volunteer) {
    distanceKm = haversineKm(input.volunteer, input.centre);
    const capped = Math.min(distanceKm, DISTANCE_HORIZON_KM);
    distance = round(MAX_DISTANCE * (1 - capped / DISTANCE_HORIZON_KM));
    distanceReason =
      distanceKm >= DISTANCE_HORIZON_KM
        ? `Centre is ${distanceKm.toFixed(1)} km away, beyond the ${DISTANCE_HORIZON_KM} km horizon`
        : `Centre is ${distanceKm.toFixed(1)} km away`;
  }
  breakdown.push({
    factor: 'distance',
    points: distance,
    max: MAX_DISTANCE,
    reason: distanceReason,
  });

  // --- waiting ---
  const hoursWaiting = hoursBetween(input.requestCreatedAt, input.nowMs);
  const cappedHours = Math.min(hoursWaiting, WAITING_HORIZON_HOURS);
  const waiting = round((MAX_WAITING * cappedHours) / WAITING_HORIZON_HOURS);
  breakdown.push({
    factor: 'waiting',
    points: waiting,
    max: MAX_WAITING,
    reason:
      hoursWaiting >= WAITING_HORIZON_HOURS
        ? `Waiting ${Math.floor(hoursWaiting)}h, at the ${WAITING_HORIZON_HOURS}h cap`
        : `Waiting ${hoursWaiting.toFixed(1)}h`,
  });

  // The score IS the sum of what the panel shows.
  const score = breakdown.reduce((total, factor) => total + factor.points, 0);

  return { score, breakdown, ...(distanceKm === undefined ? {} : { distanceKm }) };
}
