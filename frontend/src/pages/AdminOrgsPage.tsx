/**
 * Admin: every centre and shelter, with the verify toggle.
 *
 * Proof Lab fixtures are not real organisations to vet; VerifyOrgsList drops them.
 */

import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useOrgs } from '../hooks/useApi.js';
import { PageHeader } from '../components/PageHeader.jsx';
import { SkeletonRows } from '../components/Skeleton.jsx';
import { VerifyOrgsList } from '../components/VerifyOrgsList.jsx';
import { DataBlock } from '../components/ui/DataBlock.jsx';

export default function AdminOrgsPage() {
  const { t } = useTranslation();
  const query = useOrgs();
  const orgs = useMemo(() => (query.data?.orgs ?? []).filter((o) => o.lab !== true), [query.data]);

  const centres = orgs.filter((o) => o.type === 'centre');
  const shelters = orgs.filter((o) => o.type === 'shelter');
  const verified = orgs.filter((o) => o.verified).length;

  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow={t('adminOrgs.eyebrow')}
        title={t('adminOrgs.title')}
        lead={t('adminOrgs.lead')}
      >
        {query.data ? (
          <dl className="flex flex-wrap gap-x-10 gap-y-3">
            <div>
              <dt className="wr-eyebrow text-ink-faint">{t('adminOrgs.centresLabel')}</dt>
              <dd className="wr-figure mt-1 text-3xl text-ink">{centres.length}</dd>
            </div>
            <div>
              <dt className="wr-eyebrow text-ink-faint">{t('adminOrgs.sheltersLabel')}</dt>
              <dd className="wr-figure mt-1 text-3xl text-ink">{shelters.length}</dd>
            </div>
            <div>
              <dt className="wr-eyebrow text-pine">{t('adminOrgs.verifiedLabel')}</dt>
              <dd className="wr-figure mt-1 text-3xl text-pine">
                {verified}
                <span className="text-lg text-ink-faint"> / {orgs.length}</span>
              </dd>
            </div>
          </dl>
        ) : null}
      </PageHeader>

      <DataBlock state={query} skeleton={<SkeletonRows rows={6} label={t('dash.loadingOrgs')} />}>
        <VerifyOrgsList orgs={orgs} />
      </DataBlock>
    </div>
  );
}
