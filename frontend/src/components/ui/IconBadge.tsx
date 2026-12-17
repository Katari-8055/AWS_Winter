/**
 * A line icon in a tinted circle. The one icon treatment in the app.
 */

import type { LucideIcon } from 'lucide-react';
import { TONES, type Tone } from './tokens.js';

const SIZE = {
  sm: 'h-8 w-8',
  md: 'h-11 w-11',
  lg: 'h-14 w-14',
} as const;

const GLYPH = {
  sm: 'h-4 w-4',
  md: 'h-5 w-5',
  lg: 'h-6 w-6',
} as const;

export function IconBadge({
  icon: Icon,
  tone = 'blue',
  size = 'md',
  className = '',
}: {
  icon: LucideIcon;
  tone?: Tone;
  size?: keyof typeof SIZE;
  className?: string;
}) {
  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center rounded-full ${SIZE[size]} ${TONES[tone].badge} ${className}`}
    >
      <Icon className={GLYPH[size]} aria-hidden="true" />
    </span>
  );
}
