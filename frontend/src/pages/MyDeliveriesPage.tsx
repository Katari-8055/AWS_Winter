/**
 * The volunteer's own claims, with the one action each is waiting for.
 *
 * Only the transitions a volunteer owns appear here: start transit, and deliver
 * with a proof photo. PICKED_UP is the centre's to confirm and CONFIRMED is the
 * shelter's, so neither is offered as a button - the server would refuse it,
 * and offering it would teach a judge the wrong thing about who does what.
 */

import { useTranslation } from 'react-i18next';
import { Package, PackageSearch, Truck } from 'lucide-react';
import type { Claim } from '../api/types.js';
import { useAdvanceClaim, useClaims, useOrgs } from '../hooks/useApi.js';
import { Button } from '../components/Button.jsx';
import { PageHeader } from '../components/PageHeader.jsx';
import { IconBadge } from '../components/ui/IconBadge.jsx';
import { Reveal } from '../components/ui/Reveal.jsx';
import { EmptyState } from '../components/EmptyState.jsx';
import { ErrorText } from '../components/ErrorText.jsx';
import { ProofPhoto } from '../components/ProofPhoto.jsx';
import { ProofUploader } from '../components/ProofUploader.jsx';
import { SkeletonList } from '../components/Skeleton.jsx';
import { StepTracker } from '../components/StepTracker.jsx';
import { ExpiryCountdown } from '../components/ExpiryCountdown.jsx';
import { OrgName } from '../components/VerifiedBadge.jsx';
import { indexOrgs, type OrgIndex } from '../lib/orgs.js';
import { countOf } from '../lib/text.js';
import { useCatalogNames } from '../hooks/useCatalogNames.js';
import type { CatalogIndex } from '../lib/catalog.js';

/** Live work first, finished and dead claims after it. */
const ORDER: Record<Claim['status'], number> = {
  IN_TRANSIT: 0,
  PICKED_UP: 1,
  CLAIMED: 2,
  DELIVERED: 3,
  CONFIRMED: 4,
  TRIMMED: 5,
  EXPIRED: 6,
};

/** Minutes left on the hold, or null once the goods have been handed over. */
function minutesLeft(claim: Claim, now: number): number | null {
  if (claim.status !== 'CLAIMED') return null;
  return Math.round((Date.parse(claim.expiresAt) - now) / 60_000);
}

function DeliveryCard({
  claim,
  orgs,
  catalog,
}: {
  claim: Claim;
  orgs: OrgIndex;
  catalog: CatalogIndex;
}) {
  const { t, i18n } = useTranslation();
  const advance = useAdvanceClaim();
  const left = minutesLeft(claim, Date.now());
  const deadline =
    left === null
      ? null
      : left <= 0
        ? t('deliveries.windowClosed')
        : t('deliveries.collectWithin', { count: left });

  return (
    <article className="flex h-full flex-col overflow-hidden rounded-card border border-line bg-surface shadow-card">
      <div className="flex items-start justify-between gap-3 border-b border-line bg-surface-sunk p-5">
        <div className="flex min-w-0 items-start gap-3">
          <IconBadge icon={Package} tone="blue" size="sm" />
          <div className="min-w-0">
            <h3 className="font-bold leading-snug text-ink">
              {t('deliveries.forDelivery', {
                what: countOf(claim.qty, catalog.lower(claim.itemId), i18n.language),
              })}
            </h3>
            <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-sm text-ink-soft">
              {t('deliveries.collectAt')}{' '}
              <OrgName
                name={orgs.nameOf(claim.centreId, claim.centreId)}
                verified={orgs.isVerified(claim.centreId)}
              />
              · {t('deliveries.claimRef', { ref: claim.claimId.slice(0, 8) })}
            </p>
          </div>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-2">
          {/* The hold is only live while nobody has handed the goods over yet. */}
          {claim.status === 'CLAIMED' ? <ExpiryCountdown expiresAt={claim.expiresAt} /> : null}
          {claim.trimmedQty > 0 ? (
            <span className="rounded-full bg-accent-orange/10 px-2.5 py-1 text-xs font-bold text-accent-orange">
              {t('deliveries.trimmed', { count: claim.trimmedQty })}
            </span>
          ) : null}
        </div>
      </div>

      <div className="flex flex-1 flex-col gap-4 p-5">
        <StepTracker status={claim.status} />

        {deadline ? <p className="text-sm font-semibold text-ink">{deadline}</p> : null}

        {claim.status === 'CLAIMED' ? (
          <p className="rounded-control bg-app-from/70 px-3 py-2.5 text-sm leading-relaxed text-ink-soft">
            {t('deliveries.waitingHandover')}
          </p>
        ) : null}

        {advance.isError ? <ErrorText error={advance.error} /> : null}

        {claim.status === 'PICKED_UP' ? (
          <Button
            className="mt-auto w-full"
            busy={advance.isPending}
            busyLabel={t('deliveries.starting')}
            onClick={() => {
              advance.mutate({ claimId: claim.claimId, status: 'IN_TRANSIT' });
            }}
          >
            <Truck className="h-4 w-4" aria-hidden="true" />
            {t('deliveries.startJourney')}
          </Button>
        ) : null}

        {claim.status === 'IN_TRANSIT' ? (
          <div className="mt-auto">
            <ProofUploader claimId={claim.claimId} />
          </div>
        ) : null}

        {claim.status === 'DELIVERED' || claim.status === 'CONFIRMED' ? (
          <div className="mt-auto space-y-3">
            <ProofPhoto claimId={claim.claimId} />
            <p
              className={`rounded-control px-3 py-2.5 text-sm font-semibold ${
                claim.status === 'CONFIRMED'
                  ? 'bg-accent-green/8 text-accent-green'
                  : 'bg-app-from/70 text-ink-soft'
              }`}
            >
              {claim.status === 'CONFIRMED'
                ? t('deliveries.shelterConfirmed')
                : t('deliveries.awaitingConfirm')}
            </p>
          </div>
        ) : null}
      </div>
    </article>
  );
}

export default function MyDeliveriesPage() {
  const { t } = useTranslation();
  const { data, isPending, isError, error, refetch } = useClaims();
  const orgsQuery = useOrgs();
  const orgs = indexOrgs(orgsQuery.data?.orgs);
  const catalog = useCatalogNames();

  const claims = [...(data?.claims ?? [])].sort((a, b) => ORDER[a.status] - ORDER[b.status]);

  return (
    <div className="space-y-6">
      <PageHeader title={t('deliveries.title')} lead={t('deliveries.subtitleShort')} />

      {isPending ? (
        <SkeletonList count={2} label={t('deliveries.loading')} />
      ) : isError ? (
        <ErrorText error={error} onRetry={() => void refetch()} />
      ) : claims.length === 0 ? (
        <EmptyState icon={PackageSearch} title={t('deliveries.emptyTitleShort')}>
          {t('deliveries.emptyBody')}
        </EmptyState>
      ) : (
        <ul className="grid gap-5 md:grid-cols-2">
          {claims.map((claim, index) => (
            <Reveal as="li" key={claim.claimId} index={index} className="min-w-0">
              <DeliveryCard claim={claim} orgs={orgs} catalog={catalog} />
            </Reveal>
          ))}
        </ul>
      )}
    </div>
  );
}
