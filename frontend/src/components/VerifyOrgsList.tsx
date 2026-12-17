/**
 * Verifying an organisation.
 *
 * A toggle, not a one-way button: an admin who verified the wrong row must be
 * able to take it back. Each row reports its own pending state so a slow
 * network cannot make the whole list look stuck.
 */

import { useState } from 'react';
import { BadgeCheck, Building2, Home } from 'lucide-react';
import { Button } from './Button.jsx';
import { ErrorText } from './ErrorText.jsx';
import { VerifiedBadge } from './VerifiedBadge.jsx';
import { useVerifyOrg } from '../hooks/useApi.js';
import type { Org } from '../api/types.js';

export function VerifyOrgsList({ orgs }: { orgs: readonly Org[] }) {
  const verify = useVerifyOrg();
  const [pendingId, setPendingId] = useState<string | null>(null);

  // Lab fixtures are not real organisations to vet.
  const rows = [...orgs]
    .filter((o) => o.lab !== true)
    .sort((a, b) => Number(a.verified) - Number(b.verified) || a.name.localeCompare(b.name));

  return (
    <div className="space-y-3">
      <ul className="divide-y divide-navy/5 rounded-xl border border-navy/10 bg-white">
        {rows.map((org) => (
          <li key={org.orgId} className="flex flex-wrap items-center gap-3 p-3">
            {org.type === 'centre' ? (
              <Building2 className="h-4 w-4 shrink-0 text-navy/60" aria-hidden="true" />
            ) : (
              <Home className="h-4 w-4 shrink-0 text-navy/60" aria-hidden="true" />
            )}
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium text-navy">{org.name}</span>
              <span className="block text-xs text-navy/60">
                {org.type === 'centre' ? 'Donation centre' : 'Shelter'} · {org.area}
              </span>
            </span>

            {org.verified ? <VerifiedBadge /> : null}

            <Button
              variant={org.verified ? 'ghost' : 'primary'}
              busy={pendingId === org.orgId && verify.isPending}
              busyLabel="Saving…"
              onClick={() => {
                setPendingId(org.orgId);
                verify.mutate({ orgId: org.orgId, verified: !org.verified });
              }}
            >
              <BadgeCheck className="h-4 w-4" aria-hidden="true" />
              {org.verified ? 'Remove verification' : 'Verify'}
            </Button>
          </li>
        ))}
      </ul>

      {verify.isError ? <ErrorText error={verify.error} /> : null}
    </div>
  );
}
