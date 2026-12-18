/**
 * Admin: what every donation centre holds, and the network total.
 *
 * Figures come from GET /admin/stock and are shown as sent; the only sums
 * here are available + reserved for a row's Total column. Proof Lab stock is
 * excluded by the server (AGENTS.md rule 13).
 */

import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Boxes, Building2, Lock, Package, PackageOpen } from 'lucide-react';
import type { CentreStock, ItemStock } from '../api/types.js';
import { useAdminStock } from '../hooks/useApi.js';
import { useCatalogNames } from '../hooks/useCatalogNames.js';
import { EmptyState } from '../components/EmptyState.jsx';
import { PageHeader } from '../components/PageHeader.jsx';
import { SkeletonRows, SkeletonStats } from '../components/Skeleton.jsx';
import { VerifiedBadge } from '../components/VerifiedBadge.jsx';
import { Card, CardHeader } from '../components/ui/Card.jsx';
import { DataBlock } from '../components/ui/DataBlock.jsx';
import { IconBadge } from '../components/ui/IconBadge.jsx';
import { Reveal } from '../components/ui/Reveal.jsx';
import { StatCard } from '../components/ui/StatCard.jsx';
import { matches, useSearchable } from '../components/SearchProvider.jsx';

function StockTable({
  caption,
  rows,
  totalLabel,
  total,
  empty,
}: {
  caption: string;
  rows: readonly ItemStock[];
  /** A footer row, when the table has one. */
  totalLabel?: string;
  total?: { available: number; reserved: number };
  empty: string;
}) {
  const { t } = useTranslation();
  const catalog = useCatalogNames();

  if (rows.length === 0) return <p className="text-sm text-ink-soft">{empty}</p>;

  return (
    <div className="overflow-x-auto rounded-control border border-line bg-surface">
      <table className="w-full text-left text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead className="bg-app-from/60 text-xs uppercase tracking-wide text-ink-soft">
          <tr>
            <th scope="col" className="px-3 py-2 font-semibold">
              {t('adminStock.colItem')}
            </th>
            <th scope="col" className="px-3 py-2 text-right font-semibold">
              {t('adminStock.colAvailable')}
            </th>
            <th scope="col" className="px-3 py-2 text-right font-semibold">
              {t('adminStock.colReserved')}
            </th>
            <th scope="col" className="px-3 py-2 text-right font-semibold">
              {t('adminStock.colTotal')}
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line/70">
          {rows.map((row) => (
            <tr key={row.itemId}>
              <th scope="row" className="px-3 py-2 font-semibold text-ink">
                {catalog.name(row.itemId)}
              </th>
              <td className="px-3 py-2 text-right font-bold tabular-nums text-ink">
                {row.available}
              </td>
              <td className="px-3 py-2 text-right tabular-nums text-ink-soft">{row.reserved}</td>
              <td className="px-3 py-2 text-right tabular-nums text-ink">
                {row.available + row.reserved}
              </td>
            </tr>
          ))}
        </tbody>
        {total && totalLabel ? (
          <tfoot className="border-t border-line bg-surface-sunk">
            <tr>
              <th scope="row" className="px-3 py-2 font-bold text-ink">
                {totalLabel}
              </th>
              <td className="px-3 py-2 text-right font-bold tabular-nums text-ink">
                {total.available}
              </td>
              <td className="px-3 py-2 text-right font-bold tabular-nums text-ink">
                {total.reserved}
              </td>
              <td className="px-3 py-2 text-right font-bold tabular-nums text-ink">
                {total.available + total.reserved}
              </td>
            </tr>
          </tfoot>
        ) : null}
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

  return (
    <div className="space-y-6">
      <PageHeader title={t('adminStock.title')} lead={t('adminStock.lead')} />

      <DataBlock state={query} skeleton={<SkeletonStats label={t('adminStock.loading')} />}>
        {query.data ? (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {[
              {
                icon: Boxes,
                tone: 'navy' as const,
                label: t('adminStock.totalLabel'),
                value: query.data.available + query.data.reserved,
                hint: t('adminStock.totalHint'),
              },
              {
                icon: PackageOpen,
                tone: 'green' as const,
                label: t('adminStock.availableLabel'),
                value: query.data.available,
                hint: t('adminStock.availableHint'),
              },
              {
                icon: Lock,
                tone: 'amber' as const,
                label: t('adminStock.reservedLabel'),
                value: query.data.reserved,
                hint: t('adminStock.reservedHint'),
              },
              {
                icon: Building2,
                tone: 'blue' as const,
                label: t('adminStock.centresLabel'),
                value: query.data.centres.length,
                hint: t('adminStock.centresHint'),
              },
            ].map((tile, i) => (
              <Reveal key={tile.label} index={i}>
                <StatCard {...tile} />
              </Reveal>
            ))}
          </div>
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
        <Reveal>
          <Card className="p-5">
            <CardHeader
              icon={<IconBadge icon={Package} tone="blue" size="sm" />}
              title={t('adminStock.byItemTitle')}
              subtitle={t('adminStock.byItemSubtitle')}
            />
            <div className="mt-5">
              <StockTable
                caption={t('adminStock.byItemTitle')}
                rows={byItem}
                {...(term
                  ? {}
                  : {
                      totalLabel: t('adminStock.colTotal'),
                      total: {
                        available: query.data?.available ?? 0,
                        reserved: query.data?.reserved ?? 0,
                      },
                    })}
                empty={t('dash.noMatchBody')}
              />
            </div>
          </Card>
        </Reveal>

        <section className="space-y-4">
          <h2 className="text-base font-bold text-ink">{t('adminStock.perCentreTitle')}</h2>
          {centres.length === 0 ? (
            <EmptyState icon={Building2} title={t('dash.noMatchTitle')}>
              {t('dash.noMatchBody')}
            </EmptyState>
          ) : (
            <div className="grid gap-5 lg:grid-cols-2">
              {centres.map((centre, i) => (
                <Reveal key={centre.centreId} index={i} className="min-w-0">
                  <Card className="h-full p-5">
                    <CardHeader
                      icon={<IconBadge icon={Building2} tone="navy" size="sm" />}
                      title={centre.name}
                      subtitle={centre.area}
                      {...(centre.verified ? { action: <VerifiedBadge /> } : {})}
                    />
                    <div className="mt-4">
                      <StockTable
                        caption={centre.name}
                        rows={centre.items}
                        totalLabel={t('adminStock.rowTotal')}
                        total={{ available: centre.available, reserved: centre.reserved }}
                        empty={t('adminStock.noStock')}
                      />
                    </div>
                  </Card>
                </Reveal>
              ))}
            </div>
          )}
        </section>
      </DataBlock>
    </div>
  );
}
