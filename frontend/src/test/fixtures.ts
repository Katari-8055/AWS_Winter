/** Shared test data, shaped like what the API actually sends. */

import type { Claim, ScoreFactor, ShelterRequest, Task } from '../api/types.js';

export const BREAKDOWN: ScoreFactor[] = [
  { factor: 'urgency', points: 40, max: 40, reason: 'Critical request' },
  { factor: 'cold', points: 20, max: 20, reason: 'Cold area 4C' },
  { factor: 'distance', points: 20, max: 25, reason: '4.0 km from you' },
  { factor: 'waiting', points: 6, max: 15, reason: 'Waiting 9 hours' },
];

export function makeTask(overrides: Partial<Task> = {}): Task {
  return {
    requestId: 'req-a-blanket',
    centreId: 'centre-north',
    shelterId: 'shelter-a',
    shelterName: 'Okhla Night Shelter (sample)',
    centreName: 'North Donation Centre (sample)',
    itemId: 'BLANKET',
    itemNameEn: 'Blanket',
    itemNameHi: 'कंबल',
    urgency: 'CRITICAL',
    peopleCount: 40,
    suggestedQty: 20,
    availableAtCentre: 60,
    remaining: 50,
    distanceKm: 4.0,
    score: 86,
    breakdown: BREAKDOWN,
    requestCreatedAt: '2026-12-16T03:00:00.000Z',
    shelterArea: 'Okhla',
    ...overrides,
  };
}

export function makeClaim(overrides: Partial<Claim> = {}): Claim {
  return {
    claimId: 'claim-1',
    requestId: 'req-a-blanket',
    centreId: 'centre-north',
    itemId: 'BLANKET',
    qty: 20,
    trimmedQty: 0,
    volunteerId: 'vol-demo',
    status: 'CLAIMED',
    createdAt: '2026-12-16T11:00:00.000Z',
    expiresAt: '2026-12-16T11:15:00.000Z',
    ...overrides,
  };
}

export function makeRequest(overrides: Partial<ShelterRequest> = {}): ShelterRequest {
  return {
    reqId: 'req-a-blanket',
    shelterId: 'shelter-a',
    itemId: 'BLANKET',
    qtyNeeded: 50,
    remaining: 30,
    confirmedQty: 0,
    urgency: 'CRITICAL',
    peopleCount: 40,
    note: 'Night temperatures below 5C.',
    createdAt: '2026-12-16T03:00:00.000Z',
    status: 'Partially covered',
    ...overrides,
  };
}
