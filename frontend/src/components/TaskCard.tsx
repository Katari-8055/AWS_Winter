/**
 * One claimable bundle on the volunteer's board.
 *
 * The rule that shapes this whole component (AGENTS.md rule 1): the UI never
 * fakes a claim success. Pressing Claim shows a spinner and then renders ONLY
 * what the server said - a claim, or a lost race, or an error. There is no
 * optimistic state to roll back, because there is no optimistic state.
 *
 * `claimId` is minted once per card (AGENTS.md rule 4: it is the idempotency
 * key) and deliberately kept across a retry. Minting a fresh one on retry would
 * turn "try that again" into a second claim.
 */

import { useCallback, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { Boxes, MapPin, Package, Snowflake, Users } from 'lucide-react';
import type { Task } from '../api/types.js';
import { ApiError } from '../api/client.js';
import { Button } from './Button.jsx';
import { ErrorText } from './ErrorText.jsx';
import { QuantityStepper } from './QuantityStepper.jsx';
import { UrgencyChip } from './UrgencyChip.jsx';
import { countOf } from '../lib/text.js';
import { itemNameOf } from '../lib/catalog.js';
import { WhyThisMatch } from './WhyThisMatch.jsx';
import { OrgName } from './VerifiedBadge.jsx';
import type { OrgIndex } from '../lib/orgs.js';

/**
 * How a claim ended, as the PAGE records it.
 *
 * A settled claim often removes the bundle from the next poll, which unmounts
 * this card and would take the outcome with it - the volunteer's confirmation,
 * or the lost-race screen, turning back into a Claim button a second later.
 * The page keeps the outcome and hands it back, so neither depends on this
 * component staying alive.
 */
export type SettledOutcome =
  { kind: 'claimed'; qty: number; replay?: boolean } | { kind: 'lost'; error: ApiError };

/** The part of POST /claims the card needs back. */
export interface ClaimServerAnswer {
  claim: { qty: number };
  replay: boolean;
}

export interface ClaimAttempt {
  claimId: string;
  requestId: string;
  centreId: string;
  qty: number;
}

export interface TaskCardProps {
  task: Task;
  /**
   * Resolves with the server's own answer, rejects with an ApiError on a lost
   * race. The card renders the returned quantity, never the requested one: on a
   * replay they can differ, and the server's figure is the true one (rule 1).
   */
  onClaim: (attempt: ClaimAttempt) => Promise<ClaimServerAnswer>;
  /** Claiming the alternative offered after a lost race. */
  onClaimNextBest?: (task: Task) => void;
  /**
   * Mints (or recovers) this card's idempotency key. The board supplies one
   * backed by sessionStorage so a reload mid-claim replays instead of
   * double-booking; tests supply a predictable one.
   */
  generateClaimId?: () => string;
  /** An outcome the page recorded for this bundle. */
  settled?: SettledOutcome;
  /** Resolves which organisations an admin has verified. */
  orgs?: OrgIndex;
}

function newClaimId(): string {
  // crypto.randomUUID is available in every browser this app supports; the
  // fallback exists so a test environment without it still works.
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `claim-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

/** The cold note, straight from the scoring breakdown the API sent. */
function coldNoteOf(task: Task): string | null {
  const cold = task.breakdown.find((f) => f.factor === 'cold');
  if (!cold || cold.points <= 0) return null;
  return cold.reason;
}

type Phase =
  | { kind: 'idle' }
  | { kind: 'claiming' }
  | { kind: 'claimed'; qty: number; replay: boolean }
  | { kind: 'lost'; error: ApiError }
  | { kind: 'error'; error: unknown };

export function TaskCard({
  task,
  onClaim,
  onClaimNextBest,
  generateClaimId = newClaimId,
  settled,
  orgs,
}: TaskCardProps) {
  const { t, i18n } = useTranslation();
  /*
   * The names come from the CATALOGUE - the server puts both on every task, so
   * this card needs no query of its own and stays a pure presentational
   * component that a test can render on its own.
   */
  const itemName = itemNameOf(task, i18n.language);
  const itemLower = itemName.toLowerCase();
  const amount = (qtyValue: number) => countOf(qtyValue, itemLower, i18n.language);
  const maxQty = Math.max(1, Math.min(task.suggestedQty, task.availableAtCentre, task.remaining));
  const [qty, setQty] = useState(maxQty);
  const [phase, setPhase] = useState<Phase>({ kind: 'idle' });
  // Minted once for the life of this card and reused on retry: this is an
  // idempotency key, not a request id.
  const [claimId] = useState(generateClaimId);

  const claim = useCallback(async () => {
    setPhase({ kind: 'claiming' });
    try {
      const answer = await onClaim({
        claimId,
        requestId: task.requestId,
        centreId: task.centreId,
        qty,
      });
      // The server's figure, not `qty`: a replay answers with the quantity the
      // FIRST attempt booked, which is what the volunteer actually holds.
      setPhase({ kind: 'claimed', qty: answer.claim.qty, replay: answer.replay });
    } catch (err) {
      if (err instanceof ApiError && err.isConflict) {
        setPhase({ kind: 'lost', error: err });
        return;
      }
      setPhase({ kind: 'error', error: err });
    }
  }, [claimId, onClaim, qty, task.centreId, task.requestId]);

  const coldNote = coldNoteOf(task);
  /*
   * Which bundle this card is for, on every one of its views. The card changes
   * shape completely between claimable, claimed and lost, so without a stable
   * handle a browser test cannot follow one card across a board that re-sorts.
   */
  const bundleId = `${task.requestId}:${task.centreId}`;

  /*
   * This card's own result if it has one, otherwise whatever the page
   * remembers about this bundle.
   */
  const outcome: SettledOutcome | undefined =
    phase.kind === 'claimed'
      ? { kind: 'claimed', qty: phase.qty, replay: phase.replay }
      : phase.kind === 'lost'
        ? { kind: 'lost', error: phase.error }
        : settled;

  /* ------------------------------------------------- the lost-race screen */

  if (outcome?.kind === 'lost') {
    const nextBest = outcome.error.nextBest;
    return (
      <article
        data-bundle={bundleId}
        className="rounded-xl border border-urgency-high/30 bg-white p-5 shadow-sm"
        aria-labelledby={`lost-${task.requestId}`}
      >
        <h3 id={`lost-${task.requestId}`} className="text-base font-semibold text-navy">
          {t('task.lostTitle')}
        </h3>
        <p className="mt-1 text-sm text-navy/70">
          {/* The server's own wording: it knows which rule actually fired. */}
          {outcome.error.message}
        </p>
        <p className="mt-3 rounded-lg bg-ice px-3 py-2 text-xs text-navy/70">
          {t('task.lostReassurance')}
        </p>

        {nextBest ? (
          <div className="mt-4 rounded-lg border border-navy/10 bg-ice/50 p-4">
            <p className="text-xs font-semibold uppercase tracking-wide text-navy/50">
              {t('task.nextBest')}
            </p>
            <p className="mt-1 font-semibold text-navy">
              {t('task.nextBestLine', {
                count: nextBest.suggestedQty,
                item: itemNameOf(nextBest, i18n.language),
                shelter: nextBest.shelterName,
              })}
            </p>
            <p className="mt-0.5 text-sm text-navy/70">
              {t('task.pickUpAt', { centre: nextBest.centreName })}
              {nextBest.distanceKm !== undefined
                ? ` · ${t('task.kmAway', { km: nextBest.distanceKm.toFixed(1) })}`
                : ''}
            </p>
            <div className="mt-3 flex items-center gap-3">
              <UrgencyChip urgency={nextBest.urgency} />
              <span className="text-xs tabular-nums text-navy/60">
                {t('task.score', { score: nextBest.score })}
              </span>
            </div>
            <Button
              className="mt-4 w-full"
              onClick={() => onClaimNextBest?.(nextBest)}
              disabled={!onClaimNextBest}
            >
              {t('task.claimInstead')}
            </Button>
          </div>
        ) : (
          <p className="mt-4 rounded-lg border border-dashed border-navy/20 px-3 py-4 text-center text-sm text-navy/60">
            {t('task.nothingElse')}
          </p>
        )}
      </article>
    );
  }

  /* ------------------------------------------------------ claimed, really */

  if (outcome?.kind === 'claimed') {
    const claimedQty = outcome.qty;
    return (
      <article
        data-bundle={bundleId}
        className="rounded-xl border border-emerald-500/30 bg-white p-5 shadow-sm"
      >
        <h3 className="text-base font-semibold text-navy">
          {t('task.claimedTitle', { what: amount(claimedQty) })}
        </h3>
        <p className="mt-1 text-sm text-navy/70">
          {t('task.collectAndDeliver', { centre: task.centreName, shelter: task.shelterName })}
        </p>
        {outcome.replay ? (
          <p className="mt-3 rounded-lg bg-ice px-3 py-2 text-xs text-navy/70">
            {t('task.replayNote')}
          </p>
        ) : null}
        <p className="mt-3 text-sm text-navy/60">
          <Trans
            i18nKey="task.onYourList"
            components={{ strong: <strong className="font-semibold text-navy" /> }}
          />
        </p>
      </article>
    );
  }

  /* -------------------------------------------------------------- the card */

  const busy = phase.kind === 'claiming';

  return (
    <article
      data-bundle={bundleId}
      className="rounded-xl border border-navy/10 bg-white p-5 shadow-sm"
      aria-labelledby={`task-${task.requestId}`}
    >
      <div className="flex items-start justify-between gap-3">
        <UrgencyChip urgency={task.urgency} />
        <span className="shrink-0 text-xs font-semibold tabular-nums text-navy/50">
          {t('task.score', { score: task.score })}
        </span>
      </div>

      <h3 id={`task-${task.requestId}`} className="mt-3 text-lg font-semibold leading-snug">
        {t('task.needed', { count: task.remaining, item: itemName })}
      </h3>
      <p className="flex flex-wrap items-center gap-x-1.5 text-sm text-navy/70">
        <OrgName name={task.shelterName} verified={orgs?.isVerified(task.shelterId)} />·{' '}
        {task.shelterArea}
      </p>

      {coldNote ? (
        <p className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-urgency-normal/10 px-2.5 py-1 text-xs font-medium text-urgency-normal">
          <Snowflake className="h-3.5 w-3.5" aria-hidden="true" />
          {coldNote}
        </p>
      ) : null}

      <dl className="mt-4 space-y-2 text-sm">
        <div className="flex items-center gap-2">
          <MapPin className="h-4 w-4 shrink-0 text-navy/40" aria-hidden="true" />
          <dt className="sr-only">Pickup centre</dt>
          <dd className="flex flex-wrap items-center gap-x-1.5 text-navy/80">
            <OrgName name={task.centreName} verified={orgs?.isVerified(task.centreId)} />
            {task.distanceKm !== undefined ? (
              <span className="text-navy/60">
                {' '}
                · {t('task.kmAway', { km: task.distanceKm.toFixed(1) })}
              </span>
            ) : null}
          </dd>
        </div>
        <div className="flex items-center gap-2">
          <Boxes className="h-4 w-4 shrink-0 text-navy/40" aria-hidden="true" />
          <dt className="sr-only">Stock at that centre</dt>
          <dd className="text-navy/80">
            {t('task.availableThere', { count: task.availableAtCentre })}
          </dd>
        </div>
        <div className="flex items-center gap-2">
          <Users className="h-4 w-4 shrink-0 text-navy/40" aria-hidden="true" />
          <dt className="sr-only">People covered</dt>
          <dd className="text-navy/80">{t('task.forPeople', { count: task.peopleCount })}</dd>
        </div>
      </dl>

      <div className="mt-4">
        <WhyThisMatch breakdown={task.breakdown} score={task.score} />
      </div>

      <div className="mt-5">
        <QuantityStepper
          value={qty}
          max={maxQty}
          onChange={setQty}
          label={t('task.take')}
          unit={itemLower}
          disabled={busy}
        />
      </div>

      {phase.kind === 'error' ? (
        <ErrorText className="mt-4" error={phase.error} onRetry={() => void claim()} />
      ) : null}

      <Button
        className="mt-5 w-full"
        onClick={() => void claim()}
        busy={busy}
        busyLabel={t('task.claiming')}
      >
        <Package className="h-4 w-4" aria-hidden="true" />
        {t('task.claim', { what: amount(qty) })}
      </Button>
    </article>
  );
}
