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
      <ul className="divide-y divide-line/70 rounded-control border border-line bg-surface">
        {rows.map((org) => (
          <li key={org.orgId} className="flex items-center gap-3 p-3">
            {org.type === 'centre' ? (
              <Building2 className="h-4 w-4 shrink-0 text-ink-soft" aria-hidden="true" />
            ) : (
              <Home className="h-4 w-4 shrink-0 text-ink-soft" aria-hidden="true" />
            )}
            <span className="min-w-0 flex-1">
              {/* Wraps rather than truncates: a half-shown name is no use to
                  somebody deciding whether to vouch for it. */}
              <span className="block font-semibold leading-snug text-ink">{org.name}</span>
              <span className="mt-1 flex flex-wrap items-center gap-2 text-xs text-ink-soft">
                {org.type === 'centre' ? 'Donation centre' : 'Shelter'} · {org.area}
                {org.verified ? <VerifiedBadge /> : null}
              </span>
            </span>

            <Button
              className="shrink-0"
              variant={org.verified ? 'ghost' : 'primary'}
              busy={pendingId === org.orgId && verify.isPending}
              busyLabel="Saving…"
              onClick={() => {
                setPendingId(org.orgId);
                verify.mutate({ orgId: org.orgId, verified: !org.verified });
              }}
            >
              <BadgeCheck className="h-4 w-4" aria-hidden="true" />
              <span className="hidden sm:inline">
                {org.verified ? 'Remove verification' : 'Verify'}
              </span>
              <span className="sm:hidden">{org.verified ? 'Remove' : 'Verify'}</span>
            </Button>
          </li>
        ))}
      </ul>

      {verify.isError ? <ErrorText error={verify.error} /> : null}
    </div>
  );
}
