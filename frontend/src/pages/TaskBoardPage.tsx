/**
 * The volunteer's board. Mobile-first: one column, one main action per card.
 *
 * The board is computed live by the server (AGENTS.md rule 5) and refreshed on
 * the 5-second poll, so a bundle somebody else takes disappears on its own.
 */

import { useCallback, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  CheckCircle2,
  Flame,
  MapPin,
  Navigation,
  Package,
  PartyPopper,
  RefreshCw,
  Users,
} from 'lucide-react';
import type { Task } from '../api/types.js';
import { ApiError } from '../api/client.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { useCreateClaim, useOrgs, useTasks, type ClaimInput } from '../hooks/useApi.js';
import { indexOrgs } from '../lib/orgs.js';
import { claimIdFor, claimScope, releaseClaimId } from '../lib/claim-key.js';
import { TaskCard, type SettledOutcome } from '../components/TaskCard.jsx';
import { EmptyState } from '../components/EmptyState.jsx';
import { ErrorText } from '../components/ErrorText.jsx';
import { SkeletonList } from '../components/Skeleton.jsx';
import { Button } from '../components/Button.jsx';
import { HeroHeader, HeroStat, HeroStats } from '../components/HeroHeader.jsx';
import { Reveal } from '../components/ui/Reveal.jsx';
import { useToast } from '../components/ToastProvider.jsx';
import { countOf } from '../lib/text.js';

/** A bundle is one request at one centre. */
const keyOf = (task: Pick<Task, 'requestId' | 'centreId'>) => `${task.requestId}:${task.centreId}`;

