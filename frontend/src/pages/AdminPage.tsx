/**
 * The admin overview: the state of the network at a glance.
 *
 * Desktop-first. The four KPI figures, the map of who is where, the live
 * feed, and the worst five shortages. Everything else has its own page:
 * Stock, Deliveries, Requests, Organisations and Demo tools.
 *
 * Every figure on this page came back from the API. Nothing is estimated or
 * back-filled. Proof Lab rows (lab=true) are kept out of every figure, pin and
 * table here (AGENTS.md rule 13).
 */

import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  FlaskConical,
  Map as MapIcon,
  ShieldCheck,
  Snowflake,
  Users,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import type { ClaimStatus } from '../api/types.js';
import { useActivity, useClaims, useOrgs, useRequests, useStats } from '../hooks/useApi.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { EmptyState } from '../components/EmptyState.jsx';
import { Skeleton, SkeletonRows, SkeletonStats } from '../components/Skeleton.jsx';
import { Button } from '../components/Button.jsx';
import { OrgMap } from '../components/OrgMap.jsx';
import { ShortagesTable } from '../components/ShortagesTable.jsx';
import { HeroBanner } from '../components/HeroBanner.jsx';
import { ActivityTimeline } from '../components/ActivityTimeline.jsx';
import { Card, CardHeader } from '../components/ui/Card.jsx';
import { DataBlock } from '../components/ui/DataBlock.jsx';
import { IconBadge } from '../components/ui/IconBadge.jsx';
import { Reveal } from '../components/ui/Reveal.jsx';
import { StatCard } from '../components/ui/StatCard.jsx';
import { matches, useSearchable } from '../components/SearchProvider.jsx';
import { indexOrgs } from '../lib/orgs.js';

/** Claims drawn on the map: promised, not yet handed over. */
const IN_MOTION: ClaimStatus[] = ['CLAIMED', 'PICKED_UP', 'IN_TRANSIT'];

/** How many shortages the overview shows; the rest are on the Requests page. */
const SHORTAGE_PREVIEW = 5;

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

      {/* ------------------------------------------------- map and timeline */}
      <div className="grid gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <Reveal className="min-w-0">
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

        <Reveal index={1} className="min-w-0">
          <Card className="flex h-full flex-col p-5">
            <CardHeader
              icon={<IconBadge icon={Activity} tone="green" size="sm" />}
              title={t('admin.panelActivity')}
              subtitle={t('dash.activitySubtitle')}
            />
            <div className="mt-5 max-h-[26rem] flex-1 overflow-y-auto pr-1">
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
            subtitle={t('dash.shortagesTop')}
            action={
              <Link
                to="/shelter"
                className="inline-flex items-center gap-1.5 text-sm font-semibold text-accent-blue hover:underline"
              >
                {t('dash.seeAllRequests')}
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            }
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
              <ShortagesTable requests={shortageRows} orgs={orgIndex} limit={SHORTAGE_PREVIEW} />
            </DataBlock>
          </div>
        </Card>
      </Reveal>
    </div>
  );
}
