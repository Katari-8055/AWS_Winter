/**
 * The match score as a ring.
 *
 * The number is the server's (AGENTS.md rule 5: the board is scored server
 * side). Nothing is rounded, rescaled or re-derived here - the ring is only a
 * picture of a figure that arrived with the task.
 */

import type { CSSProperties } from 'react';

const SIZE = 52;
const STROKE = 4;
const RADIUS = (SIZE - STROKE) / 2;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

export function ScoreRing({
  score,
  max = 100,
  label,
  className = '',
}: {
  score: number;
  max?: number;
  /** What a screen reader hears instead of a bare number. */
  label: string;
  className?: string;
}) {
  const fraction = Math.max(0, Math.min(1, score / max));
  const drawn = CIRCUMFERENCE * fraction;

  return (
    <span
      className={`relative inline-flex shrink-0 items-center justify-center ${className}`}
      style={{ width: SIZE, height: SIZE }}
      role="img"
      aria-label={label}
    >
      <svg width={SIZE} height={SIZE} viewBox={`0 0 ${SIZE} ${SIZE}`} aria-hidden="true">
        <circle
          cx={SIZE / 2}
          cy={SIZE / 2}
          r={RADIUS}
          fill="rgb(11 31 51 / 0.62)"
          stroke="rgb(255 255 255 / 0.3)"
          strokeWidth={STROKE}
        />
        <circle
          className="wr-ring"
          style={{ '--ring-len': drawn } as CSSProperties}
          cx={SIZE / 2}
          cy={SIZE / 2}
          r={RADIUS}
          fill="none"
          stroke="var(--color-amber)"
          strokeWidth={STROKE}
          strokeLinecap="round"
          strokeDasharray={`${drawn} ${CIRCUMFERENCE}`}
          transform={`rotate(-90 ${SIZE / 2} ${SIZE / 2})`}
        />
      </svg>
      <span className="absolute text-sm font-extrabold tabular-nums text-white">{score}</span>
    </span>
  );
}
