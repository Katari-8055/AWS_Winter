import { describe, expect, it } from 'vitest';
import type { RequestStatus, ShelterRequest, Urgency } from '../api/types.js';
import { activeRequests, historyRequests, urgencyCounts, viewOf } from './request-views.js';

function req(
  reqId: string,
  urgency: Urgency,
  status: RequestStatus,
  extra: Partial<ShelterRequest> = {},
): ShelterRequest {
  return {
    reqId,
    shelterId: 'shelter-a',
    itemId: 'BLANKET',
    qtyNeeded: 50,
    remaining: 50,
    confirmedQty: 0,
    urgency,
    peopleCount: 10,
    createdAt: '2026-12-18T10:00:00.000Z',
    status,
    ...extra,
  };
}

const ALL = [
  req('low-open', 'LOW', 'Open'),
  req('crit-small', 'CRITICAL', 'Partially covered', { remaining: 5 }),
  req('crit-big', 'CRITICAL', 'Open', { remaining: 40 }),
  req('high-covered', 'HIGH', 'Covered', { remaining: 0 }),
  req('done', 'CRITICAL', 'Completed', {
    remaining: 0,
    confirmedQty: 50,
    createdAt: '2026-12-17T09:00:00.000Z',
  }),
  req('called-off', 'NORMAL', 'Cancelled', { cancelledAt: '2026-12-18T12:00:00.000Z' }),
];

describe('request views', () => {
  it('puts Completed and Cancelled in History, everything else in Active', () => {
    expect(ALL.filter((r) => viewOf(r) === 'history').map((r) => r.reqId)).toEqual([
      'done',
      'called-off',
    ]);
  });

  it('orders Active by urgency, then by how much is still missing', () => {
    expect(activeRequests(ALL).map((r) => r.reqId)).toEqual([
      'crit-big',
      'crit-small',
      'high-covered',
      'low-open',
    ]);
  });

  it('filters Active by one urgency, never leaking History rows', () => {
    expect(activeRequests(ALL, 'CRITICAL').map((r) => r.reqId)).toEqual(['crit-big', 'crit-small']);
    expect(activeRequests(ALL, 'NORMAL')).toEqual([]);
  });

  it('orders History newest first, a cancel dated by when it was cancelled', () => {
    expect(historyRequests(ALL).map((r) => r.reqId)).toEqual(['called-off', 'done']);
  });

  it('counts Active requests per urgency for the chips', () => {
    expect(urgencyCounts(ALL)).toEqual({ ALL: 4, CRITICAL: 2, HIGH: 1, NORMAL: 0, LOW: 1 });
  });
});
