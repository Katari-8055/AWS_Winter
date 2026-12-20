/**
 * Verifying an organisation.
 *
 * A toggle, not a one-way button: an admin who verified the wrong row must be
 * able to take it back. Each row reports its own pending state so a slow
 * network cannot make the whole list look stuck.
 */

import { useState } from 'react';
import { BadgeCheck, Building2, Home, MapPin, ShieldAlert } from 'lucide-react';
import { Button } from './Button.jsx';
import { ErrorText } from './ErrorText.jsx';
import { useVerifyOrg } from '../hooks/useApi.js';
import type { Org } from '../api/types.js';

export function VerifyOrgsList({ orgs }: { orgs: readonly Org[] }) {
  const verify = useVerifyOrg();
  const [pendingId, setPendingId] = useState<string | null>(null);

  // Lab fixtures are not real organisations to vet.
  const rows = [...orgs]
    .filter((o) => o.lab !== true)
    .sort((a, b) => Number(a.verified) - Number(b.verified) || a.name.localeCompare(b.name));

  const groups = [
    {
      type: 'centre' as const,
      title: 'Donation centres',
      icon: Building2,
      tone: 'bg-ice text-accent-blue',
    },
    {
      type: 'shelter' as const,
      title: 'Shelters',
      icon: Home,
      tone: 'bg-amber-soft text-amber-deep',
    },
  ];

  return (
    <div className="space-y-8">
      {groups.map((group) => {
        const list = rows.filter((o) => o.type === group.type);
        if (list.length === 0) return null;
        return (
          <section key={group.type} aria-labelledby={`orgs-${group.type}`} className="space-y-4">
            <h2
              id={`orgs-${group.type}`}
              className="inline-flex items-center gap-2 text-lg font-bold tracking-tight text-ink"
            >
              <span
                className={`flex h-7 w-7 items-center justify-center rounded-full ${group.tone}`}
              >
                <group.icon className="h-4 w-4" aria-hidden="true" />
              </span>
              {group.title}
              <span className="rounded-full bg-surface-sunk px-2 py-0.5 text-xs font-bold tabular-nums text-ink-soft ring-1 ring-inset ring-line">
                {list.length}
              </span>
            </h2>
            <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {list.map((org) => (
                <li key={org.orgId} className="min-w-0">
                  <article
                    className={`flex h-full flex-col rounded-card border bg-surface p-5 shadow-card transition duration-200 hover:shadow-lift ${
                      org.verified ? 'border-line' : 'border-amber/50'
                    }`}
                  >
                    <div className="flex items-start gap-3">
                      <span
                        className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-control ${group.tone}`}
                      >
                        <group.icon className="h-5 w-5" aria-hidden="true" />
                      </span>
                      {/* Wraps rather than truncates: a half-shown name is no use to
                          somebody deciding whether to vouch for it. */}
                      <div className="min-w-0 flex-1">
                        <h3 className="font-bold leading-snug text-ink">{org.name}</h3>
                        <p className="mt-1 inline-flex items-center gap-1 text-xs text-ink-soft">
                          <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                          {org.type === 'centre' ? 'Donation centre' : 'Shelter'} · {org.area}
                        </p>
                      </div>
                    </div>

                    <p
                      className={`mt-4 inline-flex items-center gap-1.5 self-start rounded-full px-2.5 py-1 text-xs font-bold ${
                        org.verified ? 'bg-pine-soft text-pine' : 'bg-amber-soft text-amber-deep'
                      }`}
                    >
                      {org.verified ? (
                        <BadgeCheck className="h-3.5 w-3.5" aria-hidden="true" />
                      ) : (
                        <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      {org.verified ? 'Verified' : 'Not verified yet'}
                    </p>

                    <div className="mt-auto pt-4">
                      <Button
                        className="w-full"
                        variant={org.verified ? 'secondary' : 'primary'}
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
                    </div>
                  </article>
                </li>
              ))}
            </ul>
          </section>
        );
      })}

      {verify.isError ? <ErrorText error={verify.error} /> : null}
    </div>
  );
}
