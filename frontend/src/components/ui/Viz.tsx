/**
 * Small data pictures, in plain SVG - no chart library in the bundle.
 *
 * Every one of them draws a figure it is given. None of them computes,
 * estimates or smooths it: what the API said is what is drawn. Each carries a
 * text equivalent (role="img" + aria-label, or role="meter"), so the picture
 * is never the only place a number lives.
 */

import type { CSSProperties, ReactNode } from 'react';

/* ------------------------------------------------------------------ ring */

export type RingTone = 'amber' | 'pine' | 'blue' | 'red' | 'white';

const RING_STROKE: Record<RingTone, string> = {
  amber: 'var(--color-amber)',
  pine: 'var(--color-pine)',
  blue: 'var(--color-accent-blue)',
  red: 'var(--color-urgency-critical)',
  white: '#ffffff',
};

/**
 * A fraction as a ring, with anything in the middle. Sweeps round to its
 * value on first paint (`wr-ring`), still under reduced motion.
 */
export function ProgressRing({
  value,
  max,
  size = 64,
  stroke = 6,
  tone = 'pine',
  onDark = false,
  label,
  children,
  className = '',
}: {
  value: number;
  max: number;
  size?: number;
  stroke?: number;
  tone?: RingTone;
  onDark?: boolean;
  /** What a screen reader hears instead of the picture. */
  label: string;
  children?: ReactNode;
  className?: string;
}) {
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const fraction = max > 0 ? Math.max(0, Math.min(1, value / max)) : 0;
  const drawn = circumference * fraction;
  const c = size / 2;

  return (
    <span
      role="img"
      aria-label={label}
      className={`relative inline-flex shrink-0 items-center justify-center ${className}`}
      style={{ width: size, height: size }}
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        <circle
          cx={c}
          cy={c}
          r={radius}
          fill="none"
          stroke={onDark ? 'rgb(255 255 255 / 0.16)' : 'var(--color-line)'}
          strokeWidth={stroke}
        />
        {drawn > 0 ? (
          <circle
            className="wr-ring"
            style={{ '--ring-len': drawn } as CSSProperties}
            cx={c}
            cy={c}
            r={radius}
            fill="none"
            stroke={RING_STROKE[tone]}
            strokeWidth={stroke}
            strokeLinecap="round"
            strokeDasharray={`${drawn} ${circumference}`}
            transform={`rotate(-90 ${c} ${c})`}
          />
        ) : null}
      </svg>
      {children ? (
        <span className="absolute inset-0 flex flex-col items-center justify-center leading-none">
          {children}
        </span>
      ) : null}
    </span>
  );
}

/* ------------------------------------------------------------- sparkline */

/**
 * A series as a soft line with an area under it. Equal spacing: it is for the
 * shape of a day, not for reading off a value - the values are printed beside
 * it by whoever uses it.
 */
export function Sparkline({
  points,
  width = 160,
  height = 44,
  stroke = 'var(--color-amber)',
  fill = 'rgb(245 165 36 / 0.16)',
  label,
  className = '',
}: {
  points: readonly number[];
  width?: number;
  height?: number;
  stroke?: string;
  fill?: string;
  label: string;
  className?: string;
}) {
  if (points.length < 2) return null;
  const max = Math.max(1, ...points);
  const step = width / (points.length - 1);
  const pad = 3;
  const y = (v: number) => pad + (height - pad * 2) * (1 - v / max);
  const line = points
    .map((v, i) => `${i === 0 ? 'M' : 'L'}${(i * step).toFixed(1)} ${y(v).toFixed(1)}`)
    .join(' ');
  const area = `${line} L${width} ${height} L0 ${height} Z`;
  const length = Math.ceil(width * 1.6);

  return (
    <svg
      role="img"
      aria-label={label}
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      className={`block max-w-full overflow-visible ${className}`}
    >
      <path d={area} fill={fill} />
      <path
        d={line}
        fill="none"
        stroke={stroke}
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
        className="wr-draw"
        style={{ '--draw-length': length } as CSSProperties}
      />
    </svg>
  );
}

/* ----------------------------------------------------------- stacked bar */

export interface BarSegment {
  key: string;
  value: number;
  /** Tailwind background class, e.g. 'bg-pine'. */
  className: string;
}

/**
 * Parts of a whole on one track: available / reserved, received / on the way.
 * A segment of zero takes no room. The track itself is the remainder.
 */
export function StackedBar({
  segments,
  total,
  label,
  height = 'h-2.5',
  trackClass = 'bg-line',
  className = '',
}: {
  segments: readonly BarSegment[];
  /** The whole. Defaults to the sum of the segments. */
  total?: number;
  label: string;
  height?: string;
  trackClass?: string;
  className?: string;
}) {
  const sum = segments.reduce((n, s) => n + Math.max(0, s.value), 0);
  const whole = Math.max(1, total ?? sum);
  return (
    <div
      role="img"
      aria-label={label}
      className={`flex w-full overflow-hidden rounded-full ${height} ${trackClass} ${className}`}
    >
      {segments.map((s) =>
        s.value > 0 ? (
          <span
            key={s.key}
            className={`wr-grow h-full ${s.className}`}
            style={{ width: `${(Math.min(s.value, whole) / whole) * 100}%` }}
          />
        ) : null,
      )}
    </div>
  );
}

/** One legend entry: a swatch, a name and a figure. */
export function LegendItem({
  swatch,
  label,
  value,
  className = '',
}: {
  swatch: string;
  label: ReactNode;
  value: ReactNode;
  className?: string;
}) {
  return (
    <div className={`flex items-center gap-1.5 ${className}`}>
      <span className={`h-2 w-2 shrink-0 rounded-full ${swatch}`} aria-hidden="true" />
      <dt className="text-ink-soft">{label}</dt>
      <dd className="font-semibold tabular-nums text-ink">{value}</dd>
    </div>
  );
}
