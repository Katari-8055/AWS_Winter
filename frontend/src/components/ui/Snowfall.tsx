/**
 * A little falling snow, behind content only.
 *
 * Fixed positions rather than Math.random: a re-render must not reshuffle the
 * sky, and a test should see the same markup twice. Each flake has its own
 * size, delay, speed, opacity and drift, so no two fall together.
 *
 * Two CSS layers per flake: the outer span falls (and drifts right, the way
 * snow does in still air), the inner one sways side to side on its own,
 * shorter period. The falling layer spans the whole box (see below). Together they read as a natural, wandering path without a
 * canvas, a timer or any JavaScript per frame.
 *
 * Depth: the largest flakes are the nearest, so they are a touch soft (out
 * of focus) and glow more; the smallest are far away and stay crisp and dim.
 * On a phone every other flake is dropped: the same sky over a smaller box
 * would read as a blizzard.
 *
 * `pointer-events: none` so it never takes a click, `aria-hidden` because it
 * is decoration, and `prefers-reduced-motion` removes it outright (index.css).
 */

import type { CSSProperties } from 'react';

interface Flake {
  left: string;
  size: number;
  /** Seconds to cross the box. */
  duration: number;
  delay: number;
  opacity: number;
  /** How far right it wanders on the way down. */
  drift: number;
  /** Seconds for one side-to-side sway. */
  sway: number;
}

/*
 * Ordered so that every other flake still spreads evenly across the width:
 * `light` takes the even indexes and keeps a sky, just a quieter one.
 */
const FLAKES: Flake[] = [
  { left: '4%', size: 4, duration: 11, delay: 0, opacity: 0.85, drift: 22, sway: 3.4 },
  { left: '9%', size: 2, duration: 13, delay: 6.2, opacity: 0.45, drift: 10, sway: 4.1 },
  { left: '15%', size: 3, duration: 9, delay: 2.4, opacity: 0.6, drift: 14, sway: 2.9 },
  { left: '21%', size: 5, duration: 12, delay: 1.1, opacity: 0.8, drift: 30, sway: 3.8 },
  { left: '27%', size: 2, duration: 14, delay: 7.5, opacity: 0.4, drift: 8, sway: 4.6 },
  { left: '33%', size: 3, duration: 8.5, delay: 4.2, opacity: 0.55, drift: 12, sway: 3.1 },
  { left: '39%', size: 4, duration: 10.5, delay: 0.7, opacity: 0.75, drift: 24, sway: 3.6 },
  { left: '45%', size: 6, duration: 15, delay: 8.8, opacity: 0.35, drift: 34, sway: 5.2 },
  { left: '51%', size: 3, duration: 12, delay: 3.1, opacity: 0.5, drift: 16, sway: 2.7 },
  { left: '57%', size: 5, duration: 9.5, delay: 1.9, opacity: 0.8, drift: 28, sway: 4.4 },
  { left: '63%', size: 2, duration: 13.5, delay: 5.6, opacity: 0.45, drift: 9, sway: 3.3 },
  { left: '69%', size: 4, duration: 11.5, delay: 5, opacity: 0.7, drift: 20, sway: 3.9 },
  { left: '75%', size: 3, duration: 8, delay: 2.8, opacity: 0.55, drift: 10, sway: 2.6 },
  { left: '81%', size: 5, duration: 10, delay: 0.4, opacity: 0.85, drift: 26, sway: 4.8 },
  { left: '86%', size: 2, duration: 14.5, delay: 9.4, opacity: 0.4, drift: 12, sway: 3.5 },
  { left: '91%', size: 4, duration: 11.8, delay: 3.6, opacity: 0.65, drift: 18, sway: 4.2 },
  { left: '96%', size: 3, duration: 9.2, delay: 1.5, opacity: 0.5, drift: 12, sway: 3 },
  { left: '1%', size: 3, duration: 12.5, delay: 7, opacity: 0.5, drift: 16, sway: 3.7 },
];

export type SnowDensity = 'light' | 'normal';

export function Snowfall({
  className = '',
  density = 'normal',
}: {
  className?: string;
  /** `light` for places where snow sits behind dense content, e.g. the sidebar. */
  density?: SnowDensity;
}) {
  const flakes = density === 'light' ? FLAKES.filter((_, i) => i % 2 === 0) : FLAKES;
  return (
    <div
      className={`pointer-events-none absolute inset-0 overflow-hidden ${className}`}
      aria-hidden="true"
    >
      {flakes.map((flake, index) => (
        <span
          key={flake.left}
          /*
            The falling layer is as tall as the box, because a transform's
            percentages are of the element itself: on a 4px span, 112% was a
            4px fall and the snow only blinked at the top edge.
          */
          className={`wr-fall absolute top-0 h-full ${
            density === 'normal' && index % 2 === 1 ? 'max-sm:hidden' : ''
          }`}
          style={
            {
              left: flake.left,
              animationDuration: `${flake.duration}s`,
              animationDelay: `${flake.delay}s`,
              '--drift': `${flake.drift}px`,
            } as CSSProperties
          }
        >
          <span
            className="wr-sway block rounded-full bg-white"
            style={{
              width: `${flake.size}px`,
              height: `${flake.size}px`,
              opacity: flake.opacity,
              animationDuration: `${flake.sway}s`,
              boxShadow:
                flake.size >= 5
                  ? '0 0 10px rgb(255 255 255 / 0.6)'
                  : '0 0 6px rgb(255 255 255 / 0.45)',
              ...(flake.size >= 5 ? { filter: 'blur(0.6px)' } : {}),
            }}
          />
        </span>
      ))}
    </div>
  );
}
