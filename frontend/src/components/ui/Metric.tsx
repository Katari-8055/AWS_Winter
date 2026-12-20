/**
 * Figures, in two compositions - so a dashboard does not read as four of the
 * same box.
 *
 *   MetricHero - the one figure a page leads with: the card surface, a large
 *                serif numeral, a sentence of meaning, and room for a picture
 *                of the figure (a sparkline, a ring) beside it.
 *   MetricTile - a supporting figure: compact, a coloured rule on its
 *                left edge naming its tone, an optional visual on the right.
 *
 * The value is whatever the API said. Nothing here computes or estimates it,
 * and there is no placeholder digit: a missing figure shows a skeleton
 * (DataBlock), never a zero.
 */

import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import type { Tone } from './tokens.js';
import { TONES } from './tokens.js';

export function MetricHero({
  eyebrow,
  value,
  unit,
  caption,
  icon: Icon,
  aside,
  footer,
  className = '',
}: {
  eyebrow: string;
  value: ReactNode;
  unit?: string;
  caption: ReactNode;
  icon?: LucideIcon;
  aside?: ReactNode;
  footer?: ReactNode;
  className?: string;
}) {
  return (
    <section
      className={`relative isolate flex flex-col overflow-hidden rounded-card border border-line bg-surface p-6 text-white shadow-card sm:p-7 ${className}`}
    >
      {/* The cabin's light, low in the corner. */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-20 -right-16 -z-10 h-56 w-56 rounded-full bg-amber/25 blur-3xl"
      />
      <p className="wr-eyebrow inline-flex items-center gap-2 text-amber">
        {Icon ? <Icon className="h-3.5 w-3.5" aria-hidden="true" /> : null}
        {eyebrow}
      </p>
      <div className="mt-4 flex flex-wrap items-end justify-between gap-5">
        <p className="min-w-0">
          <span className="wr-figure text-6xl sm:text-7xl">{value}</span>
          {unit ? <span className="ml-2 text-lg font-semibold text-white/70">{unit}</span> : null}
        </p>
        {aside ? <div className="shrink-0">{aside}</div> : null}
      </div>
      <p className="mt-3 max-w-md text-sm leading-relaxed text-white/75">{caption}</p>
      {footer ? <div className="mt-5 border-t border-white/10 pt-4">{footer}</div> : null}
    </section>
  );
}

const RULE: Record<Tone, string> = {
  blue: 'before:bg-accent-blue',
  green: 'before:bg-pine',
  orange: 'before:bg-accent-orange',
  red: 'before:bg-urgency-critical',
  purple: 'before:bg-accent-purple',
  amber: 'before:bg-amber',
  navy: 'before:bg-ink-faint',
};

export function MetricTile({
  label,
  value,
  hint,
  icon: Icon,
  tone = 'blue',
  aside,
  className = '',
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  icon: LucideIcon;
  tone?: Tone;
  aside?: ReactNode;
  className?: string;
}) {
  return (
    <section
      className={`relative flex h-full items-stretch gap-4 overflow-hidden rounded-card border border-line bg-surface p-5 pl-6 shadow-card before:absolute before:inset-y-4 before:left-0 before:w-1 before:rounded-r-full ${RULE[tone]} ${className}`}
    >
      <div className="min-w-0 flex-1">
        <h3 className={`wr-eyebrow inline-flex items-center gap-1.5 ${TONES[tone].text}`}>
          <Icon className="h-3.5 w-3.5" aria-hidden="true" />
          {label}
        </h3>
        <p className="wr-figure mt-3 text-4xl text-ink">{value}</p>
        {hint ? <p className="mt-2 text-xs leading-relaxed text-ink-soft">{hint}</p> : null}
      </div>
      {aside ? <div className="flex shrink-0 items-center">{aside}</div> : null}
    </section>
  );
}
