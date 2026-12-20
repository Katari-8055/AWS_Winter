/**
 * A shelter's own requests (an admin sees every shelter's here). Desktop-first.
 *
 * Two tabs: Active (still waiting, most urgent first, filterable by priority)
 * and History (Completed or Cancelled, newest first). The tab and the filter
 * live in the URL, so coming back from a request's detail page keeps them.
 *
 * `status` is derived by the server on every read (AGENTS.md rule 8), so it is
 * displayed and grouped on, never computed here.
 */

import { useMemo, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ArrowRight,
  CalendarDays,
  AlertTriangle,
  CircleCheck,
  CircleDot,
  CircleX,
  ClipboardList,
  History,
  Home,
  Hourglass,
  Inbox,
  Plus,
  Truck,
  Users,
  type LucideIcon,
} from 'lucide-react';
import type { RequestStatus, ShelterRequest } from '../api/types.js';
import { useOrgs, useRequests } from '../hooks/useApi.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { Button } from '../components/Button.jsx';
import { CoverageBar } from '../components/CoverageBar.jsx';
import { EmptyState } from '../components/EmptyState.jsx';
import { PageHeader } from '../components/PageHeader.jsx';
import { SkeletonList } from '../components/Skeleton.jsx';
import { URGENCY_STYLE, UrgencyChip } from '../components/UrgencyChip.jsx';
import { DataBlock } from '../components/ui/DataBlock.jsx';
import { MetaChip } from '../components/ui/MetaChip.jsx';
import { ProgressRing } from '../components/ui/Viz.jsx';
import { Reveal } from '../components/ui/Reveal.jsx';
import { TONES, type Tone } from '../components/ui/tokens.js';
import { useCatalogNames } from '../hooks/useCatalogNames.js';
import { indexOrgs } from '../lib/orgs.js';
import {
  activeRequests,
  historyRequests,
  isRequestView,
  isUrgencyFilter,
  URGENCY_ORDER,
  urgencyCounts,
  type RequestView,
  type UrgencyFilter,
} from '../lib/request-views.js';

/**
 * Derived status to a tone, an icon and a card edge. Completed reads as done,
 * cancelled as retired. The icon is there so status never rests on colour alone.
 */
const STATUS_STYLE: Record<
  RequestStatus,
  { tone: Tone; icon: LucideIcon; band: string; ring: 'amber' | 'pine' | 'blue' | 'red' }
> = {
  Open: { tone: 'blue', icon: CircleDot, band: 'bg-accent-blue', ring: 'blue' },
  'Partially covered': { tone: 'amber', icon: Hourglass, band: 'bg-amber', ring: 'amber' },
  Covered: { tone: 'purple', icon: Truck, band: 'bg-winter', ring: 'blue' },
  Completed: { tone: 'green', icon: CircleCheck, band: 'bg-pine', ring: 'pine' },
  Cancelled: { tone: 'navy', icon: CircleX, band: 'bg-line-strong', ring: 'blue' },
};

/** The priority filter chips, coloured by the urgency they stand for. */
const CHIP_ACTIVE: Record<string, string> = {
  ALL: 'border-amber/50 bg-amber/15 text-amber',
  CRITICAL: 'border-urgency-critical bg-urgency-critical text-navy',
  HIGH: 'border-urgency-high bg-urgency-high text-navy',
  NORMAL: 'border-urgency-normal bg-urgency-normal text-navy',
  LOW: 'border-urgency-low bg-urgency-low text-navy',
};

/** Finished requests: nothing left to act on, so the card steps back. */
const isFinished = (status: RequestStatus) => status === 'Completed' || status === 'Cancelled';

function shortDate(iso: string, language: string): string {
  return new Date(iso).toLocaleDateString(language, { day: 'numeric', month: 'short' });
}

