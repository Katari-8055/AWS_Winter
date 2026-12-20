/**
 * The base surface. Phase 11: not one box for everything any more - a card
 * says what kind of surface it is, and the purpose-built cards (TaskCard,
 * BinCard, RequestCard, MetricHero...) compose on top of it.
 *
 *   plain - the winter-blue card surface, hairline, soft shadow. The default.
 *   sunk  - recessed: a panel inside a page, a group of controls.
 *   dark  - midnight navy, for the one thing on a page that leads.
 *   ghost - dashed outline, for "nothing here yet" and drop targets.
 */

import type { ElementType, ReactNode } from 'react';

export type CardVariant = 'plain' | 'sunk' | 'dark' | 'ghost';

const VARIANT: Record<CardVariant, string> = {
  plain: 'border border-line bg-surface shadow-card',
  sunk: 'border border-line bg-surface-sunk',
  dark: 'bg-navy text-white ring-1 ring-inset ring-white/10 shadow-lift',
  ghost: 'border border-dashed border-line-strong bg-surface/60',
};

export interface CardProps {
  children: ReactNode;
  className?: string;
  /** `section`, `article`, `li`... whatever the surrounding markup needs. */
  as?: ElementType;
  variant?: CardVariant;
  /** Lifts slightly under the pointer. Off for a card nobody can act on. */
  interactive?: boolean;
  /** Clips the contents, for a card with an image, a wave or a map in it. */
  flush?: boolean;
  id?: string;
  'aria-labelledby'?: string;
}

export function Card({
  children,
  className = '',
  as: Tag = 'div',
  variant = 'plain',
  interactive = false,
  flush = false,
  ...rest
}: CardProps) {
  return (
    <Tag
      {...rest}
      className={[
        'relative rounded-card',
        VARIANT[variant],
        flush ? 'overflow-hidden' : '',
        interactive
          ? 'transition duration-200 hover:-translate-y-0.5 hover:border-line-strong hover:shadow-lift motion-reduce:hover:translate-y-0'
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
          <h2 id={id} className="text-[15px] font-bold leading-snug text-ink">
            {title}
          </h2>
          {subtitle ? (
            <p className="mt-0.5 text-sm leading-relaxed text-ink-soft">{subtitle}</p>
          ) : null}
        </div>
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}
