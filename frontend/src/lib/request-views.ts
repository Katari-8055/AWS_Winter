/**
 * How the requests list is split and ordered: Active versus History, and the
 * priority filter. Pure functions over what GET /requests returned; nothing
 * here derives a status (the server does, AGENTS.md rule 8).
 */

import type { RequestStatus, ShelterRequest, Urgency } from '../api/types.js';

export type RequestView = 'active' | 'history';
export type UrgencyFilter = 'ALL' | Urgency;

export const URGENCY_ORDER: readonly Urgency[] = ['CRITICAL', 'HIGH', 'NORMAL', 'LOW'];

const RANK: Record<Urgency, number> = { CRITICAL: 0, HIGH: 1, NORMAL: 2, LOW: 3 };

/** Finished requests: everything arrived, or the shelter called it off. */
const CLOSED: readonly RequestStatus[] = ['Completed', 'Cancelled'];

export function viewOf(request: ShelterRequest): RequestView {
  return CLOSED.includes(request.status) ? 'history' : 'active';
}

/** Most urgent first; within one urgency, the most still missing first. */
export function activeRequests(
  requests: readonly ShelterRequest[],
  urgency: UrgencyFilter = 'ALL',
): ShelterRequest[] {
  return requests
    .filter((r) => viewOf(r) === 'active' && (urgency === 'ALL' || r.urgency === urgency))
    .sort(
      (a, b) =>
        RANK[a.urgency] - RANK[b.urgency] ||
        b.remaining - a.remaining ||
        (a.createdAt < b.createdAt ? 1 : -1),
    );
}

/** Newest finish first. A cancel has a time; a completion is dated by its request. */
export function historyRequests(requests: readonly ShelterRequest[]): ShelterRequest[] {
  const when = (r: ShelterRequest) => r.cancelledAt ?? r.createdAt;
  return requests
    .filter((r) => viewOf(r) === 'history')
    .sort((a, b) => (when(a) < when(b) ? 1 : when(a) > when(b) ? -1 : 0));
}

/** Active requests per urgency, for the counts on the filter chips. */
export function urgencyCounts(requests: readonly ShelterRequest[]): Record<UrgencyFilter, number> {
  const active = requests.filter((r) => viewOf(r) === 'active');
  const counts = { ALL: active.length, CRITICAL: 0, HIGH: 0, NORMAL: 0, LOW: 0 };
  for (const r of active) counts[r.urgency] += 1;
  return counts;
}

export function isRequestView(value: string | null): value is RequestView {
  return value === 'active' || value === 'history';
}

export function isUrgencyFilter(value: string | null): value is UrgencyFilter {
  return value === 'ALL' || URGENCY_ORDER.includes(value as Urgency);
}
