/**
 * Claims waiting at this centre, and the one thing a centre does: confirm that
 * the goods went out of the door.
 *
 * PICKED_UP is the centre's transition and nobody else's (AGENTS.md rule 6).
 * The pickup window matters here: a claim that times out has its stock returned
 * by the expiry sweep, so the oldest are shown first.
 */

import { Clock, DoorOpen, PackageCheck, Truck, User } from 'lucide-react';
import type { Claim } from '../api/types.js';
import { useAdvanceClaim, useClaims } from '../hooks/useApi.js';
import { Button } from '../components/Button.jsx';
import { EmptyState } from '../components/EmptyState.jsx';
import { ErrorText } from '../components/ErrorText.jsx';
import { PageHeader } from '../components/PageHeader.jsx';
import { SkeletonList } from '../components/Skeleton.jsx';
import { StepTracker } from '../components/StepTracker.jsx';
import { DataBlock } from '../components/ui/DataBlock.jsx';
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

  const waiting = claim.status === 'CLAIMED';

  return (
    <article
      className={`flex h-full overflow-hidden rounded-card bg-surface shadow-card ring-1 transition duration-200 hover:shadow-lift ${
        urgent ? 'ring-2 ring-accent-orange/60' : 'ring-line'
      }`}
    >
      {/* The ticket stub: how long the hold has left, or where the goods are now. */}
      <div
        className={`flex w-24 shrink-0 flex-col items-center justify-center gap-1 border-r-2 border-dashed px-2 py-5 text-center sm:w-28 ${
          !waiting
            ? 'border-line bg-frost text-ink-soft'
            : urgent
              ? 'border-accent-orange/30 bg-accent-orange/[0.07] text-accent-orange'
              : 'border-amber/40 bg-amber-soft text-amber-deep'
        }`}
      >
        {waiting ? (
          <>
            <Clock className="h-4 w-4" aria-hidden="true" />
            <span className="wr-figure text-3xl leading-none">{left > 0 ? left : 0}</span>
            <span className="text-[11px] font-bold">{left > 0 ? 'min left' : 'window closed'}</span>
          </>
        ) : (
          <>
            <Truck className="h-5 w-5" aria-hidden="true" />
            <span className="text-[11px] font-bold leading-tight">
              {claim.status === 'PICKED_UP' ? 'Collected' : 'On the way'}
            </span>
          </>
        )}
      </div>

      <div className="flex min-w-0 flex-1 flex-col gap-4 p-5">
        <div className="min-w-0">
          <h3 className="wr-display text-xl leading-snug text-ink">
            {countOf(claim.qty, catalog.lower(claim.itemId))}
          </h3>
          <p className="mt-1 flex flex-wrap items-center gap-x-1.5 text-sm text-ink-soft">
            <User className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            {claim.volunteerId}
            <span aria-hidden="true">·</span>
            <span className="font-mono text-xs">claim {claim.claimId.slice(0, 8)}</span>
          </p>
        </div>

        <div className="rounded-control border border-line bg-surface-sunk px-3 py-3.5">
          <StepTracker status={claim.status} />
        </div>

        {advance.isError ? <ErrorText error={advance.error} /> : null}

        {waiting ? (
          <Button
            size="lg"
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
          <p className="mt-auto flex items-center gap-2 rounded-control bg-frost px-3 py-2.5 text-sm font-semibold text-ink-soft ring-1 ring-inset ring-line">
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

  const atDoor = claims.filter((c) => c.status === 'CLAIMED');
  const out = claims.filter((c) => c.status !== 'CLAIMED');
  const lanes = [
    {
      key: 'door',
      title: 'Waiting at your door',
      icon: DoorOpen,
      tone: 'bg-amber-soft text-amber-deep',
      rows: atDoor,
    },
    { key: 'out', title: 'Already out', icon: Truck, tone: 'bg-ice text-accent-blue', rows: out },
  ];

  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow="Dispatch"
        title="Pickups"
        lead="Confirm a pickup when you hand the goods over. The soonest to expire are first."
      >
        {query.data && claims.length > 0 ? (
          <dl className="flex flex-wrap gap-x-10 gap-y-3">
            <div>
              <dt className="wr-eyebrow text-amber-deep">Waiting at your door</dt>
              <dd className="wr-figure mt-1 text-3xl text-amber-deep">{atDoor.length}</dd>
            </div>
            <div>
              <dt className="wr-eyebrow text-ink-faint">Already out</dt>
              <dd className="wr-figure mt-1 text-3xl text-ink">{out.length}</dd>
            </div>
          </dl>
        ) : null}
      </PageHeader>

      <DataBlock
        state={query}
        skeleton={<SkeletonList count={2} label="Loading pickups" />}
        isEmpty={claims.length === 0}
        empty={
          <EmptyState art="sled" icon={PackageCheck} title="Nothing waiting for collection">
            When a volunteer claims a bundle from your centre, it appears here with its pickup
            window.
          </EmptyState>
        }
      >
        <div className="space-y-8">
          {lanes.map((lane) =>
            lane.rows.length === 0 ? null : (
              <section key={lane.key} aria-labelledby={`lane-${lane.key}`} className="space-y-4">
                <h2
                  id={`lane-${lane.key}`}
                  className="inline-flex items-center gap-2 text-lg font-bold tracking-tight text-ink"
                >
                  <span
                    className={`flex h-7 w-7 items-center justify-center rounded-full ${lane.tone}`}
                  >
                    <lane.icon className="h-4 w-4" aria-hidden="true" />
                  </span>
                  {lane.title}
                  <span className="rounded-full bg-surface-sunk px-2 py-0.5 text-xs font-bold tabular-nums text-ink-soft ring-1 ring-inset ring-line">
                    {lane.rows.length}
                  </span>
                </h2>
                <ul className="grid gap-5 lg:grid-cols-2">
                  {lane.rows.map((claim, index) => (
                    <Reveal as="li" key={claim.claimId} index={index} className="min-w-0">
                      <PickupCard claim={claim} />
                    </Reveal>
                  ))}
                </ul>
              </section>
            ),
          )}
        </div>
      </DataBlock>
    </div>
  );
}
