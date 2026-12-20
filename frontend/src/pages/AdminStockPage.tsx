/**
 * Admin: what every donation centre holds, and the network total.
 *
 * Figures come from GET /admin/stock and are shown as sent; the only sums
 * here are available + reserved for a row's Total column. Proof Lab stock is
 * excluded by the server (AGENTS.md rule 13).
 */

import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Boxes, Building2 } from 'lucide-react';
import type { CentreStock, ItemStock } from '../api/types.js';
import { useAdminStock } from '../hooks/useApi.js';
import { useCatalogNames } from '../hooks/useCatalogNames.js';
import { EmptyState } from '../components/EmptyState.jsx';
import { PageHeader, SectionTitle } from '../components/PageHeader.jsx';
import { SkeletonRows, SkeletonStats } from '../components/Skeleton.jsx';
import { VerifiedBadge } from '../components/VerifiedBadge.jsx';
import { DataBlock } from '../components/ui/DataBlock.jsx';
import { Reveal } from '../components/ui/Reveal.jsx';
import { StackedBar } from '../components/ui/Viz.jsx';
import { matches, useSearchable } from '../components/SearchProvider.jsx';

/** Bars per item, scaled to the largest holding so they compare at a glance. */
function ItemBars({ rows }: { rows: readonly ItemStock[] }) {
  const { t } = useTranslation();
  const catalog = useCatalogNames();
  const max = Math.max(1, ...rows.map((r) => r.available + r.reserved));
  return (
    <ul className="space-y-3.5">
      {rows.map((row) => {
        const total = row.available + row.reserved;
        return (
          <li
            key={row.itemId}
            className="grid grid-cols-[minmax(0,9rem)_minmax(0,1fr)_auto] items-center gap-3 sm:grid-cols-[minmax(0,12rem)_minmax(0,1fr)_auto]"
          >
            <span className="truncate text-sm font-semibold text-ink">
              {catalog.name(row.itemId)}
            </span>
            <div style={{ width: `${Math.max(4, (total / max) * 100)}%` }}>
              <StackedBar
                height="h-3"
                total={total}
                label={`${catalog.name(row.itemId)}: ${t('adminStock.colAvailable')} ${row.available}, ${t('adminStock.colReserved')} ${row.reserved}`}
                segments={[
                  { key: 'a', value: row.available, className: 'bg-pine' },
                  { key: 'r', value: row.reserved, className: 'bg-amber' },
                ]}
              />
            </div>
            <span className="text-right text-sm tabular-nums">
              <span className="font-bold text-ink">{total}</span>
              <span className="ml-1.5 text-xs text-ink-faint">
                {row.available} / {row.reserved}
              </span>
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * Centres down, items across; each cell is what is AVAILABLE there, shaded by
 * how much of the largest cell it is. The number is always printed, so the
 * shade is a reading aid, never the only signal.
 */
function HeatGrid({
  centres,
  items,
}: {
  centres: readonly CentreStock[];
  items: readonly string[];
}) {
  const { t } = useTranslation();
  const catalog = useCatalogNames();
  const cell = (c: CentreStock, itemId: string) => c.items.find((i) => i.itemId === itemId);
  const max = Math.max(1, ...centres.flatMap((c) => c.items.map((i) => i.available)));

  return (
    <div className="overflow-x-auto rounded-card border border-line bg-surface shadow-card">
      <table className="w-full min-w-[36rem] border-separate border-spacing-1.5 p-2 text-sm">
        <caption className="sr-only">{t('adminStock.gridCaption')}</caption>
        <thead>
          <tr>
            <th
              scope="col"
              className="px-2 py-2 text-left text-xs font-bold uppercase tracking-wide text-ink-faint"
            >
              {t('adminStock.centresLabel')}
            </th>
            {items.map((itemId) => (
              <th
                key={itemId}
                scope="col"
                className="px-2 py-2 text-center text-xs font-bold text-ink-soft"
              >
                {catalog.name(itemId)}
              </th>
            ))}
            <th
              scope="col"
              className="px-2 py-2 text-right text-xs font-bold uppercase tracking-wide text-ink-faint"
            >
              {t('adminStock.colTotal')}
            </th>
          </tr>
        </thead>
        <tbody>
          {centres.map((centre) => (
            <tr key={centre.centreId}>
              <th
                scope="row"
                className="rounded-control bg-frost px-3 py-2.5 text-left align-middle"
              >
                <span className="flex items-center gap-1.5 font-semibold text-ink">
                  <span className="truncate">{centre.name}</span>
                  {centre.verified ? <VerifiedBadge /> : null}
                </span>
                <span className="block text-[11px] font-normal text-ink-faint">{centre.area}</span>
              </th>
              {items.map((itemId) => {
                const row = cell(centre, itemId);
                const share = row ? row.available / max : 0;
                const dark = share > 0.55;
                return (
                  <td
                    key={itemId}
                    className={`rounded-control px-2 py-2.5 text-center tabular-nums transition ${
                      row ? '' : 'bg-surface-sunk text-ink-faint'
                    } ${dark ? 'text-white' : 'text-ink'}`}
                    style={
                      row
                        ? { background: `rgb(47 107 79 / ${(0.08 + share * 0.82).toFixed(2)})` }
                        : undefined
                    }
                  >
                    {row ? (
                      <>
                        <span className="block text-base font-bold">{row.available}</span>
                        {row.reserved > 0 ? (
                          <span
                            className={`block text-[10px] font-semibold ${dark ? 'text-white/80' : 'text-amber-deep'}`}
                          >
                            +{row.reserved} {t('adminStock.heldShort')}
                          </span>
                        ) : null}
                      </>
                    ) : (
                      <span aria-label={t('adminStock.noStock')}>—</span>
                    )}
                  </td>
                );
              })}
              <td className="px-3 py-2.5 text-right font-bold tabular-nums text-ink">
                {centre.available + centre.reserved}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function AdminStockPage() {
  const { t } = useTranslation();
  const catalog = useCatalogNames();
  const query = useAdminStock();
  const term = useSearchable(t('adminStock.search'));

  /* A centre stays when its own name or area matches, or any item it holds does. */
  const centres = useMemo<CentreStock[]>(() => {
    const all = query.data?.centres ?? [];
    if (!term) return all;
    return all.filter(
      (c) =>
        matches(term, c.name, c.area) ||
        c.items.some((i) => matches(term, i.itemId, catalog.name(i.itemId))),
    );
  }, [query.data, term, catalog]);

  const byItem = useMemo(
    () => (query.data?.byItem ?? []).filter((i) => matches(term, i.itemId, catalog.name(i.itemId))),
    [query.data, term, catalog],
  );
  const columns = useMemo(
    () => (query.data?.byItem ?? []).map((i) => i.itemId).sort((a, b) => a.localeCompare(b)),
    [query.data],
  );

  const data = query.data;
  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow={t('adminStock.eyebrow')}
        title={t('adminStock.title')}
        lead={t('adminStock.lead')}
      />

      <DataBlock state={query} skeleton={<SkeletonStats label={t('adminStock.loading')} />}>
        {data ? (
          <Reveal>
            <section className="relative isolate overflow-hidden rounded-card bg-navy p-6 text-white shadow-lift sm:p-7">
              <Boxes
                className="absolute -right-6 -top-6 -z-10 h-40 w-40 text-white/[0.05]"
                aria-hidden="true"
              />
              <div className="grid gap-6 md:grid-cols-[minmax(0,1fr)_auto] md:items-end">
                <div>
                  <p className="wr-eyebrow text-amber">{t('adminStock.totalLabel')}</p>
                  <p className="wr-figure mt-2 text-6xl leading-none">
                    {data.available + data.reserved}
                  </p>
                  <p className="mt-2 text-sm text-white/70">{t('adminStock.totalHint')}</p>
                </div>
                <dl className="grid grid-cols-3 gap-6">
                  <div>
                    <dt className="text-xs font-semibold text-white/60">
                      {t('adminStock.availableLabel')}
                    </dt>
                    <dd className="wr-figure mt-1 text-3xl text-[#8fd3b0]">{data.available}</dd>
                  </div>
                  <div>
                    <dt className="text-xs font-semibold text-white/60">
                      {t('adminStock.reservedLabel')}
                    </dt>
                    <dd className="wr-figure mt-1 text-3xl text-amber">{data.reserved}</dd>
                  </div>
                  <div>
                    <dt className="text-xs font-semibold text-white/60">
                      {t('adminStock.centresLabel')}
                    </dt>
                    <dd className="wr-figure mt-1 text-3xl">{data.centres.length}</dd>
                  </div>
                </dl>
              </div>
              <StackedBar
                className="mt-6"
                height="h-3"
                total={data.available + data.reserved}
                trackClass="bg-white/10"
                label={`${t('adminStock.availableLabel')} ${data.available}, ${t('adminStock.reservedLabel')} ${data.reserved}`}
                segments={[
                  { key: 'a', value: data.available, className: 'bg-[#5fb68a]' },
                  { key: 'r', value: data.reserved, className: 'bg-amber' },
                ]}
              />
              <p className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-xs text-white/60">
                <span>{t('adminStock.availableHint')}</span>
                <span>{t('adminStock.reservedHint')}</span>
              </p>
            </section>
          </Reveal>
        ) : null}
      </DataBlock>

      <DataBlock
        state={query}
        skeleton={<SkeletonRows rows={4} label={t('adminStock.loading')} />}
        isEmpty={(query.data?.centres.length ?? 0) === 0}
        empty={
          <EmptyState icon={Building2} title={t('adminStock.emptyTitle')}>
            {t('adminStock.emptyBody')}
          </EmptyState>
        }
      >
        <div className="grid items-start gap-8 2xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
          <section aria-labelledby="grid-title" className="min-w-0 space-y-4">
            <SectionTitle
              id="grid-title"
              title={t('adminStock.perCentreTitle')}
              hint={t('adminStock.gridHint')}
            />
            {centres.length === 0 ? (
              <EmptyState icon={Building2} title={t('dash.noMatchTitle')}>
                {t('dash.noMatchBody')}
              </EmptyState>
            ) : (
              <Reveal>
                <HeatGrid centres={centres} items={columns} />
              </Reveal>
            )}
          </section>

          <section aria-labelledby="items-title" className="min-w-0 space-y-4">
            <SectionTitle
              id="items-title"
              title={t('adminStock.byItemTitle')}
              hint={t('adminStock.byItemSubtitle')}
            />
            <div className="rounded-card border border-line bg-surface p-5 shadow-card">
              {byItem.length === 0 ? (
                <p className="text-sm text-ink-soft">{t('dash.noMatchBody')}</p>
              ) : (
                <ItemBars rows={byItem} />
              )}
              <p className="mt-4 flex gap-4 border-t border-line pt-3 text-xs font-semibold text-ink-soft">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-pine" aria-hidden="true" />
                  {t('adminStock.colAvailable')}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-amber" aria-hidden="true" />
                  {t('adminStock.colReserved')}
                </span>
              </p>
            </div>
          </section>
        </div>
      </DataBlock>
    </div>
  );
}
