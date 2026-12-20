/**
 * The volunteer's own claims, with the one action each is waiting for.
 *
 * Only the transitions a volunteer owns appear here: start transit, and deliver
 * with a proof photo. PICKED_UP is the centre's to confirm and CONFIRMED is the
 * shelter's, so neither is offered as a button - the server would refuse it,
 * and offering it would teach a judge the wrong thing about who does what.
 */

import { useTranslation } from 'react-i18next';
import {
  CheckCircle2,
  Package,
  PackageCheck,
  PackageSearch,
  Route,
  Truck,
  Warehouse,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { Claim } from '../api/types.js';
import { useAdvanceClaim, useClaims, useOrgs } from '../hooks/useApi.js';
import { Button } from '../components/Button.jsx';
import { PageHeader } from '../components/PageHeader.jsx';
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

/** Which shelf of the page a claim sits on. */
type Group = 'active' | 'done' | 'closed';
const GROUP_OF: Record<Claim['status'], Group> = {
  CLAIMED: 'active',
  PICKED_UP: 'active',
  IN_TRANSIT: 'active',
  DELIVERED: 'done',
  CONFIRMED: 'done',
  TRIMMED: 'closed',
  EXPIRED: 'closed',
};

/** The status band across the top of a card: a tone and an icon per state. */
const BAND: Record<Claim['status'], { tone: string; icon: LucideIcon }> = {
  CLAIMED: { tone: 'bg-amber-soft text-amber-deep', icon: Package },
  PICKED_UP: { tone: 'bg-amber-soft text-amber-deep', icon: PackageCheck },
  IN_TRANSIT: { tone: 'bg-navy text-amber', icon: Truck },
  DELIVERED: { tone: 'bg-ice text-accent-blue', icon: PackageCheck },
  CONFIRMED: { tone: 'bg-pine-soft text-pine', icon: CheckCircle2 },
  TRIMMED: { tone: 'bg-surface-sunk text-ink-soft', icon: PackageSearch },
  EXPIRED: { tone: 'bg-surface-sunk text-ink-soft', icon: PackageSearch },
};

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
  const band = BAND[claim.status];
  const closed = GROUP_OF[claim.status] === 'closed';

  return (
    <article
      className={`flex h-full flex-col overflow-hidden rounded-card border border-line bg-surface shadow-card transition duration-200 hover:shadow-lift ${
        closed ? 'opacity-80' : ''
      }`}
    >
      {/* What state it is in, first, in words. */}
      <div className={`flex items-center justify-between gap-3 px-5 py-2.5 ${band.tone}`}>
        <span className="wr-eyebrow inline-flex items-center gap-1.5">
          <band.icon className="h-3.5 w-3.5" aria-hidden="true" />
          {t(`claimStatus.${claim.status}`)}
        </span>
        <span className="font-mono text-[11px] opacity-70">
          {t('deliveries.claimRef', { ref: claim.claimId.slice(0, 8) })}
        </span>
      </div>

      <div className="flex items-start justify-between gap-3 p-5 pb-4">
        <div className="min-w-0">
          <h3 className="wr-display text-xl leading-snug text-ink">
            {t('deliveries.forDelivery', {
              what: countOf(claim.qty, catalog.lower(claim.itemId), i18n.language),
            })}
          </h3>
          <p className="mt-1.5 flex flex-wrap items-center gap-x-1.5 text-sm text-ink-soft">
            <Warehouse className="h-4 w-4 text-accent-blue" aria-hidden="true" />
            {t('deliveries.collectAt')}{' '}
            <OrgName
              name={orgs.nameOf(claim.centreId, claim.centreId)}
              verified={orgs.isVerified(claim.centreId)}
            />
          </p>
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

      <div className="flex flex-1 flex-col gap-4 px-5 pb-5">
        <div className="rounded-control border border-line bg-surface-sunk px-3 py-3.5">
          <StepTracker status={claim.status} />
        </div>

        {deadline ? <p className="text-sm font-semibold text-ink">{deadline}</p> : null}

        {claim.status === 'CLAIMED' ? (
          <p className="rounded-control bg-amber-soft/60 px-3.5 py-2.5 text-sm leading-relaxed text-ink-soft">
            {t('deliveries.waitingHandover')}
          </p>
        ) : null}

        {advance.isError ? <ErrorText error={advance.error} /> : null}

        {claim.status === 'PICKED_UP' ? (
          <Button
            size="lg"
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
              className={`flex items-center gap-2 rounded-control px-3.5 py-2.5 text-sm font-semibold ${
                claim.status === 'CONFIRMED' ? 'bg-pine-soft text-pine' : 'bg-ice text-ink-soft'
              }`}
            >
              {claim.status === 'CONFIRMED' ? (
                <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              ) : null}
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
  const groups: { key: Group; title: string; icon: LucideIcon; tone: string }[] = [
    {
      key: 'active',
      title: t('deliveries.groupActive'),
      icon: Route,
      tone: 'bg-amber-soft text-amber-deep',
    },
    {
      key: 'done',
      title: t('deliveries.groupDone'),
      icon: CheckCircle2,
      tone: 'bg-pine-soft text-pine',
    },
    {
      key: 'closed',
      title: t('deliveries.groupClosed'),
      icon: PackageSearch,
      tone: 'bg-surface-sunk text-ink-soft',
    },
  ];
  const count = (g: Group) => claims.filter((c) => GROUP_OF[c.status] === g).length;
  // Items this volunteer has actually handed over: the server's quantities.
  const delivered = claims
    .filter((c) => c.status === 'DELIVERED' || c.status === 'CONFIRMED')
    .reduce((sum, c) => sum + c.qty, 0);

  let shown = 0;
  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow={t('deliveries.eyebrow')}
        title={t('deliveries.title')}
        lead={t('deliveries.subtitleShort')}
      >
        {data && claims.length > 0 ? (
          <dl className="flex flex-wrap gap-x-10 gap-y-3">
            {[
              {
                label: t('deliveries.groupActive'),
                value: count('active'),
                tone: 'text-amber-deep',
              },
              { label: t('deliveries.groupDone'), value: count('done'), tone: 'text-pine' },
              { label: t('deliveries.itemsDelivered'), value: delivered, tone: 'text-ink' },
            ].map((stat) => (
              <div key={stat.label}>
                <dt className="wr-eyebrow text-ink-faint">{stat.label}</dt>
                <dd className={`wr-figure mt-1 text-3xl ${stat.tone}`}>{stat.value}</dd>
              </div>
            ))}
          </dl>
        ) : null}
      </PageHeader>

      {isPending ? (
        <SkeletonList count={2} label={t('deliveries.loading')} />
      ) : isError ? (
        <ErrorText error={error} onRetry={() => void refetch()} />
      ) : claims.length === 0 ? (
        <EmptyState icon={PackageSearch} title={t('deliveries.emptyTitleShort')}>
          {t('deliveries.emptyBody')}
        </EmptyState>
      ) : (
        groups.map((group) => {
          const rows = claims.filter((c) => GROUP_OF[c.status] === group.key);
          if (rows.length === 0) return null;
          const offset = shown;
          shown += rows.length;
          return (
            <section key={group.key} aria-labelledby={`dl-${group.key}`} className="space-y-4">
              <h2
                id={`dl-${group.key}`}
                className="inline-flex items-center gap-2 text-lg font-bold tracking-tight text-ink"
              >
                <span
                  className={`flex h-7 w-7 items-center justify-center rounded-full ${group.tone}`}
                >
                  <group.icon className="h-4 w-4" aria-hidden="true" />
                </span>
                {group.title}
                <span className="rounded-full bg-surface-sunk px-2 py-0.5 text-xs font-bold tabular-nums text-ink-soft ring-1 ring-inset ring-line">
                  {rows.length}
                </span>
              </h2>
              <ul className="grid gap-5 md:grid-cols-2 2xl:grid-cols-3">
                {rows.map((claim, index) => (
                  <Reveal as="li" key={claim.claimId} index={offset + index} className="min-w-0">
                    <DeliveryCard claim={claim} orgs={orgs} catalog={catalog} />
                  </Reveal>
                ))}
              </ul>
            </section>
          );
        })
      )}
    </div>
  );
}
