/**
 * The admin dashboard: the whole picture on one screen.
 *
 * Desktop-first. KPI tiles, the map of who is where, what is still short, the
 * live feed, and the controls a presenter needs - verify an organisation,
 * force a cold snap, reset the demo.
 *
 * Proof Lab rows (lab=true) are kept out of every figure, pin and table here
 * (AGENTS.md rule 13). An admin sees them in the Proof Lab, where they belong.
 */

import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Activity,
  AlertTriangle,
  BadgeCheck,
  Map as MapIcon,
  RotateCcw,
  ShieldCheck,
  Snowflake,
  Users,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import {
  useActivity,
  useClaims,
  useOrgs,
  useRequests,
  useResetDemo,
  useStats,
} from '../hooks/useApi.js';
import { EmptyState } from '../components/EmptyState.jsx';
import { ErrorText } from '../components/ErrorText.jsx';
import { Skeleton, SkeletonRows } from '../components/Skeleton.jsx';
import { Button } from '../components/Button.jsx';
import { ConfirmDialog } from '../components/ConfirmDialog.jsx';
import { OrgMap } from '../components/OrgMap.jsx';
import { ShortagesTable } from '../components/ShortagesTable.jsx';
import { VerifyOrgsList } from '../components/VerifyOrgsList.jsx';
import { WeatherControl } from '../components/WeatherControl.jsx';
import { useToast } from '../components/ToastProvider.jsx';
import { indexOrgs } from '../lib/orgs.js';
import type { ClaimStatus } from '../api/types.js';

/** Claims drawn on the map: promised, not yet handed over. */
const IN_MOTION: ClaimStatus[] = ['CLAIMED', 'PICKED_UP', 'IN_TRANSIT'];

function Kpi({
  label,
  value,
  hint,
  icon: Icon,
}: {
  label: string;
  value: number | string;
  hint: string;
  icon: LucideIcon;
}) {
  return (
    <div className="rounded-xl border border-navy/10 bg-white p-5 shadow-sm">
      <div className="flex items-center gap-2 text-navy/60">
        <Icon className="h-4 w-4" aria-hidden="true" />
        <h2 className="text-sm font-medium">{label}</h2>
      </div>
      <p className="mt-2 text-3xl font-bold tabular-nums text-navy">{value}</p>
      <p className="mt-1 text-xs text-navy/50">{hint}</p>
    </div>
  );
}

function Panel({
  title,
  icon: Icon,
  children,
}: {
  title: string;
  icon: LucideIcon;
  children: React.ReactNode;
}) {
  return (
    <section className="space-y-3">
      <h2 className="flex items-center gap-2 text-base font-semibold text-navy">
        <Icon className="h-4 w-4 text-navy/60" aria-hidden="true" />
        {title}
      </h2>
      {children}
    </section>
  );
}

