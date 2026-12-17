/**
 * Claims waiting at this centre, and the one thing a centre does: confirm that
 * the goods went out of the door.
 *
 * PICKED_UP is the centre's transition and nobody else's (AGENTS.md rule 6).
 * The pickup window matters here: a claim that times out has its stock returned
 * by the expiry sweep, so the oldest are shown first.
 */

import { Clock, PackageCheck, Truck } from 'lucide-react';
import type { Claim } from '../api/types.js';
import { useAdvanceClaim, useClaims } from '../hooks/useApi.js';
import { Button } from '../components/Button.jsx';
import { EmptyState } from '../components/EmptyState.jsx';
import { ErrorText } from '../components/ErrorText.jsx';
import { SkeletonList } from '../components/Skeleton.jsx';
import { StepTracker } from '../components/StepTracker.jsx';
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
      className={`rounded-xl border bg-white p-5 shadow-sm ${
        urgent ? 'border-urgency-high/40' : 'border-navy/10'
      }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="font-semibold text-navy">
            {countOf(claim.qty, catalog.lower(claim.itemId))}
          </h3>
          <p className="text-sm text-navy/60">
            Volunteer {claim.volunteerId} · claim {claim.claimId.slice(0, 8)}
          </p>
        </div>
        {claim.status === 'CLAIMED' ? (
          <span
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${
              urgent ? 'bg-urgency-high/10 text-urgency-high' : 'bg-navy/5 text-navy/60'
            }`}
          >
            <Clock className="h-3.5 w-3.5" aria-hidden="true" />
            {left > 0 ? `${left} min left` : 'window closed'}
          </span>
        ) : null}
      </div>

      <div className="mt-4">
        <StepTracker status={claim.status} />
      </div>

      {advance.isError ? <ErrorText className="mt-4" error={advance.error} /> : null}

      {claim.status === 'CLAIMED' ? (
        <Button
          className="mt-4 w-full"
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
        <p className="mt-4 flex items-center gap-2 text-sm text-navy/60">
          <Truck className="h-4 w-4 shrink-0" aria-hidden="true" />
          {claim.status === 'PICKED_UP'
            ? 'Collected. The volunteer starts the journey next.'
            : 'On its way to the shelter.'}
        </p>
      )}
    </article>
  );
}

/** Only what the centre still has something to do about, or is in flight. */
const INTERESTING: Claim['status'][] = ['CLAIMED', 'PICKED_UP', 'IN_TRANSIT'];

export default function CentreClaimsPage() {
  const { data, isPending, isError, error, refetch } = useClaims();

  const claims = (data?.claims ?? [])
    .filter((c) => INTERESTING.includes(c.status))
    .sort((a, b) => Date.parse(a.expiresAt) - Date.parse(b.expiresAt));

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold text-navy">Pickups</h1>
        <p className="mt-1 text-sm text-navy/60">
          Confirm a pickup when you hand the goods over. The soonest to expire are first.
        </p>
      </div>

      {isPending ? (
        <SkeletonList count={2} label="Loading pickups" />
      ) : isError ? (
        <ErrorText error={error} onRetry={() => void refetch()} />
      ) : claims.length === 0 ? (
        <EmptyState icon={PackageCheck} title="Nothing waiting for collection">
          When a volunteer claims a bundle from your centre, it appears here with its pickup window.
        </EmptyState>
      ) : (
        <ul className="grid gap-4 md:grid-cols-2">
          {claims.map((claim) => (
            <li key={claim.claimId}>
              <PickupCard claim={claim} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
