/**
 * A shelter's own requests. Desktop-first: a scannable list, status first.
 *
 * `status` is derived by the server on every read (AGENTS.md rule 8), so it is
 * displayed, never computed here.
 */

import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { ArrowRight, ClipboardList, Package, Plus, Users } from 'lucide-react';
import type { RequestStatus } from '../api/types.js';
import { useRequests } from '../hooks/useApi.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { Button } from '../components/Button.jsx';
import { CoverageBar } from '../components/CoverageBar.jsx';
import { EmptyState } from '../components/EmptyState.jsx';
import { PageHeader } from '../components/PageHeader.jsx';
import { SkeletonList } from '../components/Skeleton.jsx';
import { UrgencyChip } from '../components/UrgencyChip.jsx';
import { DataBlock } from '../components/ui/DataBlock.jsx';
import { IconBadge } from '../components/ui/IconBadge.jsx';
import { MetaChip } from '../components/ui/MetaChip.jsx';
import { Reveal } from '../components/ui/Reveal.jsx';
import { TONES, type Tone } from '../components/ui/tokens.js';
import { useCatalogNames } from '../hooks/useCatalogNames.js';

/** Derived status to a tone. Completed reads as done, cancelled as retired. */
const STATUS_TONE: Record<RequestStatus, Tone> = {
  Open: 'blue',
  'Partially covered': 'amber',
  Covered: 'purple',
  Completed: 'green',
  Cancelled: 'navy',
};

export default function ShelterRequestsPage() {
  const { t } = useTranslation();
  const catalog = useCatalogNames();
  const query = useRequests();
  const requests = query.data?.requests ?? [];
  /*
   * An admin reads this screen too, and sees every shelter's requests. Raising
   * one is shelter-only: POST /requests needs an org, and an admin account has
   * none, so offering the button to an admin would be offering a 403.
   */
  const canRaise = useAuth().session?.role === 'shelter';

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

      <DataBlock
        state={query}
        skeleton={<SkeletonList count={3} label={t('requests.loading')} />}
        isEmpty={requests.length === 0}
        empty={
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
        }
      >
        <ul className="grid gap-5 xl:grid-cols-2">
          {requests.map((request, index) => (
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
                  <div className="mt-auto flex items-center justify-between gap-3">
                    <MetaChip icon={Users}>
                      {t('requests.forPeopleShort', { count: request.peopleCount })}
                    </MetaChip>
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
