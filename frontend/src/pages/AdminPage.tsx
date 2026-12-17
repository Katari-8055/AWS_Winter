/**
 * The admin dashboard: the whole picture on one screen.
 *
 * Desktop-first. A greeting with tonight's status, the four KPI figures, the
 * hourly shape of claims and confirmations, the map of who is where, the live
 * feed, what is still short, and the controls a presenter needs.
 *
 * Every figure on this page came back from the API. Nothing is estimated,
 * back-filled or illustrated: a quiet hour is a zero and an empty block says
 * so. Proof Lab rows (lab=true) are kept out of every figure, pin and table
 * here (AGENTS.md rule 13) - an admin sees them in the Proof Lab, where they
 * belong.
 */

import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Activity,
  AlertTriangle,
  BadgeCheck,
  Boxes,
  ClipboardList,
  FlaskConical,
  Inbox,
  LineChart as LineChartIcon,
  Map as MapIcon,
  RotateCcw,
  ShieldCheck,
  Snowflake,
  TrendingUp,
  Users,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import {
  useActivity,
  useClaims,
  useOrgs,
  useRequests,
  useResetDemo,
  useStats,
} from '../hooks/useApi.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { EmptyState } from '../components/EmptyState.jsx';
import { ErrorText } from '../components/ErrorText.jsx';
import { Skeleton, SkeletonRows, SkeletonStats } from '../components/Skeleton.jsx';
import { Button } from '../components/Button.jsx';
import { ConfirmDialog } from '../components/ConfirmDialog.jsx';
import { OrgMap } from '../components/OrgMap.jsx';
import { ShortagesTable } from '../components/ShortagesTable.jsx';
import { VerifyOrgsList } from '../components/VerifyOrgsList.jsx';
import { WeatherControl } from '../components/WeatherControl.jsx';
import { useToast } from '../components/ToastProvider.jsx';
import { HeroBanner, HeroStatus } from '../components/HeroBanner.jsx';
import { ActivityTimeline } from '../components/ActivityTimeline.jsx';
import { QuickActionTile } from '../components/QuickActionTile.jsx';
import { Card, CardHeader } from '../components/ui/Card.jsx';
import { DataBlock } from '../components/ui/DataBlock.jsx';
import { IconBadge } from '../components/ui/IconBadge.jsx';
import { LineChart } from '../components/ui/LineChart.jsx';
import { Reveal } from '../components/ui/Reveal.jsx';
import { StatCard } from '../components/ui/StatCard.jsx';
import { matches, useSearchable } from '../components/SearchProvider.jsx';
import { indexOrgs } from '../lib/orgs.js';
import { hourlyClaimActivity, isFlat } from '../lib/trend.js';
import type { ClaimStatus } from '../api/types.js';

