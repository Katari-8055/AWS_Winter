/**
 * The centre's stock table. Desktop-first.
 *
 * available + reserved is what the centre physically holds (AGENTS.md rule 7):
 * reserved units are spoken for by a volunteer but still on the shelf, so both
 * columns are shown rather than one misleading total.
 *
 * Adjustments go through POST /centre/stock, which writes a ledger row in the
 * same transaction. Nothing here reads a balance and writes it back.
 */

import { useState } from 'react';
import {
  BedDouble,
  Boxes,
  Footprints,
  LayoutGrid,
  Minus,
  PackagePlus,
  Plus,
  Shirt,
  Table2,
  type LucideIcon,
} from 'lucide-react';
import { useStock, useUpdateStock } from '../hooks/useApi.js';
import { Button } from '../components/Button.jsx';
import { EmptyState } from '../components/EmptyState.jsx';
import { ErrorText } from '../components/ErrorText.jsx';
import { Field, inputClass } from '../components/Field.jsx';
import { PageHeader } from '../components/PageHeader.jsx';
import { SkeletonRows } from '../components/Skeleton.jsx';
import { Card } from '../components/ui/Card.jsx';
import { DataBlock } from '../components/ui/DataBlock.jsx';
import { Reveal } from '../components/ui/Reveal.jsx';
import { StackedBar } from '../components/ui/Viz.jsx';
import { useCatalogNames } from '../hooks/useCatalogNames.js';
import { countOf } from '../lib/text.js';
import { useToast } from '../components/ToastProvider.jsx';

/** An icon for the kind of item; the size is part of the id (JACKET-L). */
function iconOf(itemId: string): LucideIcon {
  if (itemId.startsWith('BLANKET')) return BedDouble;
  if (itemId.startsWith('SOCK')) return Footprints;
  if (itemId.startsWith('JACKET') || itemId.startsWith('SWEATER')) return Shirt;
  return Boxes;
}

function AddStock() {
  const catalog = useCatalogNames();
  const update = useUpdateStock();
  const { push } = useToast();
  const [itemId, setItemId] = useState('BLANKET');
  const [amount, setAmount] = useState('10');

  const parsed = Number.parseInt(amount, 10);
  const valid = !Number.isNaN(parsed) && parsed !== 0;

  const apply = (sign: 1 | -1) => {
    if (!valid) return;
    update.mutate(
      { itemId, delta: sign * Math.abs(parsed) },
      {
        onSuccess: () => {
          push(
            sign === 1
              ? `${countOf(Math.abs(parsed), catalog.lower(itemId))} added to stock.`
              : `${countOf(Math.abs(parsed), catalog.lower(itemId))} removed from stock.`,
            'success',
          );
        },
      },
    );
  };

  return (
    <Card as="section" flush className="overflow-hidden lg:sticky lg:top-24">
      <div className="relative isolate overflow-hidden bg-navy px-5 py-5 text-white">
        <PackagePlus
          className="absolute -bottom-4 -right-3 -z-10 h-24 w-24 text-white/[0.06]"
          aria-hidden="true"
        />
        <p className="wr-eyebrow text-amber">Intake</p>
        <h2 className="wr-display mt-1 text-xl">Record a donation or a correction</h2>
        <p className="mt-1 text-sm text-white/70">
          Every change writes a ledger row, so the trail is complete.
        </p>
      </div>

      <div className="p-5">
        <div className="grid gap-4 sm:grid-cols-[2fr_1fr] lg:grid-cols-1 xl:grid-cols-[2fr_1fr]">
          <Field label="Item">
            {({ id }) => (
              <select
                id={id}
                value={itemId}
                onChange={(e) => {
                  setItemId(e.target.value);
                }}
                className={inputClass}
              >
                {catalog.items.map((item) => (
                  <option key={item.itemId} value={item.itemId}>
                    {catalog.name(item.itemId)}
                  </option>
                ))}
              </select>
            )}
          </Field>

          <Field label="How many">
            {({ id }) => (
              <input
                id={id}
                type="number"
                inputMode="numeric"
                min={1}
                value={amount}
                onChange={(e) => {
                  setAmount(e.target.value);
                }}
                className={inputClass}
              />
            )}
          </Field>
        </div>

        {update.isError ? <ErrorText className="mt-4" error={update.error} /> : null}

        <div className="mt-5 grid grid-cols-[1fr_auto] gap-3">
          <Button
            onClick={() => apply(1)}
            busy={update.isPending}
            busyLabel="Saving…"
            disabled={!valid}
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Add to stock
          </Button>
          <Button
            variant="secondary"
            onClick={() => apply(-1)}
            disabled={!valid || update.isPending}
          >
            <Minus className="h-4 w-4" aria-hidden="true" />
            Remove
          </Button>
        </div>
      </div>
    </Card>
  );
}

