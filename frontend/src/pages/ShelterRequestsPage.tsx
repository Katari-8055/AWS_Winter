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
  ClipboardList,
  History,
  Home,
  Inbox,
  Package,
  Plus,
  Users,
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
import { IconBadge } from '../components/ui/IconBadge.jsx';
import { MetaChip } from '../components/ui/MetaChip.jsx';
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

/** Derived status to a tone. Completed reads as done, cancelled as retired. */
const STATUS_TONE: Record<RequestStatus, Tone> = {
  Open: 'blue',
  'Partially covered': 'amber',
  Covered: 'purple',
  Completed: 'green',
  Cancelled: 'navy',
};

/** A tab or filter chip: a real toggle button, with its count beside the label. */
function Pill({
  active,
  onClick,
  icon,
  label,
  count,
}: {
  active: boolean;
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
        'inline-flex min-h-[40px] items-center gap-2 rounded-full border px-4 text-sm font-semibold transition',
        'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-blue',
        active
          ? 'border-ink bg-ink text-white'
          : 'border-line bg-surface text-ink hover:border-accent-blue/40',
      ].join(' ')}
    >
      {icon}
      {label}
      <span
        className={`rounded-full px-1.5 text-xs tabular-nums ${active ? 'bg-white/20' : 'bg-app-from'}`}
      >
        {count ?? '…'}
      </span>
    </button>
  );
}

export default function ShelterRequestsPage() {
  const { t } = useTranslation();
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
        title={canRaise ? t('requests.title') : t('requests.allTitle')}
        lead={canRaise ? t('requests.listSubtitle') : t('requests.allSubtitle')}
        action={
          canRaise ? (
            <Link to="/shelter/new">
              <Button>
                <Plus className="h-4 w-4" aria-hidden="true" />
                {t('nav.askForItems')}
              </Button>
            </Link>
          ) : undefined
        }
      />

      <div className="space-y-3">
        <div role="group" aria-label={t('requests.viewsLabel')} className="flex flex-wrap gap-2">
          <Pill
            active={view === 'active'}
            onClick={() => {
              choose({ view: 'active' });
            }}
            icon={<Inbox className="h-4 w-4" aria-hidden="true" />}
            label={t('requests.tabActive')}
            count={loaded ? counts.ALL : undefined}
          />
          <Pill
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
            className="flex flex-wrap gap-2 border-t border-line pt-3"
          >
            <Pill
              active={urgency === 'ALL'}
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
                  onClick={() => {
                    choose({ priority: u });
                  }}
                  icon={<Icon className="h-4 w-4" aria-hidden="true" />}
                  label={t(`urgency.${u}`)}
                  count={loaded ? counts[u] : undefined}
                />
              );
            })}
          </div>
        ) : (
          <p className="border-t border-line pt-3 text-sm text-ink-soft">
            {t('requests.historyNote')}
          </p>
        )}
      </div>

      <DataBlock
        state={query}
        skeleton={<SkeletonList count={3} label={t('requests.loading')} />}
        isEmpty={shown.length === 0}
        empty={emptyFor()}
      >
        <ul className="grid gap-5 xl:grid-cols-2">
          {shown.map((request, index) => (
            <Reveal as="li" key={request.reqId} index={index} className="min-w-0">
              <Link
                to={`/shelter/requests/${encodeURIComponent(request.reqId)}`}
                className="group flex h-full flex-col overflow-hidden rounded-card border border-line bg-surface shadow-card transition duration-200 hover:-translate-y-0.5 hover:border-accent-blue/30 hover:shadow-lift focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-blue motion-reduce:hover:translate-y-0"
              >
                <div className="flex items-start justify-between gap-3 border-b border-line bg-surface-sunk px-5 py-4">
                  <div className="flex min-w-0 items-start gap-3">
                    <IconBadge icon={Package} tone="blue" size="sm" />
                    <div className="min-w-0">
                      <h2 className="truncate font-bold leading-snug text-ink">
                        {request.qtyNeeded} × {catalog.name(request.itemId)}
                      </h2>
                      <span
                        className={`mt-1 inline-block rounded-full px-2 py-0.5 text-xs font-bold ${TONES[STATUS_TONE[request.status]].soft}`}
                      >
                        {t(`status.${request.status}`)}
                      </span>
                    </div>
                  </div>
                  <UrgencyChip urgency={request.urgency} className="shrink-0" />
                </div>

                <div className="flex flex-1 flex-col gap-4 px-5 py-4">
                  <CoverageBar request={request} />
                  <div className="mt-auto flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap gap-2">
                      {canRaise ? null : (
                        <MetaChip icon={Home}>
                          {orgs.nameOf(request.shelterId, request.shelterId)}
                        </MetaChip>
                      )}
                      <MetaChip icon={Users}>
                        {t('requests.forPeopleShort', { count: request.peopleCount })}
                      </MetaChip>
                    </div>
                    <ArrowRight
                      className="h-4 w-4 shrink-0 text-accent-blue transition group-hover:translate-x-0.5 motion-reduce:group-hover:translate-x-0"
                      aria-hidden="true"
                    />
                  </div>
                </div>
              </Link>
            </Reveal>
          ))}
        </ul>
      </DataBlock>
    </div>
  );
}