/** Claims drawn on the map: promised, not yet handed over. */
const IN_MOTION: ClaimStatus[] = ['CLAIMED', 'PICKED_UP', 'IN_TRANSIT'];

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
  const resetDemo = useResetDemo();
  const { push } = useToast();
  const { session } = useAuth();

  const [confirmingReset, setConfirmingReset] = useState(false);
  const { t } = useTranslation();
  const term = useSearchable(t('dash.searchPlaceholder'));

  const orgs = useMemo(() => orgsQuery.data?.orgs ?? [], [orgsQuery.data]);
  const orgIndex = useMemo(() => indexOrgs(orgs), [orgs]);

  const areas = useMemo(
    () => [...new Set(orgs.filter((o) => o.lab !== true).map((o) => o.area))].sort(),
    [orgs],
  );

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

  /*
   * The chart. Bucketed from the claim timestamps the API already sends; see
   * lib/trend.ts. `now` is read once per render rather than per bucket so the
   * window cannot shift mid-calculation.
   */
  const buckets = useMemo(
    () => hourlyClaimActivity(claims.data?.claims ?? [], { now: Date.now(), hours: 12 }),
    [claims.data],
  );

  const hourLabel = (ms: number) =>
    new Date(ms).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });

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
    <div className="space-y-6">
      {/* ------------------------------------------------------------ hero */}
      <Reveal>
        <HeroBanner
          greeting={greeting}
          line={t('admin.lead')}
          action={
            <Link to="/proof-lab" className="inline-flex">
              <Button>
                <FlaskConical className="h-4 w-4" aria-hidden="true" />
                {t('dash.openProofLab')}
              </Button>
            </Link>
          }
          aside={
            stats.isPending || stats.isError ? undefined : (
              <HeroStatus
                title={t('dash.statusTitle')}
                rows={[
                  {
                    label: t('dash.statusWeather'),
                    value: t(`dash.weather.${stats.data.weatherMode}`),
                  },
                  {
                    label: t('dash.statusInMotion'),
                    value: String(inMotion.length),
                  },
                  {
                    label: t('dash.statusCritical'),
                    value: String(stats.data.openCritical),
                    ...(stats.data.openCritical > 0 ? { tone: 'alert' as const } : {}),
                  },
                  {
                    label: t('dash.statusUpdated'),
                    value: new Date(stats.data.generatedAt).toLocaleTimeString(undefined, {
                      hour: '2-digit',
                      minute: '2-digit',
                    }),
                  },
                ]}
              />
            )
          }
        />
      </Reveal>

      {/* ------------------------------------------------------------ KPIs */}
      <DataBlock state={stats} skeleton={<SkeletonStats label={t('dash.loadingFigures')} />}>
        {stats.data ? (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {[
              {
                icon: Snowflake,
                tone: 'green' as const,
                label: t('admin.tiles.itemsDelivered'),
                value: stats.data.itemsDelivered,
                hint: t('admin.tiles.itemsDeliveredHint'),
              },
              {
                icon: Users,
                tone: 'purple' as const,
                label: t('admin.tiles.peopleHelped'),
                value: stats.data.peopleHelped,
                hint: t('admin.tiles.peopleHelpedHint'),
              },
              {
                icon: AlertTriangle,
                tone: 'red' as const,
                label: t('admin.tiles.openCritical'),
                value: stats.data.openCritical,
                hint: t('admin.tiles.openCriticalHint', { count: stats.data.openRequests }),
              },
              {
                icon: ShieldCheck,
                tone: 'blue' as const,
                label: t('admin.tiles.conflictsPrevented'),
                value: stats.data.conflictsPrevented,
                hint: t('admin.tiles.conflictsPreventedHint'),
              },
            ].map((tile, i) => (
              <Reveal key={tile.label} index={i}>
                <StatCard
                  icon={tile.icon}
                  tone={tile.tone}
                  label={tile.label}
                  value={tile.value}
                  hint={tile.hint}
                />
              </Reveal>
            ))}
          </div>
        ) : null}
      </DataBlock>

      {/* -------------------------------------------- chart, map, timeline */}
      <div className="grid gap-5 lg:grid-cols-2 xl:grid-cols-3">
        <Reveal className="min-w-0">
          <Card className="flex h-full flex-col p-5">
            <CardHeader
              icon={<IconBadge icon={TrendingUp} tone="blue" size="sm" />}
              title={t('dash.trendTitle')}
              subtitle={t('dash.trendSubtitle')}
            />
            <div className="mt-5 flex flex-1 flex-col justify-center">
              <DataBlock
                state={claims}
                skeleton={<Skeleton className="h-44 w-full" />}
                isEmpty={isFlat(buckets)}
                empty={
                  <EmptyState icon={LineChartIcon} title={t('dash.trendEmptyTitle')}>
                    {t('dash.trendEmptyBody')}
                  </EmptyState>
                }
              >
                <LineChart
                  xLabels={buckets.map((b) => hourLabel(b.startMs))}
                  yUnit={t('dash.trendUnit')}
                  summary={t('dash.trendSummary', {
                    claimed: buckets.reduce((sum, b) => sum + b.claimed, 0),
                    confirmed: buckets.reduce((sum, b) => sum + b.confirmed, 0),
                  })}
                  series={[
                    {
                      key: 'claimed',
                      label: t('dash.trendClaimed'),
                      color: 'var(--color-accent-blue)',
                      values: buckets.map((b) => b.claimed),
                      fill: true,
                    },
                    {
                      key: 'confirmed',
                      label: t('dash.trendConfirmed'),
                      color: 'var(--color-accent-green)',
                      values: buckets.map((b) => b.confirmed),
                    },
                  ]}
                />
              </DataBlock>
            </div>
          </Card>
        </Reveal>

        <Reveal index={1} className="min-w-0">
          <Card flush className="h-full p-5">
            <CardHeader
              icon={<IconBadge icon={MapIcon} tone="purple" size="sm" />}
              title={t('admin.whereNeed')}
              subtitle={t('dash.mapSubtitle')}
            />
            <div className="mt-5">
              <DataBlock state={orgsQuery} skeleton={<Skeleton className="h-80 w-full" />}>
                <OrgMap orgs={orgs} activeClaims={inMotion} shelterOfRequest={shelterOfRequest} />
              </DataBlock>
            </div>
          </Card>
        </Reveal>

        <Reveal index={2} className="min-w-0 lg:col-span-2 xl:col-span-1">
          <Card className="flex h-full flex-col p-5">
            <CardHeader
              icon={<IconBadge icon={Activity} tone="green" size="sm" />}
              title={t('admin.panelActivity')}
              subtitle={t('dash.activitySubtitle')}
            />
            <div className="mt-5 max-h-[22rem] flex-1 overflow-y-auto pr-1">
              <DataBlock
                state={activity}
                skeleton={<SkeletonRows rows={5} label={t('admin.loadingActivity')} />}
                isEmpty={activityRows.length === 0}
                empty={
                  <EmptyState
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
      <Reveal>
        <Card className="p-5">
          <CardHeader
            icon={<IconBadge icon={AlertTriangle} tone="orange" size="sm" />}
            title={t('admin.panelShortages')}
            subtitle={t('dash.shortagesSubtitle')}
          />
          <div className="mt-5">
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
              <ShortagesTable requests={shortageRows} orgs={orgIndex} />
            </DataBlock>
          </div>
        </Card>
      </Reveal>

      {/* -------------------------------------------------------- controls */}
      <div className="grid gap-5 lg:grid-cols-2">
        <Reveal className="min-w-0">
          <Card className="h-full p-5">
            <CardHeader
              icon={<IconBadge icon={BadgeCheck} tone="blue" size="sm" />}
              title={t('admin.panelVerify')}
              subtitle={t('dash.verifySubtitle')}
            />
            <div className="mt-5">
              <DataBlock
                state={orgsQuery}
                skeleton={<SkeletonRows rows={4} label={t('dash.loadingOrgs')} />}
              >
                <VerifyOrgsList orgs={orgs} />
              </DataBlock>
            </div>
          </Card>
        </Reveal>

        <Reveal index={1} className="min-w-0">
          <Card className="h-full p-5">
            <CardHeader
              icon={<IconBadge icon={RotateCcw} tone="red" size="sm" />}
              title={t('dash.controlsTitle')}
              subtitle={t('dash.controlsSubtitle')}
            />

            <div className="mt-5 space-y-4">
              {areas.length > 0 ? <WeatherControl areas={areas} /> : null}

              <div className="rounded-control border border-accent-red/20 bg-accent-red/5 p-4">
                <p className="text-sm font-bold text-ink">{t('dash.resetTitle')}</p>
                <p className="mt-1 text-xs leading-relaxed text-ink-soft">{t('dash.resetBody')}</p>
                <div className="mt-3">
                  <Button
                    variant="danger"
                    onClick={() => {
                      setConfirmingReset(true);
                    }}
                  >
                    <RotateCcw className="h-4 w-4" aria-hidden="true" />
                    {t('dash.resetAction')}
                  </Button>
                </div>
                {resetDemo.isError ? <ErrorText className="mt-3" error={resetDemo.error} /> : null}
              </div>
            </div>
          </Card>
        </Reveal>
      </div>

      {/* ---------------------------------------------------- quick actions */}
      <section className="space-y-4">
        <h2 className="text-base font-bold text-ink">{t('dash.quickActions')}</h2>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {[
            {
              to: '/volunteer',
              icon: ClipboardList,
              tone: 'blue' as const,
              title: t('nav.taskBoard'),
              description: t('dash.tiles.taskBoard'),
            },
            {
              to: '/shelter',
              icon: Inbox,
              tone: 'purple' as const,
              title: t('nav.requests'),
              description: t('dash.tiles.requests'),
            },
            {
              to: '/centre',
              icon: Boxes,
              tone: 'green' as const,
              title: t('nav.stock'),
              description: t('dash.tiles.stock'),
            },
            {
              to: '/proof-lab',
              icon: FlaskConical,
              tone: 'orange' as const,
              title: t('nav.proofLab'),
              description: t('dash.tiles.proofLab'),
            },
          ].map((tile, i) => (
            <Reveal key={tile.to} index={i}>
              <QuickActionTile
                to={tile.to}
                icon={tile.icon}
                tone={tile.tone}
                title={tile.title}
                description={tile.description}
              />
            </Reveal>
          ))}
        </div>
      </section>

      {/* ----------------------------------------------------- the banner */}
      <Reveal>
        <section className="relative overflow-hidden rounded-card border border-line bg-gradient-to-r from-app-from to-surface p-6 sm:p-7">
          <div className="relative z-10 max-w-2xl">
            <p className="inline-flex items-center gap-2 rounded-full bg-accent-blue/10 px-3 py-1 text-xs font-bold uppercase tracking-wide text-accent-blue">
              <Snowflake className="h-3.5 w-3.5" aria-hidden="true" />
              {t('dash.bannerTag')}
            </p>
            <h2 className="mt-3 text-xl font-extrabold text-ink">{t('dash.bannerTitle')}</h2>
            <p className="mt-2 text-sm leading-relaxed text-ink-soft">{t('dash.bannerBody')}</p>
          </div>
        </section>
      </Reveal>

      <ConfirmDialog
        open={confirmingReset}
        title={t('dash.resetDialogTitle')}
        confirmLabel={t('dash.resetDialogConfirm')}
        busy={resetDemo.isPending}
        onCancel={() => {
          setConfirmingReset(false);
        }}
        onConfirm={() => {
          resetDemo.mutate(undefined, {
            onSuccess: (res) => {
              setConfirmingReset(false);
              push(t('dash.resetToast', { count: res.rows }), 'warning');
            },
          });
        }}
      >
        {t('dash.resetDialogBody')}
      </ConfirmDialog>
    </div>
  );
}
