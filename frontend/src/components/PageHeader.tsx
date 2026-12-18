/**
 * The title block every inner screen opens with: what this page is, one line
 * about it, and the single action it offers.
 */

import type { ReactNode } from 'react';

export function PageHeader({
  title,
  lead,
  action,
}: {
  title: string;
  lead?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="min-w-0">
        <h1 className="text-2xl font-extrabold tracking-tight text-ink">{title}</h1>
        {lead ? (
          <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-ink-soft">{lead}</p>
        ) : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}