export default function AdminPage() {
  const stats = useStats();
  const activity = useActivity(25);
  const orgsQuery = useOrgs();
  const requests = useRequests();
  const claims = useClaims();
  const resetDemo = useResetDemo();
  const { push } = useToast();

  const [confirmingReset, setConfirmingReset] = useState(false);
  const { t } = useTranslation();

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

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-xl font-bold text-navy">{t('admin.title')}</h1>
        <p className="mt-1 text-sm text-navy/60">{t('admin.lead')}</p>
      </div>

      {/* ------------------------------------------------------------ KPIs */}
      {stats.isError ? (
        <ErrorText error={stats.error} onRetry={() => void stats.refetch()} />
      ) : stats.isPending ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-32 w-full" />
          ))}
        </div>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Kpi
              icon={Snowflake}
              label={t('admin.tiles.itemsDelivered')}
              value={stats.data.itemsDelivered}
              hint={t('admin.tiles.itemsDeliveredHint')}
            />
            <Kpi
              icon={Users}
              label={t('admin.tiles.peopleHelped')}
              value={stats.data.peopleHelped}
              hint={t('admin.tiles.peopleHelpedHint')}
            />
            <Kpi
              icon={AlertTriangle}
              label={t('admin.tiles.openCritical')}
              value={stats.data.openCritical}
              hint={t('admin.tiles.openCriticalHint', { count: stats.data.openRequests })}
            />
            <Kpi
              icon={ShieldCheck}
              label={t('admin.tiles.conflictsPrevented')}
              value={stats.data.conflictsPrevented}
              hint={t('admin.tiles.conflictsPreventedHint')}
            />
          </div>
          <p className="text-xs text-navy/50">
            {t('admin.weatherLine', {
              mode: stats.data.weatherMode,
              at: new Date(stats.data.generatedAt).toLocaleTimeString(),
            })}
          </p>
        </>
      )}

      {/* ------------------------------------------------------------- map */}
      <Panel title={t('admin.whereNeed')} icon={MapIcon}>
        {orgsQuery.isPending ? (
          <Skeleton className="h-80 w-full" />
        ) : orgsQuery.isError ? (
          <ErrorText error={orgsQuery.error} onRetry={() => void orgsQuery.refetch()} />
        ) : (
          <OrgMap orgs={orgs} activeClaims={inMotion} shelterOfRequest={shelterOfRequest} />
        )}
      </Panel>

      {/* ------------------------------------------------------- shortages */}
      <Panel title={t('admin.panelShortages')} icon={AlertTriangle}>
        {requests.isPending ? (
          <SkeletonRows rows={4} label={t('admin.loadingShortages')} />
        ) : requests.isError ? (
          <ErrorText error={requests.error} onRetry={() => void requests.refetch()} />
        ) : (
          <ShortagesTable requests={requests.data.requests} orgs={orgIndex} />
        )}
      </Panel>

      {/* -------------------------------------------------------- activity */}
      <Panel title={t('admin.panelActivity')} icon={Activity}>
        {activity.isPending ? (
          <SkeletonRows rows={5} label={t('admin.loadingActivity')} />
        ) : activity.isError ? (
          <ErrorText error={activity.error} onRetry={() => void activity.refetch()} />
        ) : activity.data.activity.length === 0 ? (
          <EmptyState icon={Activity} title={t('admin.activityEmptyTitle')}>
            {t('admin.activityEmptyBody')}
          </EmptyState>
        ) : (
          <ul className="divide-y divide-navy/5 overflow-hidden rounded-xl border border-navy/10 bg-white shadow-sm">
            {activity.data.activity.map((row) => (
              <li key={row.activityId} className="flex items-baseline gap-3 px-4 py-3 text-sm">
                <time dateTime={row.ts} className="w-20 shrink-0 tabular-nums text-navy/50">
                  {new Date(row.ts).toLocaleTimeString(undefined, {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </time>
                <span className="min-w-0 flex-1 text-navy">{row.text}</span>
                {row.lab ? (
                  <span className="shrink-0 rounded-full bg-navy/5 px-2 py-0.5 text-[11px] font-medium text-navy/50">
                    Proof Lab
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </Panel>

      {/* -------------------------------------------------------- controls */}
      <Panel title={t('admin.panelVerify')} icon={BadgeCheck}>
        {orgsQuery.isPending ? (
          <SkeletonRows rows={4} label="Loading organisations" />
        ) : orgsQuery.isError ? (
          <ErrorText error={orgsQuery.error} onRetry={() => void orgsQuery.refetch()} />
        ) : (
          <VerifyOrgsList orgs={orgs} />
        )}
      </Panel>

      <Panel title="Demo controls" icon={RotateCcw}>
        {areas.length > 0 ? <WeatherControl areas={areas} /> : null}

        <div className="rounded-xl border border-urgency-critical/20 bg-white p-4">
          <p className="text-sm font-semibold text-navy">Reset demo data</p>
          <p className="mt-1 text-xs text-navy/60">
            Puts every organisation, request, claim and stock row back to the seeded sample set.
            Deliveries in progress are discarded.
          </p>
          <div className="mt-3">
            <Button
              variant="danger"
              onClick={() => {
                setConfirmingReset(true);
              }}
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              Reset demo data
            </Button>
          </div>
          {resetDemo.isError ? <ErrorText className="mt-3" error={resetDemo.error} /> : null}
        </div>
      </Panel>

      <ConfirmDialog
        open={confirmingReset}
        title="Reset all demo data?"
        confirmLabel="Yes, reset everything"
        busy={resetDemo.isPending}
        onCancel={() => {
          setConfirmingReset(false);
        }}
        onConfirm={() => {
          resetDemo.mutate(undefined, {
            onSuccess: (res) => {
              setConfirmingReset(false);
              push(`Demo data reset. ${res.rows} rows rewritten.`, 'warning');
            },
          });
        }}
      >
        Every request, claim and stock level goes back to the seeded sample data, the Proof Lab
        included. Anything a volunteer is part-way through is lost.
      </ConfirmDialog>
    </div>
  );
}
