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
  ArrowRight,
  CheckCircle2,
  HeartHandshake,
  Package,
  Snowflake,
  Truck,
  Users,
  Warehouse,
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
import { ArtImage } from './ui/Art.jsx';
import { MetaChip } from './ui/MetaChip.jsx';
import { ProgressRing, StackedBar } from './ui/Viz.jsx';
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

/**
 * Each urgency gets its own treatment, always WITH the labelled chip (icon +
 * word), never colour alone: the rail down the left edge, a faint wash behind
 * the title, and the ring colour of the match score.
 */
const URGENCY_LOOK: Record<Task['urgency'], { rail: string; wash: string }> = {
  CRITICAL: { rail: 'bg-urgency-critical', wash: 'bg-urgency-critical/[0.045]' },
  HIGH: { rail: 'bg-urgency-high', wash: 'bg-urgency-high/[0.04]' },
  NORMAL: { rail: 'bg-urgency-normal', wash: '' },
  LOW: { rail: 'bg-urgency-low/60', wash: '' },
};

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

  /*
   * A designed moment, not an error page (AGENTS.md UX rules): the race is
   * lost, nothing was double-booked, and here is the next good road.
   */
  if (outcome?.kind === 'lost') {
    const nextBest = outcome.error.nextBest;
    return (
      <article
        data-bundle={bundleId}
        className="wr-pop flex h-full flex-col overflow-hidden rounded-card border border-line bg-surface shadow-lift"
        aria-labelledby={`lost-${task.requestId}`}
      >
        <header className="relative isolate overflow-hidden bg-navy px-5 pb-5 pt-16 text-white">
          <ArtImage
            name="lostRace"
            sizes="(min-width: 1024px) 40vw, 100vw"
            objectPosition="50% 60%"
            className="absolute inset-0 -z-20"
          />
          <div
            aria-hidden="true"
            className="absolute inset-0 -z-10 bg-gradient-to-t from-navy via-navy/70 to-navy/10"
          />
          <h3 id={`lost-${task.requestId}`} className="wr-display text-xl leading-snug sm:text-2xl">
            {t('task.lostTitle')}
          </h3>
          <p className="mt-1.5 text-sm leading-relaxed text-white/80">
            {/* The server's own wording: it knows which rule actually fired. */}
            {outcome.error.message}
          </p>
        </header>

        <div className="flex flex-1 flex-col p-5">
          <p className="flex items-start gap-2 rounded-control bg-pine-soft px-3.5 py-2.5 text-xs font-medium leading-relaxed text-pine">
            <CheckCircle2 className="mt-px h-4 w-4 shrink-0" aria-hidden="true" />
            {t('task.lostReassurance')}
          </p>

          {nextBest ? (
            <div className="mt-4 flex flex-1 flex-col rounded-card border border-amber/50 bg-amber-soft/50 p-4">
              <p className="wr-eyebrow text-amber-deep">{t('task.nextBest')}</p>
              <p className="wr-display mt-2 text-lg leading-snug text-ink">
                {t('task.nextBestLine', {
                  count: nextBest.suggestedQty,
                  item: itemNameOf(nextBest, i18n.language),
                  shelter: nextBest.shelterName,
                })}
              </p>
              <p className="mt-1 text-sm text-ink-soft">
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
                size="lg"
                className="mt-4 w-full"
                onClick={() => onClaimNextBest?.(nextBest)}
                disabled={!onClaimNextBest}
              >
                {t('task.claimInstead')}
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Button>
            </div>
          ) : (
            <p className="mt-4 rounded-card border border-dashed border-line-strong px-4 py-6 text-center text-sm text-ink-soft">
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
        className="wr-pop flex h-full flex-col overflow-hidden rounded-card border border-pine/30 bg-surface shadow-card"
      >
        <div className="flex items-center gap-4 bg-pine-soft/70 p-5">
          <ArtImage
            name="emptySled"
            className="h-20 w-20 shrink-0 rounded-full bg-surface ring-1 ring-pine/20"
          />
          <div className="min-w-0">
            <p className="wr-eyebrow inline-flex items-center gap-1.5 text-pine">
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
              {t('claimStatus.CLAIMED')}
            </p>
            <h3 className="wr-display mt-1 text-xl leading-snug text-ink">
              {t('task.claimedTitle', { what: amount(claimedQty) })}
            </h3>
          </div>
        </div>

        <div className="flex flex-1 flex-col gap-3 p-5">
          <p className="text-sm leading-relaxed text-ink-soft">
            {t('task.collectAndDeliver', { centre: task.centreName, shelter: task.shelterName })}
          </p>
          {outcome.replay ? (
            <p className="rounded-control bg-surface-sunk px-3.5 py-2.5 text-xs leading-relaxed text-ink-soft">
              {t('task.replayNote')}
            </p>
          ) : null}
          <p className="mt-auto border-t border-line pt-3 text-sm text-ink-soft">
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
  const look = URGENCY_LOOK[task.urgency];
  // How much of what is still needed this centre could cover - two server figures.
  const coverable = Math.min(task.availableAtCentre, task.remaining);

  return (
    <article
      data-bundle={bundleId}
      className="group relative flex h-full flex-col overflow-hidden rounded-card border border-line bg-surface shadow-card transition duration-200 hover:-translate-y-0.5 hover:border-line-strong hover:shadow-lift motion-reduce:hover:translate-y-0"
      aria-labelledby={`task-${task.requestId}`}
    >
      {/* The urgency rail. */}
      <span className={`absolute inset-y-0 left-0 w-1.5 ${look.rail}`} aria-hidden="true" />

      {/* ------------------------------------------------- what and for whom */}
      <header className={`flex items-start justify-between gap-4 py-5 pl-6 pr-5 ${look.wash}`}>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <UrgencyChip urgency={task.urgency} />
            {coldNote ? (
              <MetaChip icon={Snowflake} tone="blue">
                {coldNote}
              </MetaChip>
            ) : null}
          </div>
          <h3
            id={`task-${task.requestId}`}
            className="wr-display mt-3 text-[1.45rem] leading-tight text-ink sm:text-2xl"
          >
            {t('task.needed', { count: task.remaining, item: itemName })}
          </h3>
          <p className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-ink-soft">
            <span className="inline-flex items-center gap-1.5">
              <Users className="h-4 w-4 text-pine" aria-hidden="true" />
              {t('task.forPeople', { count: task.peopleCount })}
            </span>
          </p>
        </div>

        <ProgressRing
          value={task.score}
          max={100}
          size={60}
          stroke={5}
          tone={task.urgency === 'CRITICAL' ? 'red' : 'amber'}
          label={t('task.score', { score: task.score })}
        >
          <span className="wr-figure text-lg text-ink">{task.score}</span>
          <span className="mt-0.5 text-[9px] font-bold uppercase tracking-wider text-ink-faint">
            {t('task.matchShort')}
          </span>
        </ProgressRing>
      </header>

      {/* ------------------------------------------------- the route, A to B */}
      <div className="mx-5 ml-6 grid grid-cols-1 gap-2 rounded-control border border-line bg-surface-sunk p-3 sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] sm:items-center">
        <div className="min-w-0">
          <p className="wr-eyebrow inline-flex items-center gap-1 text-ink-faint">
            <Warehouse className="h-3 w-3" aria-hidden="true" />
            {t('task.pickUpHere')}
          </p>
          <p className="mt-1 flex flex-wrap items-center gap-x-1 text-sm font-bold leading-snug text-ink">
            <OrgName name={task.centreName} verified={orgs?.isVerified(task.centreId)} />
          </p>
        </div>

        <div className="flex items-center gap-2 sm:flex-col sm:gap-0 sm:px-1">
          <span className="flex items-center gap-1 text-ink-faint">
            <span className="h-px w-3 border-t border-dashed border-ink-faint sm:w-6" />
            <Truck className="h-4 w-4 text-accent-blue" aria-hidden="true" />
            <span className="h-px w-3 border-t border-dashed border-ink-faint sm:w-6" />
          </span>
          {task.distanceKm !== undefined ? (
            <span className="whitespace-nowrap rounded-full bg-navy px-2 py-0.5 text-[11px] font-bold tabular-nums text-white sm:mt-1">
              {t('task.kmAway', { km: task.distanceKm.toFixed(1) })}
            </span>
          ) : null}
        </div>

        <div className="min-w-0 sm:text-right">
          <p className="wr-eyebrow inline-flex items-center gap-1 text-ink-faint">
            <HeartHandshake className="h-3 w-3" aria-hidden="true" />
            {t('task.deliverTo')}
          </p>
          <p className="mt-1 text-sm font-bold leading-snug text-ink">
            <span className="inline-flex flex-wrap items-center gap-x-1 sm:justify-end">
              <OrgName name={task.shelterName} verified={orgs?.isVerified(task.shelterId)} />
            </span>
            <span className="block text-xs font-medium text-ink-soft">{task.shelterArea}</span>
          </p>
        </div>
      </div>

      {/* ------------------------------------------- can this centre cover it */}
      <div className="mx-5 ml-6 mt-4">
        <div className="flex items-baseline justify-between gap-3 text-xs">
          <span className="font-semibold text-ink">
            {t('task.availableThere', { count: task.availableAtCentre })}
          </span>
          <span className="tabular-nums text-ink-soft">
            {coverable} / {task.remaining}
          </span>
        </div>
        <StackedBar
          className="mt-1.5"
          height="h-1.5"
          total={task.remaining}
          label={t('task.coverAria', { covered: coverable, needed: task.remaining })}
          segments={[{ key: 'cover', value: coverable, className: 'bg-pine' }]}
        />
      </div>

      <div className="mx-5 ml-6 mt-4">
        <WhyThisMatch breakdown={task.breakdown} score={task.score} />
      </div>

      {phase.kind === 'error' ? (
        <div className="mx-5 ml-6 mt-4">
          <ErrorText error={phase.error} onRetry={() => void claim()} />
        </div>
      ) : null}

      {/* ----------------------------- the one action, with its quantity */}
      <div className="mt-auto pt-5">
        <div className="flex flex-col gap-3 border-t border-line bg-frost py-4 pl-6 pr-5 sm:flex-row sm:items-center">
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
            size="lg"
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
