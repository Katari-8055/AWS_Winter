/**
 * Admin: every delivery, with where it came from, where it went, who carried
 * it and when each step happened.
 *
 * Rows come from GET /admin/deliveries, newest movement first. Proof Lab claims
 * are excluded by the server (AGENTS.md rule 13). The status filter and the
 * search box only narrow rows already on screen; neither calls the API.
 */

import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ArrowRight,
  User,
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
import { Reveal } from '../components/ui/Reveal.jsx';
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

/** How far along the five steps a claim got; closed claims stop where they were. */
const STEP_OF: Record<ClaimStatus, number> = {
  CLAIMED: 1,
  PICKED_UP: 2,
  IN_TRANSIT: 3,
  DELIVERED: 4,
  CONFIRMED: 5,
  EXPIRED: 0,
  TRIMMED: 0,
};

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
      <PageHeader
        eyebrow={t('adminDeliveries.eyebrow')}
        title={t('adminDeliveries.title')}
        lead={t('adminDeliveries.lead')}
      />

      <div
        role="group"
        aria-label={t('adminDeliveries.filterLabel')}
        className="wr-no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 sm:mx-0 sm:flex-wrap sm:px-0"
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
                'inline-flex min-h-[44px] shrink-0 cursor-pointer items-center gap-2 rounded-full border px-4 text-sm font-semibold transition duration-200',
                'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-blue',
                active
                  ? 'border-amber/50 bg-amber/15 text-amber'
                  : 'border-line-strong/70 bg-surface text-ink hover:border-ink/30 hover:bg-frost',
              ].join(' ')}
            >
              {t(`adminDeliveries.filter.${f}`)}
              <span
                className={`rounded-full px-1.5 text-xs tabular-nums ${active ? 'bg-white/20' : 'bg-surface-sunk'}`}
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
            <EmptyState art="sled" icon={Truck} title={t('adminDeliveries.emptyTitle')}>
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
        <ul className="space-y-3" aria-label={t('adminDeliveries.title')}>
          {rows.map((d, index) => {
            const showing = openProof === d.claimId;
            const step = STEP_OF[d.status];
            const closed = step === 0;
            return (
              <Reveal
                as="li"
                key={d.claimId}
                index={Math.min(index, 8)}
                className={`overflow-hidden rounded-card border border-line bg-surface shadow-card transition duration-200 hover:shadow-lift ${
                  closed ? 'bg-frost' : ''
                }`}
              >
                <div className="grid gap-4 p-4 sm:p-5 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1.4fr)_minmax(0,1fr)_auto] lg:items-center">
                  {/* What */}
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusChip status={d.status} />
                      <UrgencyChip urgency={d.urgency} />
                    </div>
                    <p className="wr-display mt-2 text-lg leading-snug text-ink">
                      {d.status === 'TRIMMED'
                        ? catalog.name(d.itemId)
                        : `${d.qty} × ${catalog.name(d.itemId)}`}
                    </p>
                    {d.status === 'TRIMMED' ? (
                      <p className="text-xs text-ink-soft">
                        {t('adminDeliveries.returned', { count: d.qty })}
                      </p>
                    ) : null}
                  </div>

                  {/* Route and progress */}
                  <div className="min-w-0">
                    <p className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-sm">
                      <span className="text-ink-soft">{d.centreName}</span>
                      <ArrowRight
                        className="h-3.5 w-3.5 shrink-0 text-accent-blue"
                        aria-hidden="true"
                      />
                      <span className="font-semibold text-ink">{d.shelterName}</span>
                    </p>
                    <div className="mt-2.5 flex items-center gap-1" aria-hidden="true">
                      {[1, 2, 3, 4, 5].map((n) => (
                        <span
                          key={n}
                          className={`h-1.5 flex-1 rounded-full ${
                            closed
                              ? 'bg-line'
                              : n <= step
                                ? step === 5
                                  ? 'bg-pine'
                                  : 'bg-amber'
                                : 'bg-line'
                          }`}
                        />
                      ))}
                    </div>
                    <p className="mt-1.5 inline-flex items-center gap-1.5 text-xs text-ink-soft">
                      <User className="h-3.5 w-3.5" aria-hidden="true" />
                      {d.volunteerName}
                    </p>
                  </div>

                  {/* When */}
                  <dl className="grid grid-cols-3 gap-2 text-xs lg:grid-cols-1 lg:gap-1">
                    <div className="flex flex-col lg:flex-row lg:gap-2">
                      <dt className="text-ink-faint lg:w-20">{t('adminDeliveries.colClaimed')}</dt>
                      <dd className="text-ink">
                        <When iso={d.claimedAt} />
                      </dd>
                    </div>
                    <div className="flex flex-col lg:flex-row lg:gap-2">
                      <dt className="text-ink-faint lg:w-20">
                        {t('adminDeliveries.colDelivered')}
                      </dt>
                      <dd className="text-ink">
                        {d.deliveredAt ? (
                          <When iso={d.deliveredAt} />
                        ) : (
                          <span className="text-ink-soft/70">{t('adminDeliveries.notYet')}</span>
                        )}
                      </dd>
                    </div>
                    <div className="flex flex-col lg:flex-row lg:gap-2">
                      <dt className="text-ink-faint lg:w-20">
                        {t('adminDeliveries.colConfirmed')}
                      </dt>
                      <dd className="text-ink">
                        <ConfirmedCell row={d} />
                      </dd>
                    </div>
                  </dl>

                  {/* Proof */}
                  <div className="lg:text-right">
                    {d.hasProof ? (
                      <button
                        type="button"
                        aria-expanded={showing}
                        onClick={() => {
                          setOpenProof(showing ? null : d.claimId);
                        }}
                        className={`inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-control px-3 text-sm font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-blue ${
                          showing ? 'bg-amber text-navy' : 'bg-ice text-accent-blue hover:bg-ice/70'
                        }`}
                      >
                        <ImageIcon className="h-4 w-4" aria-hidden="true" />
                        {showing ? t('adminDeliveries.hideProof') : t('adminDeliveries.viewProof')}
                      </button>
                    ) : (
                      <span className="text-xs text-ink-soft/70">
                        {t('adminDeliveries.noProof')}
                      </span>
                    )}
                  </div>
                </div>
                {showing ? (
                  <div className="wr-expand border-t border-line bg-surface-sunk p-4 sm:p-5">
                    <div className="max-w-md">
                      <ProofPhoto claimId={d.claimId} />
                    </div>
                  </div>
                ) : null}
              </Reveal>
            );
          })}
        </ul>
      </DataBlock>
    </div>
  );
}