export default function CentreStockPage() {
  const catalog = useCatalogNames();
  const query = useStock();
  const stock = [...(query.data?.stock ?? [])].sort((a, b) => a.itemId.localeCompare(b.itemId));
  const [layout, setLayout] = useState<'bins' | 'table'>('bins');

  // Totals over the rows the server returned; nothing else feeds them.
  const available = stock.reduce((n, r) => n + r.available, 0);
  const reserved = stock.reduce((n, r) => n + r.reserved, 0);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Warehouse"
        title="Stock on hand"
        lead="Reserved units are claimed by a volunteer but still on your shelf until they collect."
      >
        {query.data && stock.length > 0 ? (
          <div className="space-y-3">
            <dl className="flex flex-wrap gap-x-10 gap-y-3">
              <div>
                <dt className="wr-eyebrow text-ink-faint">On the shelf</dt>
                <dd className="wr-figure mt-1 text-3xl text-ink">{available + reserved}</dd>
              </div>
              <div>
                <dt className="wr-eyebrow text-pine">Available</dt>
                <dd className="wr-figure mt-1 text-3xl text-pine">{available}</dd>
              </div>
              <div>
                <dt className="wr-eyebrow text-amber-deep">Reserved</dt>
                <dd className="wr-figure mt-1 text-3xl text-amber-deep">{reserved}</dd>
              </div>
            </dl>
            <StackedBar
              className="max-w-xl"
              height="h-2.5"
              total={available + reserved}
              label={`${available} available and ${reserved} reserved of ${available + reserved} on the shelf`}
              segments={[
                { key: 'available', value: available, className: 'bg-pine' },
                { key: 'reserved', value: reserved, className: 'bg-amber' },
              ]}
            />
          </div>
        ) : null}
      </PageHeader>

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_340px] xl:grid-cols-[minmax(0,1fr)_380px]">
        <section aria-labelledby="bins-title" className="min-w-0 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 id="bins-title" className="text-lg font-bold tracking-tight text-ink">
              Items
            </h2>
            <div className="flex items-center gap-4">
              <div className="hidden items-center gap-4 sm:flex">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink-soft">
                  <span className="h-2.5 w-2.5 rounded-full bg-pine" aria-hidden="true" />
                  Available
                </span>
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink-soft">
                  <span className="h-2.5 w-2.5 rounded-full bg-amber" aria-hidden="true" />
                  Reserved
                </span>
              </div>
              <div
                role="group"
                aria-label="Layout"
                className="flex gap-1 rounded-control bg-surface-sunk p-1 ring-1 ring-inset ring-line"
              >
                {(
                  [
                    { key: 'bins', label: 'Bins', icon: LayoutGrid },
                    { key: 'table', label: 'Table', icon: Table2 },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.key}
                    type="button"
                    aria-pressed={layout === opt.key}
                    onClick={() => {
                      setLayout(opt.key);
                    }}
                    className={`inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 rounded-[8px] px-3 text-xs font-bold transition focus-visible:outline-2 focus-visible:outline-accent-blue ${
                      layout === opt.key
                        ? 'bg-surface text-ink shadow-card'
                        : 'text-ink-soft hover:text-ink'
                    }`}
                  >
                    <opt.icon className="h-3.5 w-3.5" aria-hidden="true" />
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <DataBlock
            state={query}
            skeleton={<SkeletonRows rows={4} label="Loading stock" />}
            isEmpty={stock.length === 0}
            empty={
              <EmptyState icon={Boxes} title="No stock recorded yet">
                Add a donation and it becomes claimable immediately.
              </EmptyState>
            }
          >
            {layout === 'bins' ? (
              <ul className="grid gap-4 sm:grid-cols-2 2xl:grid-cols-3">
                {stock.map((row, index) => {
                  const Icon = iconOf(row.itemId);
                  const total = row.available + row.reserved;
                  return (
                    <Reveal as="li" key={row.itemId} index={index} className="min-w-0">
                      <article className="group h-full rounded-card border border-line bg-surface p-5 shadow-card transition duration-200 hover:-translate-y-0.5 hover:shadow-lift motion-reduce:hover:translate-y-0">
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex min-w-0 items-center gap-3">
                            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-control bg-ice text-accent-blue">
                              <Icon className="h-5 w-5" aria-hidden="true" />
                            </span>
                            <div className="min-w-0">
                              <h3 className="truncate font-bold text-ink">
                                {catalog.name(row.itemId)}
                              </h3>
                              <p className="font-mono text-[11px] text-ink-faint">{row.itemId}</p>
                            </div>
                          </div>
                          <p className="text-right">
                            <span className="wr-figure block text-3xl leading-none text-ink">
                              {total}
                            </span>
                            <span className="text-[11px] font-semibold text-ink-faint">
                              on the shelf
                            </span>
                          </p>
                        </div>
                        <StackedBar
                          className="mt-4"
                          height="h-2.5"
                          total={total}
                          label={`${row.available} available and ${row.reserved} reserved`}
                          segments={[
                            { key: 'available', value: row.available, className: 'bg-pine' },
                            { key: 'reserved', value: row.reserved, className: 'bg-amber' },
                          ]}
                        />
                        <dl className="mt-3 grid grid-cols-2 gap-2 text-sm">
                          <div className="rounded-control bg-pine-soft/70 px-3 py-2">
                            <dt className="text-[11px] font-semibold text-pine">Available</dt>
                            <dd className="text-lg font-bold tabular-nums text-pine">
                              {row.available}
                            </dd>
                          </div>
                          <div className="rounded-control bg-amber-soft px-3 py-2">
                            <dt className="text-[11px] font-semibold text-amber-deep">Reserved</dt>
                            <dd className="text-lg font-bold tabular-nums text-amber-deep">
                              {row.reserved}
                            </dd>
                          </div>
                        </dl>
                      </article>
                    </Reveal>
                  );
                })}
              </ul>
            ) : (
              <Card flush>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[32rem] text-sm">
                    <caption className="sr-only">Stock at this donation centre</caption>
                    <thead className="bg-surface-sunk text-left text-xs uppercase tracking-wide text-ink-soft">
                      <tr>
                        <th scope="col" className="px-5 py-3.5 font-bold">
                          Item
                        </th>
                        <th scope="col" className="px-5 py-3.5 text-right font-bold">
                          Available
                        </th>
                        <th scope="col" className="px-5 py-3.5 text-right font-bold">
                          Reserved
                        </th>
                        <th scope="col" className="px-5 py-3.5 text-right font-bold">
                          On the shelf
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {stock.map((row) => (
                        <tr key={row.itemId} className="transition hover:bg-frost">
                          <th scope="row" className="px-5 py-3.5 text-left font-bold text-ink">
                            {catalog.name(row.itemId)}
                          </th>
                          <td className="px-5 py-3.5 text-right text-base font-bold tabular-nums text-pine">
                            {row.available}
                          </td>
                          <td className="px-5 py-3.5 text-right tabular-nums text-amber-deep">
                            {row.reserved}
                          </td>
                          <td className="px-5 py-3.5 text-right text-base font-extrabold tabular-nums text-ink">
                            {row.available + row.reserved}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Card>
            )}
          </DataBlock>
        </section>

        <AddStock />
      </div>
    </div>
  );
}
