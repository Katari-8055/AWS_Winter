/**
 * A small fact with an icon beside it: "60 available there", "40 people".
 *
 * Icon AND label, never colour alone (AGENTS.md UX rules).
 */

import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { TONES, type Tone } from './tokens.js';

export function MetaChip({
  icon: Icon,
  children,
  tone = 'navy',
  className = '',
}: {
  icon: LucideIcon;
  children: ReactNode;
  tone?: Tone;
  className?: string;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1.5 text-xs font-semibold ${TONES[tone].soft} ${className}`}
    >
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      {children}
    </span>
  );
}
