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
   * contradiction, so the same number is named for what it actually is, and
   * its part of the track is hatched: written off, not missing.
   */
  const cancelled = Boolean(request.cancelledAt);
  const openLabel = cancelled ? t('coverage.noLongerNeeded') : t('coverage.stillOpen');
  const percent = Math.round((confirmed / need) * 100);

  const pct = (n: number) => `${(n / need) * 100}%`;

  /* A row of zeros says nothing; only the bands that exist get a legend entry. */
  const legend = [
    { key: 'received', dot: 'bg-accent-green', label: t('coverage.received'), value: confirmed },
    { key: 'onTheWay', dot: 'bg-amber', label: t('coverage.onTheWay'), value: claimed },
    {
      key: 'open',
      dot: cancelled ? 'wr-hatch bg-line' : 'bg-line',
      label: openLabel,
      value: open,
    },
  ].filter((row) => row.value > 0);

  const nothingArrived = cancelled && confirmed === 0 && claimed === 0;

  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-sm font-semibold tabular-nums text-ink">
          {t('coverage.summary', { confirmed, needed: request.qtyNeeded })}
        </p>
        <span
          className={`text-sm font-bold tabular-nums ${percent > 0 ? 'text-accent-green' : 'text-ink-soft'}`}
          aria-hidden="true"
        >
          {percent}%
        </span>
      </div>

      <div
        className={`mt-2 flex h-2.5 overflow-hidden rounded-full ${cancelled ? 'wr-hatch bg-line/70' : 'bg-line'}`}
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
        <div className="wr-grow bg-accent-green" style={{ width: pct(confirmed) }} />
        <div className="wr-grow bg-amber" style={{ width: pct(claimed) }} />
      </div>

      {nothingArrived ? (
        <p className="mt-2 text-xs text-ink-soft">{t('coverage.cancelledBeforeArrival')}</p>
      ) : (
        <dl className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-soft">
          {legend.map((row) => (
            <div key={row.key} className="flex items-center gap-1.5">
              <span className={`h-2 w-2 rounded-full ${row.dot}`} aria-hidden="true" />
              <dt>{row.label}</dt>
              <dd className="font-semibold tabular-nums text-ink">{row.value}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}
