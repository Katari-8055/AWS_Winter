/**
 * Admin: every centre and shelter, with the verify toggle.
 *
 * Proof Lab fixtures are not real organisations to vet; VerifyOrgsList drops them.
 */

import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Building2, Home } from 'lucide-react';
import { useOrgs } from '../hooks/useApi.js';
import { PageHeader } from '../components/PageHeader.jsx';
import { SkeletonRows } from '../components/Skeleton.jsx';
import { VerifyOrgsList } from '../components/VerifyOrgsList.jsx';
import { Card } from '../components/ui/Card.jsx';
import { DataBlock } from '../components/ui/DataBlock.jsx';
import { MetaChip } from '../components/ui/MetaChip.jsx';

export default function AdminOrgsPage() {
  const { t } = useTranslation();
  const query = useOrgs();
  const orgs = useMemo(() => (query.data?.orgs ?? []).filter((o) => o.lab !== true), [query.data]);

  return (
    <div className="space-y-6">
      <PageHeader title={t('adminOrgs.title')} lead={t('adminOrgs.lead')} />

      <DataBlock state={query} skeleton={<SkeletonRows rows={6} label={t('dash.loadingOrgs')} />}>
        <Card className="max-w-3xl p-5">
          <div className="mb-4 flex flex-wrap gap-2">
            <MetaChip icon={Building2}>
              {t('adminOrgs.centres', { count: orgs.filter((o) => o.type === 'centre').length })}
            </MetaChip>
            <MetaChip icon={Home}>
              {t('adminOrgs.shelters', { count: orgs.filter((o) => o.type === 'shelter').length })}
            </MetaChip>
          </div>
          <VerifyOrgsList orgs={orgs} />
        </Card>
      </DataBlock>
    </div>
  );
}
