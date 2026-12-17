/**
 * The tone scale, in one place.
 *
 * Every tinted icon, chip and tile in the app picks its colours from here, so
 * "the green one" means the same green on the dashboard, in a table and on a
 * quick-action tile. The raw hexes live in index.css as design tokens; these
 * are the Tailwind class triples built on top of them.
 */

export type Tone = 'blue' | 'green' | 'orange' | 'red' | 'purple' | 'amber' | 'navy';

export interface ToneClasses {
  /** Tinted circle behind an icon. */
  badge: string;
  /** Solid fill, for a tile or a filled chip. */
  solid: string;
  /** Soft background with readable text on it. */
  soft: string;
  /** Just the ink. */
  text: string;
  /** For an SVG stroke or a progress fill. */
  stroke: string;
}

export const TONES: Record<Tone, ToneClasses> = {
  blue: {
    badge: 'bg-accent-blue/10 text-accent-blue',
    solid: 'bg-accent-blue text-white',
    soft: 'bg-accent-blue/10 text-accent-blue',
    text: 'text-accent-blue',
    stroke: 'stroke-accent-blue',
  },
  green: {
    badge: 'bg-accent-green/10 text-accent-green',
    solid: 'bg-accent-green text-white',
    soft: 'bg-accent-green/10 text-accent-green',
    text: 'text-accent-green',
    stroke: 'stroke-accent-green',
  },
  orange: {
    badge: 'bg-accent-orange/10 text-accent-orange',
    solid: 'bg-accent-orange text-white',
    soft: 'bg-accent-orange/10 text-accent-orange',
    text: 'text-accent-orange',
    stroke: 'stroke-accent-orange',
  },
  red: {
    badge: 'bg-accent-red/10 text-accent-red',
    solid: 'bg-accent-red text-white',
    soft: 'bg-accent-red/10 text-accent-red',
    text: 'text-accent-red',
    stroke: 'stroke-accent-red',
  },
  purple: {
    badge: 'bg-accent-purple/10 text-accent-purple',
    solid: 'bg-accent-purple text-white',
    soft: 'bg-accent-purple/10 text-accent-purple',
    text: 'text-accent-purple',
    stroke: 'stroke-accent-purple',
  },
  amber: {
    badge: 'bg-amber/15 text-[#9a5b00]',
    solid: 'bg-amber text-navy',
    soft: 'bg-amber/15 text-[#9a5b00]',
    text: 'text-[#9a5b00]',
    stroke: 'stroke-amber',
  },
  navy: {
    badge: 'bg-ink/10 text-ink',
    solid: 'bg-ink text-white',
    soft: 'bg-ink/5 text-ink',
    text: 'text-ink',
    stroke: 'stroke-ink',
  },
};
