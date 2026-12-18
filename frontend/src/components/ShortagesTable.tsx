/**
 * What is still short, worst first.
 *
 * Derived entirely from GET /requests, which an admin receives in full. No
 * stored "shortage" state exists and none is invented here: a row is short
 * because its remaining is above zero right now.
 */

import { AlertTriangle } from 'lucide-react';
import { UrgencyChip } from './UrgencyChip.jsx';
import { OrgName } from './VerifiedBadge.jsx';
import { EmptyState } from './EmptyState.jsx';
import type { ShelterRequest } from '../api/types.js';
import type { OrgIndex } from '../lib/orgs.js';
import { useCatalogNames } from '../hooks/useCatalogNames.js';

const RANK: Record<ShelterRequest['urgency'], number> = {
  CRITICAL: 0,
  HIGH: 1,
  NORMAL: 2,
  LOW: 3,
};

export function shortagesFrom(requests: readonly ShelterRequest[]): ShelterRequest[] {
  return requests
    .filter((r) => r.lab !== true && !r.cancelledAt && r.remaining > 0)
    .sort((a, b) => RANK[a.urgency] - RANK[b.urgency] || b.remaining - a.remaining);
}

export function ShortagesTable({
  requests,
  orgs,
  limit,
}: {
  requests: readonly ShelterRequest[];
  orgs: OrgIndex;
  /** Show only the worst few; the full list lives on the Requests page. */
  limit?: number;
}) {
  const catalog = useCatalogNames();
  const all = shortagesFrom(requests);
  const rows = limit === undefined ? all : all.slice(0, limit);

  if (rows.length === 0) {
    return (
      <EmptyState icon={AlertTriangle} title="Nothing is short right now">
        Every open request is covered. New ones appear here within five seconds.
      </EmptyState>
    );
  }

  return (
    <div className="overflow-x-auto rounded-control border border-line bg-surface">
      <table className="w-full text-left text-sm">
        <caption className="sr-only">Requests still short of what they asked for.</caption>
        <thead className="bg-app-from/60 text-xs uppercase tracking-wide text-ink-soft">
          <tr>
            <th scope="col" className="px-3 py-2 font-semibold">
              Urgency
            </th>
            <th scope="col" className="px-3 py-2 font-semibold">
              Shelter
            </th>
            <th scope="col" className="px-3 py-2 font-semibold">
              Item
            </th>
            <th scope="col" className="px-3 py-2 text-right font-semibold">
              Still short
            </th>
            <th scope="col" className="px-3 py-2 text-right font-semibold">
              People
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line/70">
          {rows.map((r) => (
            <tr key={r.reqId}>
              <td className="px-3 py-2">
                <UrgencyChip urgency={r.urgency} />
              </td>
              <td className="px-3 py-2 text-ink">
                <OrgName
                  name={orgs.nameOf(r.shelterId, r.shelterId)}
                  verified={orgs.isVerified(r.shelterId)}
                />
              </td>
              <td className="px-3 py-2 text-ink-soft">{catalog.name(r.itemId)}</td>
              <td className="px-3 py-2 text-right font-bold tabular-nums text-ink">
                {r.remaining} of {r.qtyNeeded}
              </td>
              <td className="px-3 py-2 text-right tabular-nums text-ink-soft">{r.peopleCount}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