/** One side of the Active / History switch: a toggle button on a navy track. */
function Segment({
  active,
  onClick,
  icon,
  label,
  count,
}: {
  active: boolean;
  onClick: () => void;
  icon: ReactNode;
  label: string;
  count: number | undefined;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={[
        'inline-flex min-h-[44px] flex-1 cursor-pointer items-center justify-center gap-2 rounded-[8px] px-4 text-sm font-semibold transition duration-200 sm:flex-none',
        'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber',
        active
          ? 'bg-amber text-navy shadow-card'
          : 'text-white/75 hover:bg-white/10 hover:text-white',
      ].join(' ')}
    >
      {icon}
      {label}
      <span
        className={`rounded-full px-1.5 text-xs tabular-nums ${active ? 'bg-navy/15 text-navy' : 'bg-white/15'}`}
      >
        {count ?? '…'}
      </span>
    </button>
  );
}

/** A priority filter chip: a real toggle, its count beside the label. */
function Pill({
  active,
  tone,
  onClick,
  icon,
  label,
  count,
}: {
  active: boolean;
  tone: string;
  onClick: () => void;
  icon?: ReactNode;
  label: string;
  count: number | undefined;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={[
        'inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-full border px-4 text-sm font-semibold transition duration-200',
        'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-blue',
        active
          ? CHIP_ACTIVE[tone]
          : 'border-line-strong/70 bg-surface text-ink hover:border-ink/30 hover:bg-frost',
      ].join(' ')}
    >
      {icon}
      {label}
      <span
        className={`rounded-full px-1.5 text-xs tabular-nums ${active ? 'bg-white/20' : 'bg-surface-sunk'}`}
      >
        {count ?? '…'}
      </span>
    </button>
  );
}

