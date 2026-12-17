/**
 * The card. One border, one radius, one shadow, everywhere.
 *
 * Every panel in the app is this component, so a change of radius or shadow is
 * a change in one file rather than forty class strings.
 */

import type { ElementType, ReactNode } from 'react';

export interface CardProps {
  children: ReactNode;
  className?: string;
  /** `section`, `article`, `li`... whatever the surrounding markup needs. */
  as?: ElementType;
  /** Lifts slightly under the pointer. Off for a card nobody can act on. */
  interactive?: boolean;
  /** Clips the contents, for a card with a wave or a map in it. */
  flush?: boolean;
}

export function Card({
  children,
  className = '',
  as: Tag = 'div',
  interactive = false,
  flush = false,
}: CardProps) {
  return (
    <Tag
      className={[
        'relative rounded-card border border-line bg-surface shadow-card',
        flush ? 'overflow-hidden' : '',
        interactive
          ? 'transition duration-200 hover:-translate-y-0.5 hover:border-accent-blue/30 hover:shadow-lift motion-reduce:hover:translate-y-0'
          : '',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
    >
      {children}
    </Tag>
  );
}

/** A card's own heading row: title, optional subtitle, optional right-hand slot. */
export function CardHeader({
  title,
  subtitle,
  action,
  icon,
  id,
}: {
  title: string;
  subtitle?: string;
  action?: ReactNode;
  icon?: ReactNode;
  id?: string;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="flex min-w-0 items-start gap-3">
        {icon}
        <div className="min-w-0">
          <h2 id={id} className="text-base font-bold text-ink">
            {title}
          </h2>
          {subtitle ? <p className="mt-0.5 text-sm text-ink-soft">{subtitle}</p> : null}
        </div>
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}
