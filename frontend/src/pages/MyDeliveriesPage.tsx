/**
 * The volunteer's own claims, with the one action each is waiting for.
 *
 * Only the transitions a volunteer owns appear here: start transit, and deliver
 * with a proof photo. PICKED_UP is the centre's to confirm and CONFIRMED is the
 * shelter's, so neither is offered as a button - the server would refuse it,
 * and offering it would teach a judge the wrong thing about who does what.
 */

import { useTranslation } from 'react-i18next';
import { PackageSearch, Truck } from 'lucide-react';
import type { Claim } from '../api/types.js';
import { useAdvanceClaim, useClaims, useOrgs } from '../hooks/useApi.js';
import { Button } from '../components/Button.jsx';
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
    <article className="rounded-xl border border-navy/10 bg-white p-5 shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="font-semibold text-navy">
            {t('deliveries.forDelivery', {
              what: countOf(claim.qty, catalog.lower(claim.itemId), i18n.language),
            })}
          </h3>
          <p className="flex flex-wrap items-center gap-x-1.5 text-sm text-navy/60">
            {t('deliveries.collectAt')}{' '}
            <OrgName
              name={orgs.nameOf(claim.centreId, claim.centreId)}
              verified={orgs.isVerified(claim.centreId)}
            />
            · {t('deliveries.claimRef', { ref: claim.claimId.slice(0, 8) })}
          </p>
        </div>
        {/* The hold is only live while nobody has handed the goods over yet. */}
        {claim.status === 'CLAIMED' ? (
          <ExpiryCountdown expiresAt={claim.expiresAt} className="shrink-0" />
        ) : null}
        {claim.trimmedQty > 0 ? (
          <span className="shrink-0 rounded-full bg-urgency-high/10 px-2.5 py-1 text-xs font-semibold text-urgency-high">
            {t('deliveries.trimmed', { count: claim.trimmedQty })}
          </span>
        ) : null}
      </div>

      <div className="mt-4">
        <StepTracker status={claim.status} />
      </div>

      {deadline ? <p className="mt-4 text-sm text-navy/70">{deadline}</p> : null}

      {claim.status === 'CLAIMED' ? (
        <p className="mt-4 rounded-lg bg-ice px-3 py-2 text-sm text-navy/70">
          {t('deliveries.waitingHandover')}
        </p>
      ) : null}

      {advance.isError ? <ErrorText className="mt-4" error={advance.error} /> : null}

      {claim.status === 'PICKED_UP' ? (
        <Button
          className="mt-4 w-full"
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
        <div className="mt-4">
          <ProofUploader claimId={claim.claimId} />
        </div>
      ) : null}

      {claim.status === 'DELIVERED' || claim.status === 'CONFIRMED' ? (
        <div className="mt-4 space-y-3">
          <ProofPhoto claimId={claim.claimId} />
          <p className="text-sm text-navy/70">
            {claim.status === 'CONFIRMED'
              ? t('deliveries.shelterConfirmed')
              : t('deliveries.awaitingConfirm')}
          </p>
        </div>
      ) : null}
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
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold text-navy">{t('deliveries.title')}</h1>
        <p className="mt-1 text-sm text-navy/60">{t('deliveries.subtitleShort')}</p>
      </div>

      {isPending ? (
        <SkeletonList count={2} label={t('deliveries.loading')} />
      ) : isError ? (
        <ErrorText error={error} onRetry={() => void refetch()} />
      ) : claims.length === 0 ? (
        <EmptyState icon={PackageSearch} title={t('deliveries.emptyTitleShort')}>
          {t('deliveries.emptyBody')}
        </EmptyState>
      ) : (
        <ul className="grid gap-4 md:grid-cols-2">
          {claims.map((claim) => (
            <li key={claim.claimId}>
              <DeliveryCard claim={claim} orgs={orgs} catalog={catalog} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
