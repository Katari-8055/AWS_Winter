/**
 * A little falling snow, for the hero only.
 *
 * Fixed positions rather than Math.random: a re-render must not reshuffle the
 * sky, and a test should see the same markup twice. Pure CSS translation of a
 * handful of dots - no canvas, no timer, no layout work per frame.
 */

import type { CSSProperties } from 'react';

interface Flake {
  left: string;
  size: number;
  duration: number;
  delay: number;
  opacity: number;
}

const FLAKES: Flake[] = [
  { left: '6%', size: 5, duration: 11, delay: 0, opacity: 0.5 },
  { left: '14%', size: 3, duration: 14, delay: 2.5, opacity: 0.35 },
  { left: '23%', size: 6, duration: 9.5, delay: 1.2, opacity: 0.45 },
  { left: '31%', size: 4, duration: 13, delay: 4, opacity: 0.3 },
  { left: '44%', size: 3, duration: 10.5, delay: 0.8, opacity: 0.4 },
  { left: '52%', size: 5, duration: 15, delay: 3.2, opacity: 0.3 },
  { left: '63%', size: 4, duration: 12, delay: 1.8, opacity: 0.45 },
  { left: '71%', size: 6, duration: 10, delay: 5, opacity: 0.35 },
  { left: '82%', size: 3, duration: 13.5, delay: 2, opacity: 0.4 },
  { left: '91%', size: 5, duration: 11.5, delay: 3.8, opacity: 0.3 },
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
            } as CSSProperties
          }
        />
      ))}
    </div>
  );
}
