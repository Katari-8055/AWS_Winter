/**
 * A shelter's own requests. Desktop-first: a scannable list, status first.
 *
 * `status` is derived by the server on every read (AGENTS.md rule 8), so it is
 * displayed, never computed here.
 */

import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { ClipboardList, Plus } from 'lucide-react';
import type { RequestStatus } from '../api/types.js';
import { useRequests } from '../hooks/useApi.js';
import { Button } from '../components/Button.jsx';
import { CoverageBar } from '../components/CoverageBar.jsx';
import { EmptyState } from '../components/EmptyState.jsx';
import { ErrorText } from '../components/ErrorText.jsx';
import { SkeletonList } from '../components/Skeleton.jsx';
import { UrgencyChip } from '../components/UrgencyChip.jsx';
import { useCatalogNames } from '../hooks/useCatalogNames.js';

const STATUS_STYLE: Record<RequestStatus, string> = {
  Open: 'bg-urgency-normal/10 text-urgency-normal',
  'Partially covered': 'bg-amber/20 text-navy',
  Covered: 'bg-amber/20 text-navy',
  Completed: 'bg-emerald-600/10 text-emerald-700',
  Cancelled: 'bg-navy/10 text-navy/50',
};

export default function ShelterRequestsPage() {
  const { t } = useTranslation();
  const catalog = useCatalogNames();
  const { data, isPending, isError, error, refetch } = useRequests();
  const requests = data?.requests ?? [];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-navy">{t('requests.title')}</h1>
          <p className="mt-1 text-sm text-navy/60">{t('requests.listSubtitle')}</p>
        </div>
        <Link to="/shelter/new">
          <Button>
            <Plus className="h-4 w-4" aria-hidden="true" />
            {t('nav.askForItems')}
          </Button>
        </Link>
      </div>

      {isPending ? (
        <SkeletonList count={3} label={t('requests.loading')} />
      ) : isError ? (
        <ErrorText error={error} onRetry={() => void refetch()} />
      ) : requests.length === 0 ? (
        <EmptyState
          icon={ClipboardList}
          title={t('requests.emptyTitle')}
          action={
            <Link to="/shelter/new">
              <Button>{t('nav.askForItems')}</Button>
            </Link>
          }
        >
          {t('requests.emptyAction')}
        </EmptyState>
      ) : (
        <ul className="space-y-4">
          {requests.map((request) => (
            <li key={request.reqId}>
              <Link
                to={`/shelter/requests/${encodeURIComponent(request.reqId)}`}
                className="block rounded-xl border border-navy/10 bg-white p-5 shadow-sm transition hover:border-amber/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="font-semibold text-navy">
                      {request.qtyNeeded} × {catalog.name(request.itemId)}
                    </h2>
                    <p className="text-sm text-navy/60">
                      {t('requests.forPeopleShort', { count: request.peopleCount })}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <UrgencyChip urgency={request.urgency} />
                    <span
                      className={`rounded-full px-2.5 py-1 text-xs font-semibold ${STATUS_STYLE[request.status]}`}
                    >
                      {t(`status.${request.status}`)}
                    </span>
                  </div>
                </div>

                <div className="mt-4">
                  <CoverageBar request={request} />
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