export default function ShelterRequestsPage() {
  const { t, i18n } = useTranslation();
  const catalog = useCatalogNames();
  const query = useRequests();
  const requests = useMemo(() => query.data?.requests ?? [], [query.data]);
  /*
   * An admin reads this screen too, and sees every shelter's requests. Raising
   * one is shelter-only: POST /requests needs an org, and an admin account has
   * none, so offering the button to an admin would be offering a 403.
   */
  const canRaise = useAuth().session?.role === 'shelter';

  /* Only an admin needs shelter names: a shelter's own list is all one shelter. */
  const orgsQuery = useOrgs();
  const orgs = useMemo(() => indexOrgs(orgsQuery.data?.orgs), [orgsQuery.data]);

  const [params, setParams] = useSearchParams();
  const rawView = params.get('view');
  const rawUrgency = params.get('priority');
  const view: RequestView = isRequestView(rawView) ? rawView : 'active';
  const urgency: UrgencyFilter = isUrgencyFilter(rawUrgency) ? rawUrgency : 'ALL';

  const choose = (next: { view?: RequestView; priority?: UrgencyFilter }) => {
    const nextView = next.view ?? view;
    const nextPriority = nextView === 'history' ? 'ALL' : (next.priority ?? urgency);
    const search = new URLSearchParams();
    if (nextView !== 'active') search.set('view', nextView);
    if (nextPriority !== 'ALL') search.set('priority', nextPriority);
    setParams(search, { replace: true });
  };

  const counts = useMemo(() => urgencyCounts(requests), [requests]);
  const history = useMemo(() => historyRequests(requests), [requests]);
  const shown: ShelterRequest[] = useMemo(
    () => (view === 'history' ? history : activeRequests(requests, urgency)),
    [view, history, requests, urgency],
  );
  const loaded = Boolean(query.data);

  const emptyFor = () => {
    if (requests.length === 0) {
      return (
        <EmptyState
          icon={ClipboardList}
          title={t('requests.emptyTitle')}
          {...(canRaise
            ? {
                action: (
                  <Link to="/shelter/new">
                    <Button>{t('nav.askForItems')}</Button>
                  </Link>
                ),
              }
            : {})}
        >
          {canRaise ? t('requests.emptyAction') : t('requests.emptyBody')}
        </EmptyState>
      );
    }
    if (view === 'history') {
      return (
        <EmptyState icon={History} title={t('requests.historyEmptyTitle')}>
          {t('requests.historyEmptyBody')}
        </EmptyState>
      );
    }
    if (urgency !== 'ALL') {
      return (
        <EmptyState icon={Inbox} title={t('requests.filterEmptyTitle')}>
          {t('requests.filterEmptyBody')}
        </EmptyState>
      );
    }
    return (
      <EmptyState icon={Inbox} title={t('requests.activeEmptyTitle')}>
        {t('requests.activeEmptyBody')}
      </EmptyState>
    );
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={canRaise ? t('requests.eyebrow') : t('requests.eyebrowAll')}
        title={canRaise ? t('requests.title') : t('requests.allTitle')}
        lead={canRaise ? t('requests.listSubtitle') : t('requests.allSubtitle')}
        action={
          canRaise ? (
            <Link to="/shelter/new" className="inline-flex">
              <Button size="lg">
                <Plus className="h-4 w-4" aria-hidden="true" />
                {t('nav.askForItems')}
              </Button>
            </Link>
          ) : undefined
        }
      >
        {loaded ? (
          <dl className="flex flex-wrap gap-x-10 gap-y-3">
            <div>
              <dt className="wr-eyebrow text-ink-faint">{t('requests.tabActive')}</dt>
              <dd className="wr-figure mt-1 text-3xl text-ink">{counts.ALL}</dd>
            </div>
            <div>
              <dt className="wr-eyebrow inline-flex items-center gap-1 text-urgency-critical">
                <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                {t('urgency.CRITICAL')}
              </dt>
              <dd className="wr-figure mt-1 text-3xl text-urgency-critical">{counts.CRITICAL}</dd>
            </div>
            <div>
              <dt className="wr-eyebrow text-ink-faint">{t('requests.tabHistory')}</dt>
              <dd className="wr-figure mt-1 text-3xl text-ink-soft">{history.length}</dd>
            </div>
          </dl>
        ) : null}
      </PageHeader>

      <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
        <div
          role="group"
          aria-label={t('requests.viewsLabel')}
          className="flex w-full gap-1 rounded-control bg-navy p-1 sm:w-auto sm:self-start"
        >
          <Segment
            active={view === 'active'}
            onClick={() => {
              choose({ view: 'active' });
            }}
            icon={<Inbox className="h-4 w-4" aria-hidden="true" />}
            label={t('requests.tabActive')}
            count={loaded ? counts.ALL : undefined}
          />
          <Segment
            active={view === 'history'}
            onClick={() => {
              choose({ view: 'history' });
            }}
            icon={<History className="h-4 w-4" aria-hidden="true" />}
            label={t('requests.tabHistory')}
            count={loaded ? history.length : undefined}
          />
        </div>

        {view === 'active' ? (
          <div
            role="group"
            aria-label={t('requests.priorityLabel')}
            className="wr-no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 sm:mx-0 sm:flex-wrap sm:px-0"
          >
            <Pill
              active={urgency === 'ALL'}
              tone="ALL"
              onClick={() => {
                choose({ priority: 'ALL' });
              }}
              label={t('requests.priorityAll')}
              count={loaded ? counts.ALL : undefined}
            />
            {URGENCY_ORDER.map((u) => {
              const Icon = URGENCY_STYLE[u].icon;
              return (
                <Pill
                  key={u}
                  active={urgency === u}
                  tone={u}
                  onClick={() => {
                    choose({ priority: u });
                  }}
                  icon={<Icon className="h-4 w-4 shrink-0" aria-hidden="true" />}
                  label={t(`urgency.${u}`)}
                  count={loaded ? counts[u] : undefined}
                />
              );
            })}
          </div>
        ) : (
          <p className="text-sm text-ink-soft">{t('requests.historyNote')}</p>
        )}
      </div>

      <DataBlock
        state={query}
        skeleton={<SkeletonList count={3} label={t('requests.loading')} />}
        isEmpty={shown.length === 0}
        empty={emptyFor()}
      >
        <ul className="grid gap-5 lg:grid-cols-2">
          {shown.map((request, index) => {
            const status = STATUS_STYLE[request.status];
            const StatusIcon = status.icon;
            const finished = isFinished(request.status);
            const received = Math.min(request.confirmedQty, request.qtyNeeded);
            return (
              <Reveal as="li" key={request.reqId} index={index} className="min-w-0">
                <Link
                  to={`/shelter/requests/${encodeURIComponent(request.reqId)}`}
                  className={`group relative flex h-full flex-col overflow-hidden rounded-card border border-line bg-surface shadow-card transition duration-200 hover:-translate-y-0.5 hover:border-line-strong hover:shadow-lift focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-blue motion-reduce:hover:translate-y-0 ${
                    finished ? 'bg-frost' : ''
                  }`}
                >
                  {/* Status band: the state of the request, before anything else. */}
                  <span aria-hidden="true" className={`h-1 w-full ${status.band}`} />

                  <div className="flex items-start gap-4 px-5 pt-5">
                    <ProgressRing
                      value={received}
                      max={request.qtyNeeded}
                      size={76}
                      stroke={7}
                      tone={status.ring}
                      label={t('requests.receivedAria', {
                        received,
                        needed: request.qtyNeeded,
                      })}
                    >
                      <span className="wr-figure text-lg leading-none text-ink">{received}</span>
                      <span className="text-[10px] font-semibold text-ink-faint">
                        / {request.qtyNeeded}
                      </span>
                    </ProgressRing>

                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-bold ${TONES[status.tone].soft}`}
                        >
                          <StatusIcon className="h-3.5 w-3.5" aria-hidden="true" />
                          {t(`status.${request.status}`)}
                        </span>
                        <UrgencyChip
                          urgency={request.urgency}
                          className={`shrink-0 ${finished ? 'opacity-60 saturate-50' : ''}`}
                        />
                      </div>
                      <h2 className="wr-display mt-2 text-xl leading-snug text-ink sm:text-2xl">
                        {request.qtyNeeded} × {catalog.name(request.itemId)}
                      </h2>
                      <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-soft">
                        <span className="inline-flex items-center gap-1">
                          <Users className="h-3.5 w-3.5" aria-hidden="true" />
                          {t('requests.forPeopleShort', { count: request.peopleCount })}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <CalendarDays className="h-3.5 w-3.5" aria-hidden="true" />
                          {t('requests.raised', {
                            when: shortDate(request.createdAt, i18n.language),
                          })}
                          {request.cancelledAt ? (
                            <>
                              <span aria-hidden="true">·</span>
                              {t('requests.cancelledOn', {
                                when: shortDate(request.cancelledAt, i18n.language),
                              })}
                            </>
                          ) : null}
                        </span>
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-1 flex-col gap-4 px-5 pt-4 pb-5">
                    <CoverageBar request={request} />
                    <div className="mt-auto flex flex-wrap items-center justify-between gap-3 border-t border-line pt-3.5">
                      {canRaise ? (
                        <span />
                      ) : (
                        <MetaChip icon={Home}>
                          {orgs.nameOf(request.shelterId, request.shelterId)}
                        </MetaChip>
                      )}
                      <span className="inline-flex shrink-0 items-center gap-1 text-sm font-semibold text-accent-blue">
                        {t('requests.viewDetails')}
                        <ArrowRight
                          className="h-4 w-4 transition group-hover:translate-x-0.5 motion-reduce:group-hover:translate-x-0"
                          aria-hidden="true"
                        />
                      </span>
                    </div>
                  </div>
                </Link>
              </Reveal>
            );
          })}
        </ul>
      </DataBlock>
    </div>
  );
}
