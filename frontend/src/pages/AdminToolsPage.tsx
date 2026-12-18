/**
 * Admin: the controls a presenter needs, kept off the overview so nobody
 * resets the demo by accident while reading the figures.
 */

import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { RotateCcw } from 'lucide-react';
import { useOrgs, useResetDemo, useStats } from '../hooks/useApi.js';
import { Button } from '../components/Button.jsx';
import { ConfirmDialog } from '../components/ConfirmDialog.jsx';
import { ErrorText } from '../components/ErrorText.jsx';
import { PageHeader } from '../components/PageHeader.jsx';
import { Skeleton } from '../components/Skeleton.jsx';
import { WeatherControl } from '../components/WeatherControl.jsx';
import { useToast } from '../components/ToastProvider.jsx';
import { Card } from '../components/ui/Card.jsx';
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
      <PageHeader title={t('adminTools.title')} lead={t('adminTools.lead')} />

      <div className="grid gap-5 lg:grid-cols-2">
        <Card className="h-full p-5">
          <DataBlock state={orgsQuery} skeleton={<Skeleton className="h-48 w-full" />}>
            {areas.length > 0 ? <WeatherControl areas={areas} /> : null}
          </DataBlock>
          {stats.data ? (
            <p className="mt-4 text-xs text-ink-soft">
              {t('adminTools.weatherSubtitle', {
                mode: t(`dash.weather.${stats.data.weatherMode}`),
              })}
            </p>
          ) : null}
        </Card>

        <Card className="h-full p-5">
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
        </Card>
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