export default function TaskBoardPage() {
  const { t, i18n } = useTranslation();
  const { session } = useAuth();
  const [override, setOverride] = useState<{ lat: number; lng: number } | null>(null);
  const [locating, setLocating] = useState(false);
  const [locationNote, setLocationNote] = useState<string | null>(null);
  const { push } = useToast();

  const stored =
    session?.lat !== null && session?.lat !== undefined && session.lng !== null
      ? { lat: session.lat, lng: session.lng }
      : undefined;
  const location = override ?? stored;

  const { data, isPending, isError, error, refetch, isFetching } = useTasks(location);
  // Resolved once and shared by every card, for the verified badges.
  const orgsQuery = useOrgs();
  const orgs = useMemo(() => indexOrgs(orgsQuery.data?.orgs), [orgsQuery.data]);
  const createClaim = useCreateClaim();

  /*
   * How this volunteer's own claim attempts ended, by bundle.
   *
   * A settled attempt usually takes the bundle off the board - won, it is
   * theirs; lost, somebody else emptied it - and the 5-second poll would then
   * unmount the very card showing the answer. The volunteer would click Claim
   * and watch either the confirmation or the lost-race screen turn back into a
   * Claim button a second later. The outcome lives here, above the poll, so
   * the board can keep rendering that card until they leave the page.
   */
  const [settled, setSettled] = useState<Record<string, { task: Task; outcome: SettledOutcome }>>(
    {},
  );

  /**
   * One claim attempt. It deliberately returns the promise so the card can show
   * a spinner and then render the server's real answer - including a 409, which
   * the card turns into the lost-race screen.
   */
  const onClaim = useCallback(
    async (attempt: ClaimInput) => {
      const key = keyOf(attempt);
      const task = data?.tasks.find((t) => keyOf(t) === key);

      const scope = claimScope(session?.userId ?? 'anon', attempt.requestId, attempt.centreId);

      let result;
      try {
        result = await createClaim.mutateAsync(attempt);
      } catch (err) {
        // A lost race is a designed outcome, not a crash: record it, then let
        // the card render it too. Anything else is left to the card alone.
        if (task && err instanceof ApiError && err.isConflict) {
          // Settled, definitively: this key has had its answer and must not be
          // replayed at a different bundle.
          releaseClaimId(scope);
          setSettled((current) => ({
            ...current,
            [key]: { task, outcome: { kind: 'lost', error: err } },
          }));
        }
        throw err;
      }

      /*
       * The claim landed, so the key has served its purpose. Keeping it would
       * make a deliberate SECOND claim of the same bundle replay the first and
       * look like it silently did nothing.
       */
      releaseClaimId(scope);

      if (task) {
        setSettled((current) => {
          const next = {
            ...current,
            [key]: {
              task,
              outcome: { kind: 'claimed' as const, qty: result.claim.qty, replay: result.replay },
            },
          };
          // If this bundle was the alternative offered after a lost race, that
          // screen has served its purpose. Leaving it up next to the new
          // confirmation would read as a second, contradictory answer.
          for (const [lostKey, entry] of Object.entries(next)) {
            const nextBest =
              entry.outcome.kind === 'lost' ? entry.outcome.error.nextBest : undefined;
            if (nextBest && keyOf(nextBest) === key) delete next[lostKey];
          }
          return next;
        });
      }
      push(
        result.replay
          ? t('board.replayToast')
          : // `what` rather than `count`: i18next reserves `count` for
            // pluralisation, and this is already a counted phrase.
            t('board.claimedToast', {
              what: countOf(result.claim.qty, t('board.item'), i18n.language),
            }),
        'success',
      );
      return result;
    },
    [createClaim, data?.tasks, push, session?.userId, t, i18n.language],
  );

  /** Claiming the alternative offered after a lost race, with a fresh key. */
  const onClaimNextBest = useCallback(
    (task: Task) => {
      void onClaim({
        claimId: claimIdFor(claimScope(session?.userId ?? 'anon', task.requestId, task.centreId)),
        requestId: task.requestId,
        centreId: task.centreId,
        qty: Math.max(1, Math.min(task.suggestedQty, task.availableAtCentre, task.remaining)),
      }).catch(() => {
        // The card and the toast already report it; this keeps the rejection
        // from surfacing as an unhandled promise.
      });
    },
    [onClaim, session?.userId],
  );

  /*
   * What the board shows: the cards this volunteer has just claimed, which the
   * server has already dropped, then everything still claimable.
   *
   * Settled cards go FIRST. They are the result of the last thing the user
   * did, and sending the confirmation to the bottom of a long board means
   * clicking Claim and watching the answer scroll out of sight.
   */
  const visible = useMemo(() => {
    const tasks = data?.tasks ?? [];
    const live = new Set(tasks.map(keyOf));
    const gone = Object.entries(settled)
      .filter(([key]) => !live.has(key))
      .map(([, entry]) => ({
        task: entry.task,
        outcome: entry.outcome as SettledOutcome | undefined,
      }));
    return [
      ...gone,
      ...tasks.map((task) => ({
        task,
        // A bundle still on the board that this volunteer already lost: the
        // server let somebody else take part of it, not all of it.
        outcome: settled[keyOf(task)]?.outcome,
      })),
    ];
  }, [settled, data?.tasks]);

  const useMyLocation = () => {
    if (!navigator.geolocation) {
      setLocationNote(t('board.locationUnsupported'));
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setOverride({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        setLocationNote(t('board.locationShared'));
        setLocating(false);
      },
      () => {
        setLocationNote(t('board.locationRefused'));
        setLocating(false);
      },
      { timeout: 8_000 },
    );
  };

  /*
   * The board, in lanes. What this volunteer just did comes first (the answer
   * to their last click), then the critical bundles, then everything else in
   * the server's score order. Grouping never re-sorts within a lane.
   */
  const justNow = visible.filter((v) => v.outcome);
  const critical = visible.filter((v) => !v.outcome && v.task.urgency === 'CRITICAL');
  const others = visible.filter((v) => !v.outcome && v.task.urgency !== 'CRITICAL');

  /* Live figures for the header, all from the board the server sent. */
  const live = data?.tasks ?? [];
  const peopleWaiting = [
    ...new Map(live.map((task) => [task.requestId, task.peopleCount])).values(),
  ].reduce((sum, n) => sum + n, 0);
  const distances = live
    .map((task) => task.distanceKm)
    .filter((km): km is number => km !== undefined);
  const nearest = distances.length > 0 ? Math.min(...distances) : null;

  const lane = (
    items: typeof visible,
    offset: number,
    heading: { id: string; title: string; hint?: string; icon: typeof Flame; tone: string },
  ) =>
    items.length === 0 ? null : (
      <section aria-labelledby={heading.id} className="space-y-4">
        <div className="flex items-end justify-between gap-3">
          <div>
            <h2
              id={heading.id}
              className="inline-flex items-center gap-2 text-lg font-bold tracking-tight text-ink"
            >
              <span
                className={`flex h-7 w-7 items-center justify-center rounded-full ${heading.tone}`}
              >
                <heading.icon className="h-4 w-4" aria-hidden="true" />
              </span>
              {heading.title}
              <span className="rounded-full bg-surface-sunk px-2 py-0.5 text-xs font-bold tabular-nums text-ink-soft ring-1 ring-inset ring-line">
                {items.length}
              </span>
            </h2>
            {heading.hint ? <p className="mt-1 text-sm text-ink-soft">{heading.hint}</p> : null}
          </div>
        </div>
        <ul className="grid gap-5 md:grid-cols-2 2xl:grid-cols-3">
          {items.map(({ task, outcome }, index) => (
            <Reveal as="li" key={keyOf(task)} index={offset + index} className="min-w-0">
              <TaskCard
                task={task}
                onClaim={onClaim}
                generateClaimId={() =>
                  claimIdFor(claimScope(session?.userId ?? 'anon', task.requestId, task.centreId))
                }
                onClaimNextBest={onClaimNextBest}
                orgs={orgs}
                {...(outcome ? { settled: outcome } : {})}
              />
            </Reveal>
          ))}
        </ul>
      </section>
    );

  return (
    <div className="space-y-8">
      <HeroHeader
        eyebrow={t('board.eyebrow')}
        title={t('board.title')}
        lead={t('board.subtitle')}
        objectPosition="80% 62%"
        actions={
          <>
            <Button
              variant="secondary"
              onClick={useMyLocation}
              busy={locating}
              busyLabel={t('board.locating')}
            >
              <MapPin className="h-4 w-4" aria-hidden="true" />
              {t('board.useMyLocation')}
            </Button>
            <Button
              variant="secondary"
              onClick={() => void refetch()}
              aria-label={t('board.refresh')}
              title={t('board.refresh')}
            >
              <RefreshCw
                className={`h-4 w-4 ${isFetching ? 'animate-spin motion-reduce:animate-none' : ''}`}
                aria-hidden="true"
              />
            </Button>
          </>
        }
      >
        {data ? (
          <HeroStats>
            <HeroStat icon={Package} label={t('board.stats.open')} value={live.length} />
            <HeroStat
              icon={Flame}
              label={t('board.stats.critical')}
              value={live.filter((task) => task.urgency === 'CRITICAL').length}
              tone="text-amber"
            />
            <HeroStat icon={Users} label={t('board.stats.people')} value={peopleWaiting} />
            <HeroStat
              icon={Navigation}
              label={t('board.stats.nearest')}
              value={nearest === null ? '—' : t('board.stats.km', { km: nearest.toFixed(1) })}
            />
          </HeroStats>
        ) : null}
      </HeroHeader>

      {locationNote || !location ? (
        <div className="flex flex-wrap items-center gap-3">
          {locationNote ? (
            <p className="inline-flex items-center gap-2 rounded-full bg-accent-blue/10 px-3 py-1.5 text-xs font-semibold text-accent-blue">
              <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
              {locationNote}
            </p>
          ) : null}
          {!location ? (
            <p className="flex items-start gap-2 rounded-control border border-line bg-surface px-4 py-3 text-xs leading-relaxed text-ink-soft">
              <Navigation
                className="mt-px h-3.5 w-3.5 shrink-0 text-accent-blue"
                aria-hidden="true"
              />
              {t('board.noLocation')}
            </p>
          ) : null}
        </div>
      ) : null}

      {isPending ? (
        <SkeletonList count={3} label={t('board.loading')} />
      ) : isError ? (
        <ErrorText error={error} onRetry={() => void refetch()} />
      ) : visible.length === 0 ? (
        <EmptyState icon={PartyPopper} title={t('board.emptyTitle')} art="sled">
          {t('board.emptyBody')}
        </EmptyState>
      ) : (
        <div className="space-y-10">
          {lane(justNow, 0, {
            id: 'lane-now',
            title: t('board.laneNow'),
            icon: CheckCircle2,
            tone: 'bg-pine-soft text-pine',
          })}
          {lane(critical, justNow.length, {
            id: 'lane-critical',
            title: t('board.laneCritical'),
            hint: t('board.laneCriticalHint'),
            icon: Flame,
            tone: 'bg-urgency-critical/10 text-urgency-critical',
          })}
          {lane(others, justNow.length + critical.length, {
            id: 'lane-more',
            title:
              critical.length > 0 || justNow.length > 0 ? t('board.laneMore') : t('board.laneAll'),
            icon: Package,
            tone: 'bg-ice text-accent-blue',
          })}
        </div>
      )}
    </div>
  );
}
