/**
 * The ledger as a timeline, one running balance per item.
 *
 * Rule 10: no stored balance. The figures beside each row are computed here,
 * from the immutable deltas, in the order the events happened.
 */

import { ScrollText } from 'lucide-react';
import { useLedger } from '../hooks/useApi.js';
import { EmptyState } from '../components/EmptyState.jsx';
import { ErrorText } from '../components/ErrorText.jsx';
import { SkeletonRows } from '../components/Skeleton.jsx';
import { byItem, REASON_LABEL, type LedgerEntry } from '../lib/ledger.js';
import { useCatalogNames } from '../hooks/useCatalogNames.js';

function Delta({ value }: { value: number }) {
  if (value === 0) return <span className="text-navy/30">—</span>;
  const positive = value > 0;
  return (
    <span className={`font-semibold tabular-nums ${positive ? 'text-emerald-700' : 'text-navy'}`}>
      {positive ? '+' : ''}
      {value}
    </span>
  );
}

function EntryRow({ entry }: { entry: LedgerEntry }) {
  return (
    <li className="flex flex-wrap items-baseline gap-x-4 gap-y-1 px-4 py-3 text-sm">
      <time dateTime={entry.ts} className="w-36 shrink-0 tabular-nums text-navy/50">
        {new Date(entry.ts).toLocaleString(undefined, {
          month: 'short',
          day: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
        })}
      </time>

      <span className="min-w-0 flex-1 text-navy">
        {REASON_LABEL[entry.reason] ?? entry.reason}
        <span className="ml-2 text-xs text-navy/40">{entry.refId}</span>
      </span>

      <span className="w-20 shrink-0 text-right">
        <Delta value={entry.deltaAvailable} />
      </span>
      <span className="w-20 shrink-0 text-right">
        <Delta value={entry.deltaReserved} />
      </span>
      <span className="w-28 shrink-0 text-right tabular-nums text-navy/70">
        {entry.availableAfter} free / {entry.reservedAfter} held
      </span>
    </li>
  );
}

export default function CentreLedgerPage() {
  const catalog = useCatalogNames();
  const { data, isPending, isError, error, refetch } = useLedger({ limit: 200 });
  const groups = byItem(data?.ledger ?? []);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold text-navy">Stock ledger</h1>
        <p className="mt-1 text-sm text-navy/60">
          Every movement, newest first. The balance beside each row is worked out from the deltas -
          nothing stores a total.
        </p>
      </div>

      {isPending ? (
        <SkeletonRows rows={6} label="Loading the ledger" />
      ) : isError ? (
        <ErrorText error={error} onRetry={() => void refetch()} />
      ) : groups.size === 0 ? (
        <EmptyState icon={ScrollText} title="Nothing has moved yet">
          Record a donation on the stock page and the first row appears here.
        </EmptyState>
      ) : (
        <div className="space-y-5">
          {[...groups.entries()]
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([itemId, entries]) => (
              <section
                key={itemId}
                className="overflow-hidden rounded-xl border border-navy/10 bg-white shadow-sm"
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-navy/10 bg-ice px-4 py-3">
                  <h2 className="font-semibold text-navy">{catalog.name(itemId)}</h2>
                  <p className="text-sm tabular-nums text-navy/70">
                    {entries[0]?.availableAfter ?? 0} available · {entries[0]?.reservedAfter ?? 0}{' '}
                    reserved
                  </p>
                </div>

                <div className="hidden flex-wrap gap-x-4 border-b border-navy/5 px-4 py-2 text-xs font-semibold uppercase tracking-wide text-navy/50 sm:flex">
                  <span className="w-36 shrink-0">When</span>
                  <span className="min-w-0 flex-1">What happened</span>
                  <span className="w-20 shrink-0 text-right">Available</span>
                  <span className="w-20 shrink-0 text-right">Reserved</span>
                  <span className="w-28 shrink-0 text-right">Balance after</span>
                </div>

                <ul className="divide-y divide-navy/5">
                  {entries.map((entry) => (
                    <EntryRow key={entry.ledgerId} entry={entry} />
                  ))}
                </ul>
              </section>
            ))}
        </div>
      )}
    </div>
  );
}
