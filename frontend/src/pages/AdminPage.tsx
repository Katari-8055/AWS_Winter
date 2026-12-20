/**
 * The admin overview (Phase 11): the state of the network at a glance.
 *
 * Desktop-first. It opens on the night-time village with the live status of
 * the system, then an IMPACT block that is deliberately not four identical
 * tiles: the figure that matters most (people helped) leads in a dark card,
 * items delivered carries its own last-12-hours line, open critical requests
 * are listed by name, and the double-booking guard gets a panel of its own.
 * Then the map and the activity feed, then the worst shortages.
 *
 * Every figure on this page came back from the API. Nothing is estimated or
 * back-filled. Proof Lab rows (lab=true) are kept out of every figure, pin and
 * list here (AGENTS.md rule 13).
 */

import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  CloudSnow,
  FlaskConical,
  HeartHandshake,
  Inbox,
  Map as MapIcon,
  PackageCheck,
  RefreshCw,
  ShieldCheck,
  Truck,
  Users,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import type { ClaimStatus } from '../api/types.js';
import { useActivity, useClaims, useOrgs, useRequests, useStats } from '../hooks/useApi.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { useCatalogNames } from '../hooks/useCatalogNames.js';
import { EmptyState } from '../components/EmptyState.jsx';
import { Skeleton, SkeletonRows, SkeletonStats } from '../components/Skeleton.jsx';
import { Button } from '../components/Button.jsx';
import { OrgMap } from '../components/OrgMap.jsx';
import { ShortagesTable } from '../components/ShortagesTable.jsx';
import { HeroHeader, HeroStat, HeroStats } from '../components/HeroHeader.jsx';
import { ActivityTimeline } from '../components/ActivityTimeline.jsx';
import { SectionTitle } from '../components/PageHeader.jsx';
import { OrgName } from '../components/VerifiedBadge.jsx';
import { Card, CardHeader } from '../components/ui/Card.jsx';
import { DataBlock } from '../components/ui/DataBlock.jsx';
import { MetricHero, MetricTile } from '../components/ui/Metric.jsx';
import { Reveal } from '../components/ui/Reveal.jsx';
import { Sparkline, StackedBar } from '../components/ui/Viz.jsx';
import { matches, useSearchable } from '../components/SearchProvider.jsx';
import { indexOrgs } from '../lib/orgs.js';
import { hourlyClaimActivity, isFlat } from '../lib/trend.js';

/** Claims drawn on the map: promised, not yet handed over. */
const IN_MOTION: ClaimStatus[] = ['CLAIMED', 'PICKED_UP', 'IN_TRANSIT'];

/** How many shortages the overview shows; the rest are on the Requests page. */
const SHORTAGE_PREVIEW = 5;

/** How many open critical requests the alert panel names. */
const CRITICAL_PREVIEW = 3;

/** Which greeting the clock calls for. */
function greetingKeyOf(hour: number): string {
  if (hour < 12) return 'dash.greetingMorning';
  if (hour < 17) return 'dash.greetingAfternoon';
  return 'dash.greetingEvening';
}

