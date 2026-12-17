/**
 * How much of a request is covered.
 *
 * Three numbers, and they come from the server: qtyNeeded, remaining and
 * confirmedQty. Confirmed is what has actually arrived; the middle band is
 * promised but not yet delivered. Keeping them visually distinct is the point -
 * "covered" and "delivered" are not the same thing, and a shelter planning its
 * night needs to see which it has.
 */

import { useTranslation } from 'react-i18next';
import type { ShelterRequest } from '../api/types.js';

export function CoverageBar({ request }: { request: ShelterRequest }) {
  const { t } = useTranslation();
  const need = Math.max(1, request.qtyNeeded);
  const confirmed = Math.min(request.confirmedQty, need);
  const claimed = Math.max(0, Math.min(need - request.remaining - confirmed, need - confirmed));
  const open = Math.max(0, need - confirmed - claimed);
  /*
   * A cancelled request still has a shortfall on paper, but no volunteer can
   * claim it. Calling that "still open" next to a Cancelled chip reads as a
   * contradiction, so the same number is named for what it actually is.
   */
  const cancelled = Boolean(request.cancelledAt);
  const openLabel = cancelled ? t('coverage.noLongerNeeded') : t('coverage.stillOpen');

  const pct = (n: number) => `${(n / need) * 100}%`;

  return (
    <div>
      <div className="flex items-baseline justify-between text-sm">
        <span className="font-medium text-navy">{request.status}</span>
        <span className="tabular-nums text-navy/70">
          {confirmed} of {request.qtyNeeded} received
        </span>
      </div>

      <div
        className="mt-2 flex h-3 overflow-hidden rounded-full bg-navy/10"
        role="meter"
        aria-valuenow={confirmed}
        aria-valuemin={0}
        aria-valuemax={request.qtyNeeded}
        aria-label={t('coverage.aria', {
          confirmed,
          needed: request.qtyNeeded,
          claimed,
          open,
          openLabel: openLabel.toLowerCase(),
        })}
      >
        <div className="bg-emerald-600" style={{ width: pct(confirmed) }} />
        <div className="bg-amber" style={{ width: pct(claimed) }} />
      </div>

      <dl className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-navy/60">
        <div className="flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-emerald-600" aria-hidden="true" />
          <dt>{t('coverage.received')}</dt>
          <dd className="font-semibold tabular-nums">{confirmed}</dd>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-amber" aria-hidden="true" />
          <dt>{t('coverage.onTheWay')}</dt>
          <dd className="font-semibold tabular-nums">{claimed}</dd>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-navy/20" aria-hidden="true" />
          <dt>{openLabel}</dt>
          <dd className="font-semibold tabular-nums">{open}</dd>
        </div>
      </dl>
    </div>
  );
}
