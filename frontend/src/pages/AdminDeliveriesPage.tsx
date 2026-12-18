/**
 * Admin: every delivery, with where it came from, where it went, who carried
 * it and when each step happened.
 *
 * Rows come from GET /admin/deliveries, newest movement first. Proof Lab claims
 * are excluded by the server (AGENTS.md rule 13). The status filter and the
 * search box only narrow rows already on screen; neither calls the API.
 */

import { Fragment, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ArrowRight,
  CircleCheck,
  CircleSlash,
  Clock,
  Image as ImageIcon,
  Package,
  PackageCheck,
  Truck,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { ClaimStatus, DeliveryRow } from '../api/types.js';
import { useAdminDeliveries } from '../hooks/useApi.js';
import { useCatalogNames } from '../hooks/useCatalogNames.js';
import { EmptyState } from '../components/EmptyState.jsx';
import { PageHeader } from '../components/PageHeader.jsx';
import { ProofPhoto } from '../components/ProofPhoto.jsx';
import { SkeletonRows } from '../components/Skeleton.jsx';
import { UrgencyChip } from '../components/UrgencyChip.jsx';
import { Card } from '../components/ui/Card.jsx';
import { DataBlock } from '../components/ui/DataBlock.jsx';
import { TONES, type Tone } from '../components/ui/tokens.js';
import { matches, useSearchable } from '../components/SearchProvider.jsx';

type Filter = 'all' | 'active' | 'delivered' | 'confirmed' | 'closed';

const FILTERS: readonly Filter[] = ['all', 'active', 'delivered', 'confirmed', 'closed'];

const IN_FILTER: Record<Exclude<Filter, 'all'>, readonly ClaimStatus[]> = {
  active: ['CLAIMED', 'PICKED_UP', 'IN_TRANSIT'],
  delivered: ['DELIVERED'],
  confirmed: ['CONFIRMED'],
  closed: ['EXPIRED', 'TRIMMED'],
};

function inFilter(filter: Filter, status: ClaimStatus): boolean {
  return filter === 'all' || IN_FILTER[filter].includes(status);
}

/** Icon AND label on every status, never colour alone (AGENTS.md UX rules). */
const STATUS_LOOK: Record<ClaimStatus, { icon: LucideIcon; tone: Tone }> = {
  CLAIMED: { icon: Package, tone: 'blue' },
  PICKED_UP: { icon: PackageCheck, tone: 'purple' },
  IN_TRANSIT: { icon: Truck, tone: 'amber' },
  DELIVERED: { icon: Clock, tone: 'orange' },
  CONFIRMED: { icon: CircleCheck, tone: 'green' },
  EXPIRED: { icon: CircleSlash, tone: 'navy' },
  TRIMMED: { icon: CircleSlash, tone: 'navy' },
};

function StatusChip({ status }: { status: ClaimStatus }) {
  const { t } = useTranslation();
  const look = STATUS_LOOK[status];
  const Icon = look.icon;
  return (
    <span
      className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-bold ${TONES[look.tone].soft}`}
    >
      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
      {t(`claimStatus.${status}`)}
    </span>
  );
}

/** Date and time, so a delivery from yesterday does not read as today. */
function When({ iso }: { iso: string }) {
  return (
    <time dateTime={iso} className="whitespace-nowrap tabular-nums">
      {new Date(iso).toLocaleString(undefined, {
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      })}
    </time>
  );
}

function ConfirmedCell({ row }: { row: DeliveryRow }) {
  const { t } = useTranslation();
  if (row.confirmedAt) return <When iso={row.confirmedAt} />;
  // Confirmed, but before the server recorded the time: say so, not "Not yet".
  if (row.status === 'CONFIRMED') {
    return (
      <span title={t('adminDeliveries.notRecordedTitle')}>{t('adminDeliveries.notRecorded')}</span>
    );
  }
  return <span className="text-ink-soft/70">{t('adminDeliveries.notYet')}</span>;
}

export default function AdminDeliveriesPage() {
  const { t } = useTranslation();
  const catalog = useCatalogNames();
  const query = useAdminDeliveries();
  const term = useSearchable(t('adminDeliveries.search'));
  const [filter, setFilter] = useState<Filter>('all');
  const [openProof, setOpenProof] = useState<string | null>(null);

  const searched = useMemo(
    () =>
      (query.data?.deliveries ?? []).filter((d) =>
        matches(
          term,
          d.itemId,
          catalog.name(d.itemId),
          d.centreName,
          d.shelterName,
          d.volunteerName,
        ),
      ),
    [query.data, term, catalog],
  );

  const counts = useMemo(() => {
    const out = {} as Record<Filter, number>;
    for (const f of FILTERS) out[f] = searched.filter((d) => inFilter(f, d.status)).length;
    return out;
  }, [searched]);

  const rows = useMemo(
    () => searched.filter((d) => inFilter(filter, d.status)),
    [searched, filter],
  );
  const total = query.data?.deliveries.length ?? 0;

  return (
    <div className="space-y-6">
      <PageHeader title={t('adminDeliveries.title')} lead={t('adminDeliveries.lead')} />

      <div
        role="group"
        aria-label={t('adminDeliveries.filterLabel')}
        className="flex flex-wrap gap-2"
      >
        {FILTERS.map((f) => {
          const active = f === filter;
          return (
            <button
              key={f}
              type="button"
              aria-pressed={active}
              onClick={() => {
                setFilter(f);
              }}
              className={[
                'inline-flex min-h-[40px] items-center gap-2 rounded-full border px-4 text-sm font-semibold transition',
                'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-blue',
                active
                  ? 'border-ink bg-ink text-white'
                  : 'border-line bg-surface text-ink hover:border-accent-blue/40',
              ].join(' ')}
            >
              {t(`adminDeliveries.filter.${f}`)}
              <span
                className={`rounded-full px-1.5 text-xs tabular-nums ${active ? 'bg-white/20' : 'bg-app-from'}`}
              >
                {query.data ? counts[f] : '…'}
              </span>
            </button>
          );
        })}
      </div>

      <DataBlock
        state={query}
        skeleton={<SkeletonRows rows={6} label={t('adminDeliveries.loading')} />}
        isEmpty={rows.length === 0}
        empty={
          total === 0 ? (
            <EmptyState icon={Truck} title={t('adminDeliveries.emptyTitle')}>
              {t('adminDeliveries.emptyBody')}
            </EmptyState>
          ) : term ? (
            <EmptyState icon={Truck} title={t('dash.noMatchTitle')}>
              {t('dash.noMatchBody')}
            </EmptyState>
          ) : (
            <EmptyState icon={Truck} title={t('adminDeliveries.filterEmptyTitle')}>
              {t('adminDeliveries.filterEmptyBody')}
            </EmptyState>
          )
        }
      >
        <Card flush>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[960px] text-left text-sm">
              <caption className="sr-only">{t('adminDeliveries.title')}</caption>
              <thead className="bg-app-from/60 text-xs uppercase tracking-wide text-ink-soft">
                <tr>
                  {(
                    [
                      'colItem',
                      'colRoute',
                      'colVolunteer',
                      'colStatus',
                      'colClaimed',
                      'colDelivered',
                      'colConfirmed',
                      'colProof',
                    ] as const
                  ).map((col) => (
                    <th key={col} scope="col" className="px-4 py-3 font-semibold">
                      {t(`adminDeliveries.${col}`)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-line/70">
                {rows.map((d) => {
                  const showing = openProof === d.claimId;
                  return (
                    <Fragment key={d.claimId}>
                      <tr className="align-top">
                        <td className="px-4 py-3">
                          <p className="font-bold text-ink">
                            {d.status === 'TRIMMED'
                              ? catalog.name(d.itemId)
                              : `${d.qty} × ${catalog.name(d.itemId)}`}
                          </p>
                          {d.status === 'TRIMMED' ? (
                            <p className="text-xs text-ink-soft">
                              {t('adminDeliveries.returned', { count: d.qty })}
                            </p>
                          ) : null}
                          <UrgencyChip urgency={d.urgency} className="mt-1" />
                        </td>
                        <td className="px-4 py-3">
                          <p className="text-ink">{d.centreName}</p>
                          <p className="mt-0.5 flex items-center gap-1 font-semibold text-ink">
                            <ArrowRight
                              className="h-3.5 w-3.5 shrink-0 text-accent-blue"
                              aria-hidden="true"
                            />
                            {d.shelterName}
                          </p>
                        </td>
                        <td className="px-4 py-3 text-ink">{d.volunteerName}</td>
                        <td className="px-4 py-3">
                          <StatusChip status={d.status} />
                        </td>
                        <td className="px-4 py-3 text-ink">
                          <When iso={d.claimedAt} />
                        </td>
                        <td className="px-4 py-3 text-ink">
                          {d.deliveredAt ? (
                            <When iso={d.deliveredAt} />
                          ) : (
                            <span className="text-ink-soft/70">{t('adminDeliveries.notYet')}</span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-ink">
                          <ConfirmedCell row={d} />
                        </td>
                        <td className="px-4 py-3">
                          {d.hasProof ? (
                            <button
                              type="button"
                              aria-expanded={showing}
                              onClick={() => {
                                setOpenProof(showing ? null : d.claimId);
                              }}
                              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-control text-sm font-semibold text-accent-blue hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-blue"
                            >
                              <ImageIcon className="h-4 w-4" aria-hidden="true" />
                              {showing
                                ? t('adminDeliveries.hideProof')
                                : t('adminDeliveries.viewProof')}
                            </button>
                          ) : (
                            <span className="text-ink-soft/70">{t('adminDeliveries.noProof')}</span>
                          )}
                        </td>
                      </tr>
                      {showing ? (
                        <tr>
                          <td colSpan={8} className="bg-surface-sunk px-4 py-4">
                            <div className="max-w-md">
                              <ProofPhoto claimId={d.claimId} />
                            </div>
                          </td>
                        </tr>
                      ) : null}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      </DataBlock>
    </div>
  );
}
