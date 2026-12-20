/**
 * Admin: the controls a presenter needs, kept off the overview so nobody
 * resets the demo by accident while reading the figures.
 */

import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ArrowRight, CloudSnow, FlaskConical, RotateCcw, TriangleAlert } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useOrgs, useResetDemo, useStats } from '../hooks/useApi.js';
import { Button } from '../components/Button.jsx';
import { ConfirmDialog } from '../components/ConfirmDialog.jsx';
import { ErrorText } from '../components/ErrorText.jsx';
import { PageHeader } from '../components/PageHeader.jsx';
import { Skeleton } from '../components/Skeleton.jsx';
import { WeatherControl } from '../components/WeatherControl.jsx';
import { useToast } from '../components/ToastProvider.jsx';
import { DataBlock } from '../components/ui/DataBlock.jsx';

export default function AdminToolsPage() {
  const { t } = useTranslation();
  const orgsQuery = useOrgs();
  const stats = useStats();
  const resetDemo = useResetDemo();
  const { push } = useToast();
  const [confirmingReset, setConfirmingReset] = useState(false);

  const areas = useMemo(
    () =>
      [
        ...new Set((orgsQuery.data?.orgs ?? []).filter((o) => o.lab !== true).map((o) => o.area)),
      ].sort(),
    [orgsQuery.data],
  );

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={t('adminTools.eyebrow')}
        title={t('adminTools.title')}
        lead={t('adminTools.lead')}
      />

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <section className="overflow-hidden rounded-card border border-line bg-surface shadow-card">
          <div className="flex items-center gap-3 border-b border-line bg-frost px-5 py-4">
            <span className="flex h-10 w-10 items-center justify-center rounded-control bg-ice text-accent-blue">
              <CloudSnow className="h-5 w-5" aria-hidden="true" />
            </span>
            {stats.data ? (
              <p className="text-sm text-ink-soft">
                {t('adminTools.weatherSubtitle', {
                  mode: t(`dash.weather.${stats.data.weatherMode}`),
                })}
              </p>
            ) : null}
          </div>
          <div className="p-5">
            <DataBlock state={orgsQuery} skeleton={<Skeleton className="h-48 w-full" />}>
              {areas.length > 0 ? <WeatherControl areas={areas} /> : null}
            </DataBlock>
          </div>
        </section>

        <div className="space-y-5">
          <Link
            to="/proof-lab"
            className="group relative isolate block overflow-hidden rounded-card bg-navy p-5 text-white shadow-card transition duration-200 hover:-translate-y-0.5 hover:shadow-lift focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber motion-reduce:hover:translate-y-0"
          >
            <FlaskConical
              className="absolute -bottom-5 -right-4 -z-10 h-28 w-28 text-white/[0.06]"
              aria-hidden="true"
            />
            <p className="wr-eyebrow text-amber">{t('adminTools.labEyebrow')}</p>
            <p className="wr-display mt-1 text-xl">{t('dash.openProofLab')}</p>
            <p className="mt-1 text-sm text-white/70">{t('adminTools.labBody')}</p>
            <span className="mt-3 inline-flex items-center gap-1.5 text-sm font-semibold text-amber">
              {t('adminTools.labGo')}
              <ArrowRight
                className="h-4 w-4 transition group-hover:translate-x-0.5"
                aria-hidden="true"
              />
            </span>
          </Link>

          <section className="rounded-card border-2 border-dashed border-accent-red/30 bg-surface p-5">
            <p className="wr-eyebrow inline-flex items-center gap-1.5 text-accent-red">
              <TriangleAlert className="h-3.5 w-3.5" aria-hidden="true" />
              {t('adminTools.dangerZone')}
            </p>
            <h2 className="mt-2 text-base font-bold text-ink">{t('dash.resetTitle')}</h2>
            <p className="mt-1 text-sm leading-relaxed text-ink-soft">{t('dash.resetBody')}</p>
            <div className="mt-4">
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
          </section>
        </div>
      </div>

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
              // The string's placeholder is {{rows}}; passing `count` left it blank.
              push(t('dash.resetToast', { rows: res.rows }), 'warning');
            },
          });
        }}
      >
        {t('dash.resetDialogBody')}
      </ConfirmDialog>
    </div>
  );
}
