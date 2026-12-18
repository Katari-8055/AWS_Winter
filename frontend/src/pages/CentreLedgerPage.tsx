/**
 * The ledger as a timeline, one running balance per item.
 *
 * Rule 10: no stored balance. The figures beside each row are computed here,
 * from the immutable deltas, in the order the events happened.
 */

import { ScrollText } from 'lucide-react';
import { PageHeader } from '../components/PageHeader.jsx';
import { useLedger } from '../hooks/useApi.js';
import { EmptyState } from '../components/EmptyState.jsx';
import { SkeletonRows } from '../components/Skeleton.jsx';
import { DataBlock } from '../components/ui/DataBlock.jsx';
import { Reveal } from '../components/ui/Reveal.jsx';
import { byItem, REASON_LABEL, type LedgerEntry } from '../lib/ledger.js';
import { useCatalogNames } from '../hooks/useCatalogNames.js';

function Delta({ value }: { value: number }) {
  if (value === 0) return <span className="text-ink/25">—</span>;
  const positive = value > 0;
  return (
    <span
      className={`font-bold tabular-nums ${positive ? 'text-accent-green' : 'text-accent-red'}`}
    >
      {positive ? '+' : ''}
      {value}
    </span>
  );
}

function EntryRow({ entry }: { entry: LedgerEntry }) {
  return (
    <li className="flex flex-wrap items-baseline gap-x-4 gap-y-1 px-5 py-3 text-sm transition hover:bg-app-to">
      <time dateTime={entry.ts} className="w-36 shrink-0 tabular-nums text-ink-soft">
        {new Date(entry.ts).toLocaleString(undefined, {
          month: 'short',
          day: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
        })}
      </time>

      <span className="min-w-0 flex-1 font-semibold text-ink">
        {REASON_LABEL[entry.reason] ?? entry.reason}
        <span className="ml-2 font-normal text-xs text-ink-soft/70">{entry.refId}</span>
      </span>

      <span className="w-20 shrink-0 text-right">
        <Delta value={entry.deltaAvailable} />
      </span>
      <span className="w-20 shrink-0 text-right">
        <Delta value={entry.deltaReserved} />
      </span>
      <span className="w-28 shrink-0 text-right tabular-nums text-ink-soft">
        {entry.availableAfter} free / {entry.reservedAfter} held
      </span>
    </li>
  );
}

export default function CentreLedgerPage() {
  const catalog = useCatalogNames();
  const query = useLedger({ limit: 200 });
  const groups = byItem(query.data?.ledger ?? []);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Stock ledger"
        lead="Every movement, newest first. The balance beside each row is worked out from the deltas - nothing stores a total."
      />

      <DataBlock
        state={query}
        skeleton={<SkeletonRows rows={6} label="Loading the ledger" />}
        isEmpty={groups.size === 0}
        empty={
          <EmptyState icon={ScrollText} title="Nothing has moved yet">
            Record a donation on the stock page and the first row appears here.
          </EmptyState>
        }
      >
        <div className="space-y-5">
          {[...groups.entries()]
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([itemId, entries], index) => (
              <Reveal
                as="section"
                key={itemId}
                index={index}
                className="overflow-hidden rounded-card border border-line bg-surface shadow-card"
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-line bg-surface-sunk px-5 py-4">
                  <h2 className="font-bold text-ink">{catalog.name(itemId)}</h2>
                  <p className="text-sm font-semibold tabular-nums text-ink-soft">
                    {entries[0]?.availableAfter ?? 0} available · {entries[0]?.reservedAfter ?? 0}{' '}
                    reserved
                  </p>
                </div>

                <div className="hidden flex-wrap gap-x-4 border-b border-line px-5 py-2.5 text-xs font-bold uppercase tracking-wide text-ink-soft sm:flex">
                  <span className="w-36 shrink-0">When</span>
                  <span className="min-w-0 flex-1">What happened</span>
                  <span className="w-20 shrink-0 text-right">Available</span>
                  <span className="w-20 shrink-0 text-right">Reserved</span>
                  <span className="w-28 shrink-0 text-right">Balance after</span>
                </div>

                <ul className="divide-y divide-line">
                  {entries.map((entry) => (
                    <EntryRow key={entry.ledgerId} entry={entry} />
                  ))}
                </ul>
              </Reveal>
            ))}
        </div>
      </DataBlock>
    </div>
  );
}