export default function AdminPage() {
  const stats = useStats();
  const activity = useActivity(25);
  const orgsQuery = useOrgs();
  const requests = useRequests();
  const claims = useClaims();
  const { session } = useAuth();
  const catalog = useCatalogNames();

  const { t } = useTranslation();
  const term = useSearchable(t('dash.searchPlaceholder'));

  const orgs = useMemo(() => orgsQuery.data?.orgs ?? [], [orgsQuery.data]);
  const orgIndex = useMemo(() => indexOrgs(orgs), [orgs]);

  const shelterOfRequest = useMemo(() => {
    const map = new Map(
      (requests.data?.requests ?? []).map((r) => [r.reqId, r.shelterId] as const),
    );
    return (reqId: string) => map.get(reqId);
  }, [requests.data]);

  const inMotion = useMemo(
    () => (claims.data?.claims ?? []).filter((c) => IN_MOTION.includes(c.status) && c.lab !== true),
    [claims.data],
  );

  /* Confirmations per hour over the last 12, from claim timestamps (lib/trend). */
  const trend = useMemo(
    () => hourlyClaimActivity(claims.data?.claims ?? [], { now: Date.now(), hours: 12 }),
    [claims.data],
  );

  /* The open critical requests, by name, worst-covered first. */
  const critical = useMemo(
    () =>
      (requests.data?.requests ?? [])
        .filter(
          (r) => r.urgency === 'CRITICAL' && r.lab !== true && !r.cancelledAt && r.remaining > 0,
        )
        .sort((a, b) => b.remaining / b.qtyNeeded - a.remaining / a.qtyNeeded),
    [requests.data],
  );

  /* Search filters rows already on the page; it calls no endpoint. */
  const shortageRows = useMemo(
    () =>
      (requests.data?.requests ?? []).filter((r) =>
        matches(term, orgIndex.nameOf(r.shelterId, r.shelterId), r.itemId, r.urgency),
      ),
    [requests.data, term, orgIndex],
  );

  const activityRows = useMemo(
    () => (activity.data?.activity ?? []).filter((row) => matches(term, row.text, row.type)),
    [activity.data, term],
  );

  const greeting = t(greetingKeyOf(new Date().getHours()), {
    name: session?.name ?? t('roles.admin'),
  });

  return (
    <div className="space-y-10">
      {/* ------------------------------------------------------------ hero */}
      <HeroHeader
        eyebrow={t('admin.eyebrow')}
        title={greeting}
        lead={t('admin.lead')}
        objectPosition="70% 58%"
        actions={
          <Link to="/proof-lab" className="inline-flex">
            <Button>
              <FlaskConical className="h-4 w-4" aria-hidden="true" />
              {t('dash.openProofLab')}
            </Button>
          </Link>
        }
      >
        {stats.data ? (
          <HeroStats>
            <HeroStat
              icon={CloudSnow}
              label={t('admin.statusWeather')}
              value={t(`dash.weather.${stats.data.weatherMode}`)}
            />
            <HeroStat
              icon={Truck}
              label={t('admin.tiles.activeVolunteers')}
              value={inMotion.length}
              tone="text-amber"
            />
            <HeroStat
              icon={Inbox}
              label={t('admin.tiles.openRequests')}
              value={stats.data.openRequests}
            />
            <HeroStat
              icon={RefreshCw}
              label={t('admin.statusUpdated')}
              value={new Date(stats.data.generatedAt).toLocaleTimeString(undefined, {
                hour: '2-digit',
                minute: '2-digit',
              })}
            />
          </HeroStats>
        ) : null}
      </HeroHeader>

      {/* ---------------------------------------------------------- impact */}
      <section aria-labelledby="impact-title" className="space-y-4">
        <SectionTitle
          id="impact-title"
          title={t('admin.impactTitle')}
          hint={t('admin.impactHint')}
        />
        <DataBlock state={stats} skeleton={<SkeletonStats label={t('dash.loadingFigures')} />}>
          {stats.data ? (
            <div className="grid gap-4 lg:grid-cols-12">
              <Reveal className="lg:col-span-5 lg:row-span-2">
                <MetricHero
                  className="h-full"
                  icon={Users}
                  eyebrow={t('admin.tiles.peopleHelped')}
                  value={stats.data.peopleHelped}
                  caption={t('admin.tiles.peopleHelpedHint')}
                  footer={
                    <p className="flex items-center gap-2 text-sm text-white/80">
                      <HeartHandshake className="h-4 w-4 text-amber" aria-hidden="true" />
                      {t('admin.heroFooter', { count: stats.data.itemsDelivered })}
                    </p>
                  }
                />
              </Reveal>

              <Reveal index={1} className="lg:col-span-7">
                <MetricTile
                  icon={PackageCheck}
                  tone="green"
                  label={t('admin.tiles.itemsDelivered')}
                  value={stats.data.itemsDelivered}
                  hint={t('admin.tiles.itemsDeliveredHint')}
                  aside={
                    isFlat(trend) ? (
                      <p className="max-w-[10rem] text-right text-xs text-ink-faint">
                        {t('admin.trendEmpty')}
                      </p>
                    ) : (
                      <div className="text-right">
                        <Sparkline
                          points={trend.map((b) => b.confirmed + b.claimed)}
                          width={200}
                          height={56}
                          stroke="var(--color-pine)"
                          fill="rgb(125 211 166 / 0.14)"
                          label={t('admin.trendAria', {
                            claimed: trend.reduce((n, b) => n + b.claimed, 0),
                            confirmed: trend.reduce((n, b) => n + b.confirmed, 0),
                          })}
                        />
                        <p className="mt-1 text-[11px] text-ink-faint">{t('admin.trendLabel')}</p>
                      </div>
                    )
                  }
                />
              </Reveal>

              {/* Open critical, by name. */}
              <Reveal index={2} className="lg:col-span-4">
                <section className="relative h-full overflow-hidden rounded-card border border-urgency-critical/25 bg-surface p-5 shadow-card">
                  <div className="flex items-start justify-between gap-3">
                    <h3 className="wr-eyebrow inline-flex items-center gap-1.5 text-urgency-critical">
                      <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                      {t('admin.tiles.openCritical')}
                    </h3>
                    <span className="wr-figure text-4xl text-urgency-critical">
                      {stats.data.openCritical}
                    </span>
                  </div>
                  {critical.length === 0 ? (
                    <p className="mt-4 text-sm text-ink-soft">{t('admin.criticalNone')}</p>
                  ) : (
                    <ul className="mt-3 space-y-3">
                      {critical.slice(0, CRITICAL_PREVIEW).map((r) => {
                        const got = r.qtyNeeded - r.remaining;
                        return (
                          <li key={r.reqId}>
                            <Link
                              to={`/shelter/requests/${r.reqId}`}
                              className="group block rounded-control p-2 -mx-2 transition hover:bg-urgency-critical/[0.04] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-blue"
                            >
                              <span className="flex items-baseline justify-between gap-2 text-sm">
                                <span className="min-w-0 truncate font-semibold text-ink">
                                  <OrgName
                                    name={orgIndex.nameOf(r.shelterId, r.shelterId)}
                                    verified={orgIndex.isVerified(r.shelterId)}
                                  />
                                </span>
                                <span className="shrink-0 text-xs tabular-nums text-ink-soft">
                                  {t('admin.shortOf', {
                                    remaining: r.remaining,
                                    item: catalog.lower(r.itemId),
                                  })}
                                </span>
                              </span>
                              <StackedBar
                                className="mt-1.5"
                                height="h-1.5"
                                total={r.qtyNeeded}
                                label={t('admin.coveredAria', { got, needed: r.qtyNeeded })}
                                segments={[{ key: 'got', value: got, className: 'bg-amber' }]}
                              />
                            </Link>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                  <p className="mt-3 text-xs text-ink-faint">
                    {t('admin.tiles.openCriticalHint', { count: stats.data.openRequests })}
                  </p>
                </section>
              </Reveal>

              {/* The guarantee, as a panel. */}
              <Reveal index={3} className="lg:col-span-3">
                <section className="relative isolate h-full overflow-hidden rounded-card border border-line bg-surface p-5 text-white shadow-card">
                  <ShieldCheck
                    className="absolute -bottom-6 -right-6 -z-10 h-32 w-32 text-white/[0.07]"
                    aria-hidden="true"
                  />
                  <h3 className="wr-eyebrow inline-flex items-center gap-1.5 text-amber">
                    <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                    {t('admin.tiles.conflictsPrevented')}
                  </h3>
                  <p className="wr-figure mt-3 text-5xl">{stats.data.conflictsPrevented}</p>
                  <p className="mt-2 text-xs leading-relaxed text-white/70">
                    {t('admin.tiles.conflictsPreventedHint')}
                  </p>
                  <Link
                    to="/proof-lab"
                    className="mt-4 inline-flex min-h-[44px] items-center gap-1.5 text-sm font-semibold text-amber hover:underline"
                  >
                    {t('dash.openProofLab')}
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </Link>
                </section>
              </Reveal>
            </div>
          ) : null}
        </DataBlock>
      </section>

      {/* ------------------------------------------------- map and timeline */}
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.85fr)_minmax(0,1fr)]">
        <Reveal className="min-w-0">
          <Card flush className="h-full p-5">
            <CardHeader
              icon={
                <span className="flex h-9 w-9 items-center justify-center rounded-control bg-ice text-accent-blue">
                  <MapIcon className="h-[18px] w-[18px]" aria-hidden="true" />
                </span>
              }
              title={t('admin.whereNeed')}
              subtitle={t('dash.mapSubtitle')}
            />
            <div className="mt-5 overflow-hidden rounded-control ring-1 ring-line">
              <DataBlock state={orgsQuery} skeleton={<Skeleton className="h-80 w-full" />}>
                <OrgMap orgs={orgs} activeClaims={inMotion} shelterOfRequest={shelterOfRequest} />
              </DataBlock>
            </div>
          </Card>
        </Reveal>

        <Reveal index={1} className="min-w-0">
          <Card className="flex h-full flex-col p-5">
            <CardHeader
              icon={
                <span className="flex h-9 w-9 items-center justify-center rounded-control bg-pine-soft text-pine">
                  <Activity className="h-[18px] w-[18px]" aria-hidden="true" />
                </span>
              }
              title={t('admin.panelActivity')}
              subtitle={t('dash.activitySubtitle')}
            />
            <div className="mt-5 max-h-[28rem] flex-1 overflow-y-auto pr-1">
              <DataBlock
                state={activity}
                skeleton={<SkeletonRows rows={5} label={t('admin.loadingActivity')} />}
                isEmpty={activityRows.length === 0}
                empty={
                  <EmptyState
                    compact
                    icon={Activity}
                    title={term ? t('dash.noMatchTitle') : t('admin.activityEmptyTitle')}
                  >
                    {term ? t('dash.noMatchBody') : t('admin.activityEmptyBody')}
                  </EmptyState>
                }
              >
                <ActivityTimeline rows={activityRows} labLabel={t('dash.labTag')} />
              </DataBlock>
            </div>
          </Card>
        </Reveal>
      </div>

      {/* ------------------------------------------------------- shortages */}
      <section aria-labelledby="shortages-title" className="space-y-4">
        <SectionTitle
          id="shortages-title"
          title={t('admin.panelShortages')}
          hint={t('dash.shortagesTop')}
          action={
            <Link
              to="/shelter"
              className="inline-flex min-h-[44px] items-center gap-1.5 text-sm font-semibold text-accent-blue hover:underline"
            >
              {t('dash.seeAllRequests')}
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          }
        />
        <DataBlock
          state={requests}
          skeleton={<SkeletonRows rows={4} label={t('admin.loadingShortages')} />}
          isEmpty={Boolean(term) && shortageRows.length === 0}
          empty={
            <EmptyState icon={AlertTriangle} title={t('dash.noMatchTitle')}>
              {t('dash.noMatchBody')}
            </EmptyState>
          }
        >
          <ShortagesTable requests={shortageRows} orgs={orgIndex} limit={SHORTAGE_PREVIEW} />
        </DataBlock>
      </section>
    </div>
  );
}
