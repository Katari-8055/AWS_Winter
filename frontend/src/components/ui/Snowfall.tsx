/**
 * A little falling snow, for the hero banner only.
 *
 * Fixed positions rather than Math.random: a re-render must not reshuffle the
 * sky, and a test should see the same markup twice. Twelve droplets of 3-5px,
 * each with its own delay, speed and sideways drift, so no two fall together.
 *
 * Pure CSS translation of a handful of dots - no canvas, no timer, no layout
 * work per frame - and `prefers-reduced-motion` removes it outright.
 */

import type { CSSProperties } from 'react';

interface Flake {
  left: string;
  size: number;
  /** Seconds. The brief asks for 8-12. */
  duration: number;
  delay: number;
  opacity: number;
  /** How far right it wanders on the way down. */
  drift: number;
}

const FLAKES: Flake[] = [
  { left: '4%', size: 4, duration: 11, delay: 0, opacity: 0.85, drift: 22 },
  { left: '12%', size: 3, duration: 9, delay: 2.4, opacity: 0.6, drift: 14 },
  { left: '21%', size: 5, duration: 12, delay: 1.1, opacity: 0.8, drift: 30 },
  { left: '29%', size: 3, duration: 8.5, delay: 4.2, opacity: 0.55, drift: 12 },
  { left: '38%', size: 4, duration: 10.5, delay: 0.7, opacity: 0.75, drift: 24 },
  { left: '46%', size: 3, duration: 12, delay: 3.1, opacity: 0.5, drift: 16 },
  { left: '55%', size: 5, duration: 9.5, delay: 1.9, opacity: 0.8, drift: 28 },
  { left: '63%', size: 4, duration: 11.5, delay: 5, opacity: 0.7, drift: 20 },
  { left: '71%', size: 3, duration: 8, delay: 2.8, opacity: 0.55, drift: 10 },
  { left: '79%', size: 5, duration: 10, delay: 0.4, opacity: 0.85, drift: 26 },
  { left: '87%', size: 4, duration: 11.8, delay: 3.6, opacity: 0.65, drift: 18 },
  { left: '94%', size: 3, duration: 9.2, delay: 1.5, opacity: 0.5, drift: 12 },
];

export function Snowfall({ className = '' }: { className?: string }) {
  return (
    <div
      className={`pointer-events-none absolute inset-0 overflow-hidden ${className}`}
      aria-hidden="true"
    >
      {FLAKES.map((flake) => (
        <span
          key={flake.left}
          className="wr-fall absolute top-0 rounded-full bg-white"
          style={
            {
              left: flake.left,
              width: `${flake.size}px`,
              height: `${flake.size}px`,
              opacity: flake.opacity,
              animationDuration: `${flake.duration}s`,
              animationDelay: `${flake.delay}s`,
              '--drift': `${flake.drift}px`,
              boxShadow: '0 0 6px rgb(255 255 255 / 0.55)',
            } as CSSProperties
          }
        />
      ))}
    </div>
  );
}
