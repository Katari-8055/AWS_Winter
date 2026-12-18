/**
 * Claims waiting at this centre, and the one thing a centre does: confirm that
 * the goods went out of the door.
 *
 * PICKED_UP is the centre's transition and nobody else's (AGENTS.md rule 6).
 * The pickup window matters here: a claim that times out has its stock returned
 * by the expiry sweep, so the oldest are shown first.
 */

import { Clock, PackageCheck, Truck, User } from 'lucide-react';
import type { Claim } from '../api/types.js';
import { useAdvanceClaim, useClaims } from '../hooks/useApi.js';
import { Button } from '../components/Button.jsx';
import { EmptyState } from '../components/EmptyState.jsx';
import { ErrorText } from '../components/ErrorText.jsx';
import { PageHeader } from '../components/PageHeader.jsx';
import { SkeletonList } from '../components/Skeleton.jsx';
import { StepTracker } from '../components/StepTracker.jsx';
import { DataBlock } from '../components/ui/DataBlock.jsx';
import { IconBadge } from '../components/ui/IconBadge.jsx';
import { Reveal } from '../components/ui/Reveal.jsx';
import { useCatalogNames } from '../hooks/useCatalogNames.js';
import { countOf } from '../lib/text.js';
import { useToast } from '../components/ToastProvider.jsx';

function minutesLeft(claim: Claim, now: number): number {
  return Math.round((Date.parse(claim.expiresAt) - now) / 60_000);
}

function PickupCard({ claim }: { claim: Claim }) {
  const catalog = useCatalogNames();
  const advance = useAdvanceClaim();
  const { push } = useToast();
  const left = minutesLeft(claim, Date.now());
  const urgent = claim.status === 'CLAIMED' && left <= 5;

  return (
    <article
      className={`flex h-full flex-col overflow-hidden rounded-card bg-surface shadow-card ring-1 ${
        urgent ? 'ring-2 ring-accent-orange/50' : 'ring-line'
      }`}
    >
      <div className="flex items-start justify-between gap-3 border-b border-line bg-surface-sunk px-5 py-4">
        <div className="flex min-w-0 items-start gap-3">
          <IconBadge icon={PackageCheck} tone={urgent ? 'orange' : 'blue'} size="sm" />
          <div className="min-w-0">
            <h3 className="font-bold leading-snug text-ink">
              {countOf(claim.qty, catalog.lower(claim.itemId))}
            </h3>
            <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-sm text-ink-soft">
              <User className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              {claim.volunteerId} · claim {claim.claimId.slice(0, 8)}
            </p>
          </div>
        </div>
        {claim.status === 'CLAIMED' ? (
          <span
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-bold ${
              urgent
                ? 'bg-accent-orange/10 text-accent-orange'
                : 'bg-accent-blue/10 text-accent-blue'
            }`}
          >
            <Clock className="h-3.5 w-3.5" aria-hidden="true" />
            {left > 0 ? `${left} min left` : 'window closed'}
          </span>
        ) : null}
      </div>

      <div className="flex flex-1 flex-col gap-4 p-5">
        <StepTracker status={claim.status} />

        {advance.isError ? <ErrorText error={advance.error} /> : null}

        {claim.status === 'CLAIMED' ? (
          <Button
            className="mt-auto w-full"
            busy={advance.isPending}
            busyLabel="Confirming…"
            onClick={() => {
              advance.mutate(
                { claimId: claim.claimId, status: 'PICKED_UP' },
                {
                  onSuccess: () => {
                    push(
                      `Pickup confirmed. ${countOf(claim.qty, catalog.lower(claim.itemId))} left your centre.`,
                      'success',
                    );
                  },
                },
              );
            }}
          >
            <PackageCheck className="h-4 w-4" aria-hidden="true" />
            Confirm pickup
          </Button>
        ) : (
          <p className="mt-auto flex items-center gap-2 rounded-control bg-app-from/70 px-3 py-2.5 text-sm font-semibold text-ink-soft">
            <Truck className="h-4 w-4 shrink-0" aria-hidden="true" />
            {claim.status === 'PICKED_UP'
              ? 'Collected. The volunteer starts the journey next.'
              : 'On its way to the shelter.'}
          </p>
        )}
      </div>
    </article>
  );
}

/** Only what the centre still has something to do about, or is in flight. */
const INTERESTING: Claim['status'][] = ['CLAIMED', 'PICKED_UP', 'IN_TRANSIT'];

export default function CentreClaimsPage() {
  const query = useClaims();

  const claims = (query.data?.claims ?? [])
    .filter((c) => INTERESTING.includes(c.status))
    .sort((a, b) => Date.parse(a.expiresAt) - Date.parse(b.expiresAt));

  return (
    <div className="space-y-6">
      <PageHeader
        title="Pickups"
        lead="Confirm a pickup when you hand the goods over. The soonest to expire are first."
      />

      <DataBlock
        state={query}
        skeleton={<SkeletonList count={2} label="Loading pickups" />}
        isEmpty={claims.length === 0}
        empty={
          <EmptyState icon={PackageCheck} title="Nothing waiting for collection">
            When a volunteer claims a bundle from your centre, it appears here with its pickup
            window.
          </EmptyState>
        }
      >
        <ul className="grid gap-5 md:grid-cols-2">
          {claims.map((claim, index) => (
            <Reveal as="li" key={claim.claimId} index={index} className="min-w-0">
              <PickupCard claim={claim} />
            </Reveal>
          ))}
        </ul>
      </DataBlock>
    </div>
  );
}
