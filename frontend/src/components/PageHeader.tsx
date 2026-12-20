/**
 * The title block an inner screen opens with: a small eyebrow naming where
 * you are, the title in the display serif, one line about the page, and the
 * single action it offers (AGENTS.md: one main action per screen).
 *
 * `children` is an optional row under the lead - a set of figures, a filter -
 * so a page can open with context instead of an empty strip of whitespace.
 */

import type { ReactNode } from 'react';

export function PageHeader({
  title,
  lead,
  action,
  eyebrow,
  children,
}: {
  title: string;
  lead?: string;
  action?: ReactNode;
  eyebrow?: string;
  children?: ReactNode;
}) {
  return (
    <header className="border-b border-line pb-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          {eyebrow ? <p className="wr-eyebrow mb-2 text-accent-blue">{eyebrow}</p> : null}
          <h1 className="wr-display text-3xl leading-tight text-ink sm:text-[2.125rem]">{title}</h1>
          {lead ? (
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-ink-soft sm:text-[15px]">
              {lead}
            </p>
          ) : null}
        </div>
        {action ? <div className="shrink-0">{action}</div> : null}
      </div>
      {children ? <div className="mt-5">{children}</div> : null}
    </header>
  );
}

/** A section's heading inside a page: eyebrow-weight, with an optional action. */
export function SectionTitle({
  title,
  id,
  hint,
  action,
  className = '',
}: {
  title: string;
  id?: string;
  hint?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={`flex flex-wrap items-end justify-between gap-3 ${className}`}>
      <div className="min-w-0">
        <h2 id={id} className="text-lg font-bold tracking-tight text-ink">
          {title}
        </h2>
        {hint ? <p className="mt-0.5 text-sm text-ink-soft">{hint}</p> : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}
