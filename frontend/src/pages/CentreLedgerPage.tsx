/**
 * The ledger as a timeline, one running balance per item.
 *
 * Rule 10: no stored balance. The figures beside each row are computed here,
 * from the immutable deltas, in the order the events happened.
 */

import { useState } from 'react';
import { ArrowDownLeft, ArrowUpRight, ScrollText } from 'lucide-react';
import { PageHeader } from '../components/PageHeader.jsx';
import { useLedger } from '../hooks/useApi.js';
import { EmptyState } from '../components/EmptyState.jsx';
import { SkeletonRows } from '../components/Skeleton.jsx';
import { DataBlock } from '../components/ui/DataBlock.jsx';
import { Reveal } from '../components/ui/Reveal.jsx';
import { Sparkline } from '../components/ui/Viz.jsx';
import { byItem, REASON_LABEL, type LedgerEntry } from '../lib/ledger.js';
import { useCatalogNames } from '../hooks/useCatalogNames.js';

function Delta({ value, label }: { value: number; label: string }) {
  if (value === 0) {
    return (
      <span className="text-ink/25">
        <span aria-hidden="true">—</span>
        <span className="sr-only">{label}: no change</span>
      </span>
    );
  }
  const positive = value > 0;
  return (
    <span
      className={`inline-flex items-center gap-0.5 font-bold tabular-nums ${positive ? 'text-pine' : 'text-accent-red'}`}
    >
      <span className="sr-only">{label}: </span>
      {positive ? '+' : ''}
      {value}
    </span>
  );
}

function EntryRow({ entry, index }: { entry: LedgerEntry; index: number }) {
  const net = entry.deltaAvailable + entry.deltaReserved;
  const inbound = net > 0 || (net === 0 && entry.deltaAvailable > 0);
  return (
    <Reveal as="li" index={index} className="relative flex gap-4 pb-6 last:pb-0">
      <span
        className={`relative z-10 flex h-8 w-8 shrink-0 items-center justify-center rounded-full ring-4 ring-surface ${
          inbound ? 'bg-pine-soft text-pine' : 'bg-ice text-accent-blue'
        }`}
        aria-hidden="true"
      >
        {inbound ? <ArrowDownLeft className="h-4 w-4" /> : <ArrowUpRight className="h-4 w-4" />}
      </span>
      <div className="min-w-0 flex-1 rounded-control border border-line bg-surface px-4 py-3 transition hover:border-line-strong">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <p className="font-semibold text-ink">{REASON_LABEL[entry.reason] ?? entry.reason}</p>
          <time dateTime={entry.ts} className="text-xs tabular-nums text-ink-faint">
            {new Date(entry.ts).toLocaleString(undefined, {
              month: 'short',
              day: 'numeric',
              hour: '2-digit',
              minute: '2-digit',
            })}
          </time>
        </div>
        <p className="mt-0.5 truncate font-mono text-[11px] text-ink-faint">{entry.refId}</p>
        <div className="mt-2.5 flex flex-wrap items-center gap-x-5 gap-y-1 text-sm">
          <span className="text-xs text-ink-soft">
            Available <Delta value={entry.deltaAvailable} label="Available" />
          </span>
          <span className="text-xs text-ink-soft">
            Reserved <Delta value={entry.deltaReserved} label="Reserved" />
          </span>
          <span className="ml-auto rounded-full bg-surface-sunk px-2.5 py-0.5 text-xs font-semibold tabular-nums text-ink-soft ring-1 ring-inset ring-line">
            {entry.availableAfter} free / {entry.reservedAfter} held
          </span>
        </div>
      </div>
    </Reveal>
  );
}

export default function CentreLedgerPage() {
  const catalog = useCatalogNames();
  const query = useLedger({ limit: 200 });
  const groups = byItem(query.data?.ledger ?? []);
  const items = [...groups.entries()].sort(([a], [b]) => a.localeCompare(b));
  const [picked, setPicked] = useState<string | null>(null);
  const current = items.find(([id]) => id === picked) ?? items[0];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Audit trail"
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
        <div className="grid items-start gap-6 lg:grid-cols-[300px_minmax(0,1fr)]">
          {/* Items: one button each, with its available balance over time. */}
          <nav aria-label="Items in the ledger" className="min-w-0 lg:sticky lg:top-24">
            <ul className="wr-no-scrollbar -mx-4 flex gap-3 overflow-x-auto px-4 pb-1 lg:mx-0 lg:flex-col lg:overflow-visible lg:px-0">
              {items.map(([itemId, entries]) => {
                const active = current?.[0] === itemId;
                const series = [...entries].reverse().map((e) => e.availableAfter);
                return (
                  <li key={itemId} className="shrink-0 lg:shrink">
                    <button
                      type="button"
                      aria-pressed={active}
                      onClick={() => {
                        setPicked(itemId);
                      }}
                      className={`flex w-56 cursor-pointer items-center justify-between gap-3 rounded-card border p-3.5 text-left transition duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-blue lg:w-full ${
                        active
                          ? 'border-amber/50 bg-amber/15 text-amber shadow-lift'
                          : 'border-line bg-surface text-ink shadow-card hover:border-line-strong'
                      }`}
                    >
                      <span className="min-w-0">
                        <span className="block truncate font-bold">{catalog.name(itemId)}</span>
                        <span
                          className={`text-xs tabular-nums ${active ? 'text-white/70' : 'text-ink-soft'}`}
                        >
                          {entries[0]?.availableAfter ?? 0} available · {entries.length}{' '}
                          {entries.length === 1 ? 'row' : 'rows'}
                        </span>
                      </span>
                      <Sparkline
                        points={series}
                        width={72}
                        height={30}
                        stroke={active ? 'var(--color-amber)' : 'var(--color-pine)'}
                        fill={active ? 'rgb(245 165 36 / 0.18)' : 'rgb(125 211 166 / 0.14)'}
                        label={`${catalog.name(itemId)}: available balance over ${entries.length} movements`}
                      />
                    </button>
                  </li>
                );
              })}
            </ul>
          </nav>

          {current ? (
            <section
              aria-labelledby="ledger-item"
              className="min-w-0 rounded-card border border-line bg-surface p-5 shadow-card sm:p-6"
            >
              <div className="flex flex-wrap items-end justify-between gap-3 border-b border-line pb-4">
                <div>
                  <p className="wr-eyebrow text-ink-faint">{current[0]}</p>
                  <h2 id="ledger-item" className="wr-display mt-1 text-2xl text-ink">
                    {catalog.name(current[0])}
                  </h2>
                </div>
                <dl className="flex gap-6 text-right">
                  <div>
                    <dt className="text-[11px] font-semibold text-pine">Available</dt>
                    <dd className="wr-figure text-2xl text-pine">
                      {current[1][0]?.availableAfter ?? 0}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] font-semibold text-amber-deep">Reserved</dt>
                    <dd className="wr-figure text-2xl text-amber-deep">
                      {current[1][0]?.reservedAfter ?? 0}
                    </dd>
                  </div>
                </dl>
              </div>
              <ol key={current[0]} className="relative mt-5">
                <span
                  className="absolute bottom-4 left-[15px] top-4 w-px bg-line"
                  aria-hidden="true"
                />
                {current[1].map((entry, index) => (
                  <EntryRow key={entry.ledgerId} entry={entry} index={Math.min(index, 8)} />
                ))}
              </ol>
            </section>
          ) : null}
        </div>
      </DataBlock>
    </div>
  );
}
