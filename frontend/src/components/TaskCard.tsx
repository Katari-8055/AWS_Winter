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
import {
  Boxes,
  CheckCircle2,
  MapPin,
  Package,
  Snowflake,
  TriangleAlert,
  Users,
} from 'lucide-react';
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
import { HeroPhoto } from './ui/WinterPhoto.jsx';
import { SnowCrest } from './ui/SnowWave.jsx';
import { ScoreRing } from './ui/ScoreRing.jsx';
import { MetaChip } from './ui/MetaChip.jsx';
import { IconBadge } from './ui/IconBadge.jsx';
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

/** A stable horizontal crop per bundle, between 20% and 80% of the picture. */
function framingFor(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) hash = (hash * 31 + seed.charCodeAt(i)) % 997;
  return `${20 + (hash % 61)}% 55%`;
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
   * One photograph, many cards: each frames a different part of it, so a board
   * of eight does not look like the same picture stamped eight times. Derived
   * from the ids, so a card keeps its own crop across a refresh.
   */
  const framing = framingFor(`${task.requestId}${task.centreId}`);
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
        className="overflow-hidden rounded-card border border-accent-orange/25 bg-surface shadow-card"
        aria-labelledby={`lost-${task.requestId}`}
      >
        <div className="flex items-start gap-3 border-b border-line bg-accent-orange/5 p-5">
          <IconBadge icon={TriangleAlert} tone="orange" size="sm" />
          <div className="min-w-0">
            <h3 id={`lost-${task.requestId}`} className="text-base font-bold text-ink">
              {t('task.lostTitle')}
            </h3>
            <p className="mt-1 text-sm leading-relaxed text-ink-soft">
              {/* The server's own wording: it knows which rule actually fired. */}
              {outcome.error.message}
            </p>
          </div>
        </div>

        <div className="p-5">
          <p className="rounded-control bg-app-from/70 px-3 py-2.5 text-xs leading-relaxed text-ink-soft">
            {t('task.lostReassurance')}
          </p>

          {nextBest ? (
            <div className="mt-4 rounded-control border border-line bg-surface-sunk p-4">
              <p className="text-xs font-bold uppercase tracking-wide text-accent-blue">
                {t('task.nextBest')}
              </p>
              <p className="mt-1.5 font-bold text-ink">
                {t('task.nextBestLine', {
                  count: nextBest.suggestedQty,
                  item: itemNameOf(nextBest, i18n.language),
                  shelter: nextBest.shelterName,
                })}
              </p>
              <p className="mt-0.5 text-sm text-ink-soft">
                {t('task.pickUpAt', { centre: nextBest.centreName })}
                {nextBest.distanceKm !== undefined
                  ? ` · ${t('task.kmAway', { km: nextBest.distanceKm.toFixed(1) })}`
                  : ''}
              </p>
              <div className="mt-3 flex items-center gap-3">
                <UrgencyChip urgency={nextBest.urgency} />
                <span className="text-xs font-semibold tabular-nums text-ink-soft">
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
            <p className="mt-4 rounded-control border border-dashed border-line px-3 py-5 text-center text-sm text-ink-soft">
              {t('task.nothingElse')}
            </p>
          )}
        </div>
      </article>
    );
  }

  /* ------------------------------------------------------ claimed, really */

  if (outcome?.kind === 'claimed') {
    const claimedQty = outcome.qty;
    return (
      <article
        data-bundle={bundleId}
        className="overflow-hidden rounded-card border border-accent-green/30 bg-surface shadow-card"
      >
        <div className="flex items-start gap-3 border-b border-line bg-accent-green/5 p-5">
          <IconBadge icon={CheckCircle2} tone="green" size="sm" />
          <div className="min-w-0">
            <h3 className="text-base font-bold text-ink">
              {t('task.claimedTitle', { what: amount(claimedQty) })}
            </h3>
            <p className="mt-1 text-sm leading-relaxed text-ink-soft">
              {t('task.collectAndDeliver', { centre: task.centreName, shelter: task.shelterName })}
            </p>
          </div>
        </div>

        <div className="space-y-3 p-5">
          {outcome.replay ? (
            <p className="rounded-control bg-app-from/70 px-3 py-2.5 text-xs leading-relaxed text-ink-soft">
              {t('task.replayNote')}
            </p>
          ) : null}
          <p className="text-sm text-ink-soft">
            <Trans
              i18nKey="task.onYourList"
              components={{ strong: <strong className="font-bold text-ink" /> }}
            />
          </p>
        </div>
      </article>
    );
  }

  /* -------------------------------------------------------------- the card */

  const busy = phase.kind === 'claiming';

  return (
    <article
      data-bundle={bundleId}
      className="group flex h-full flex-col overflow-hidden rounded-card border border-line bg-surface shadow-card transition duration-200 hover:-translate-y-0.5 hover:shadow-lift motion-reduce:hover:translate-y-0"
      aria-labelledby={`task-${task.requestId}`}
    >
      {/* ------------------------------------------------- the photo header */}
      <header className="relative isolate overflow-hidden bg-gradient-to-br from-nav-from via-nav-from to-nav-to text-white">
        <HeroPhoto
          widthClass="w-[58%]"
          objectPosition={framing}
          fadeStop="58%"
          className="opacity-90"
        />

        {/*
          A scrim, so the title never has to compete with the lamp behind it.
          It sits above the picture and below the words.
        */}
        <div
          className="absolute inset-0 z-[1] bg-gradient-to-r from-nav-from via-nav-from/80 to-transparent"
          aria-hidden="true"
        />

        <div className="relative z-10 flex items-start justify-between gap-3 p-5 pb-9">
          <div className="min-w-0">
            <UrgencyChip urgency={task.urgency} onDark />

            <h3
              id={`task-${task.requestId}`}
              className="mt-3 text-xl font-extrabold leading-snug drop-shadow-sm"
            >
              {t('task.needed', { count: task.remaining, item: itemName })}
            </h3>
            <p className="mt-1 flex flex-wrap items-center gap-x-1.5 text-sm text-white/80 drop-shadow-sm">
              <OrgName name={task.shelterName} verified={orgs?.isVerified(task.shelterId)} />·{' '}
              {task.shelterArea}
            </p>
          </div>

          <ScoreRing score={task.score} label={t('task.score', { score: task.score })} />
        </div>

        {/* Snow piled where the photograph meets the card. */}
        <SnowCrest className="text-surface" />
      </header>

      {/* -------------------------------------------------------- the facts */}
      <div className="flex flex-1 flex-col gap-4 p-5 pt-4">
        <div className="flex items-center gap-3 rounded-control border border-line bg-surface-sunk p-3">
          <IconBadge icon={MapPin} tone="blue" size="sm" />
          <div className="min-w-0 flex-1">
            <p className="flex flex-wrap items-center gap-x-1.5 text-sm font-bold text-ink">
              <OrgName name={task.centreName} verified={orgs?.isVerified(task.centreId)} />
            </p>
            <p className="text-xs text-ink-soft">{t('task.pickUpHere')}</p>
          </div>
          {task.distanceKm !== undefined ? (
            <span className="shrink-0 rounded-full bg-ink px-2.5 py-1 text-xs font-bold tabular-nums text-white">
              {t('task.kmAway', { km: task.distanceKm.toFixed(1) })}
            </span>
          ) : null}
        </div>

        <div className="flex flex-wrap gap-2">
          {coldNote ? (
            <MetaChip icon={Snowflake} tone="blue">
              {coldNote}
            </MetaChip>
          ) : null}
          <MetaChip icon={Boxes} tone="purple">
            {t('task.availableThere', { count: task.availableAtCentre })}
          </MetaChip>
          <MetaChip icon={Users} tone="green">
            {t('task.forPeople', { count: task.peopleCount })}
          </MetaChip>
        </div>

        <WhyThisMatch breakdown={task.breakdown} score={task.score} />

        {phase.kind === 'error' ? (
          <ErrorText error={phase.error} onRetry={() => void claim()} />
        ) : null}

        {/* The one action, with its quantity beside it. */}
        <div className="mt-auto flex flex-col gap-3 sm:flex-row sm:items-center">
          <QuantityStepper
            value={qty}
            max={maxQty}
            onChange={setQty}
            label={t('task.take')}
            unit={itemLower}
            disabled={busy}
            compact
          />
          <Button
            className="flex-1"
            onClick={() => void claim()}
            busy={busy}
            busyLabel={t('task.claiming')}
          >
            <Package className="h-4 w-4" aria-hidden="true" />
            {t('task.claim', { what: amount(qty) })}
          </Button>
        </div>
      </div>
    </article>
  );
}
