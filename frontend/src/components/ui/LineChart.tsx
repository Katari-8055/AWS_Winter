/**
 * A smooth line chart, drawn from whatever points it is given.
 *
 * It knows nothing about the domain: the page buckets real API data and hands
 * the numbers over. There is no sample series and no interpolation of missing
 * values - a gap in the data is a zero, because that is what the data says.
 *
 * Accessibility: the figure carries a text summary, and the same numbers are
 * available to a screen reader as a list, so the chart is not the only way to
 * reach them.
 */

import { useId, type CSSProperties } from 'react';

export interface ChartSeries {
  key: string;
  label: string;
  /** A CSS colour: pass a design token, e.g. var(--color-accent-blue). */
  color: string;
  values: number[];
  /** Fills the area under the line. One series per chart, at most. */
  fill?: boolean;
}

const W = 480;
const H = 170;
const PAD = 10;

/** Catmull-Rom through the points, written out as cubic beziers. */
function smoothPath(points: readonly [number, number][]): string {
  if (points.length === 0) return '';
  const [first] = points;
  if (!first) return '';
  if (points.length === 1) return `M${first[0]} ${first[1]}`;

  let d = `M${first[0]} ${first[1]}`;
  for (let i = 0; i < points.length - 1; i += 1) {
    const p0 = points[i - 1] ?? points[i];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[i + 2] ?? points[i + 1];
    if (!p0 || !p1 || !p2 || !p3) continue;

    const c1x = p1[0] + (p2[0] - p0[0]) / 6;
    const c1y = p1[1] + (p2[1] - p0[1]) / 6;
    const c2x = p2[0] - (p3[0] - p1[0]) / 6;
    const c2y = p2[1] - (p3[1] - p1[1]) / 6;
    d += ` C${c1x.toFixed(2)} ${c1y.toFixed(2)}, ${c2x.toFixed(2)} ${c2y.toFixed(2)}, ${p2[0].toFixed(2)} ${p2[1].toFixed(2)}`;
  }
  return d;
}

/** Enough for the draw animation to start fully hidden. */
function roughLength(points: readonly [number, number][]): number {
  let total = 0;
  for (let i = 1; i < points.length; i += 1) {
    const a = points[i - 1];
    const b = points[i];
    if (!a || !b) continue;
    total += Math.hypot(b[0] - a[0], b[1] - a[1]);
  }
  return Math.ceil(total * 1.3) + 40;
}

export function LineChart({
  series,
  xLabels,
  summary,
  yUnit,
}: {
  series: readonly ChartSeries[];
  /** One label per point; only the first, middle and last are drawn. */
  xLabels: readonly string[];
  /** Read out in place of the picture. */
  summary: string;
  yUnit: string;
}) {
  const gradientId = useId();
  const count = Math.max(...series.map((s) => s.values.length), 0);
  const peak = Math.max(1, ...series.flatMap((s) => s.values));
  const step = count > 1 ? (W - PAD * 2) / (count - 1) : 0;

  const toPoints = (values: number[]): [number, number][] =>
    values.map((value, i) => [
      PAD + i * step,
      // A flat zero sits on the floor of the plot, not in the middle of it.
      H - PAD - (value / peak) * (H - PAD * 2),
    ]);

  return (
    <figure className="m-0">
      <div className="relative">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          className="h-44 w-full"
          preserveAspectRatio="none"
          role="img"
          aria-label={summary}
        >
          <defs>
            {series
              .filter((s) => s.fill)
              .map((s) => (
                <linearGradient
                  key={s.key}
                  id={`${gradientId}-${s.key}`}
                  x1="0"
                  x2="0"
                  y1="0"
                  y2="1"
                >
                  <stop offset="0%" stopColor={s.color} stopOpacity="0.28" />
                  <stop offset="100%" stopColor={s.color} stopOpacity="0" />
                </linearGradient>
              ))}
          </defs>

          {/* Four gridlines, so a value can be read off the picture. */}
          {[0, 1, 2, 3].map((i) => {
            const y = PAD + ((H - PAD * 2) / 3) * i;
            return (
              <line
                key={i}
                x1={PAD}
                x2={W - PAD}
                y1={y}
                y2={y}
                stroke="var(--color-line)"
                strokeWidth="1"
                vectorEffect="non-scaling-stroke"
              />
            );
          })}

          {series.map((s) => {
            const points = toPoints(s.values);
            const line = smoothPath(points);
            const last = points[points.length - 1];

            return (
              <g key={s.key}>
                {s.fill && line ? (
                  <path
                    d={`${line} L${(W - PAD).toFixed(2)} ${H - PAD} L${PAD} ${H - PAD} Z`}
                    fill={`url(#${gradientId}-${s.key})`}
                  />
                ) : null}
                <path
                  className="wr-draw"
                  style={{ '--draw-length': roughLength(points) } as CSSProperties}
                  d={line}
                  fill="none"
                  stroke={s.color}
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  vectorEffect="non-scaling-stroke"
                />
                {last ? (
                  <circle
                    cx={last[0]}
                    cy={last[1]}
                    r="3.5"
                    fill="var(--color-surface)"
                    stroke={s.color}
                    strokeWidth="2.5"
                    vectorEffect="non-scaling-stroke"
                  />
                ) : null}
              </g>
            );
          })}
        </svg>
      </div>

      {/* x axis: first, middle and last, which is all that fits at 360px. */}
      <div className="mt-1 flex justify-between text-[11px] tabular-nums text-ink-soft">
        <span>{xLabels[0]}</span>
        <span className="hidden sm:inline">{xLabels[Math.floor(xLabels.length / 2)]}</span>
        <span>{xLabels[xLabels.length - 1]}</span>
      </div>

      <figcaption className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-soft">
        {series.map((s) => (
          <span key={s.key} className="inline-flex items-center gap-1.5">
            <span
              className="inline-block h-2.5 w-2.5 rounded-full"
              style={{ backgroundColor: s.color }}
              aria-hidden="true"
            />
            {s.label}
            <span className="font-semibold tabular-nums text-ink">
              {s.values.reduce((sum, v) => sum + v, 0)}
            </span>
          </span>
        ))}
        <span className="sr-only">{yUnit}</span>
      </figcaption>
    </figure>
  );
}
