/**
 * One figure, large, with what it means underneath.
 *
 * The number is whatever the API said. Nothing here computes, estimates or
 * trends it, and there is no placeholder digit: a card with no figure shows its
 * skeleton instead (see DataBlock).
 */

import type { LucideIcon } from 'lucide-react';
import { Card } from './Card.jsx';
import { IconBadge } from './IconBadge.jsx';
import { SnowWave } from './SnowWave.jsx';
import { TONES, type Tone } from './tokens.js';

export function StatCard({
  icon,
  label,
  value,
  hint,
  tone = 'blue',
}: {
  icon: LucideIcon;
  label: string;
  value: number | string;
  hint?: string;
  tone?: Tone;
}) {
  return (
    <Card flush interactive className="h-full p-5">
      <div className={`relative z-10 ${TONES[tone].text}`}>
        <IconBadge icon={icon} tone={tone} />
      </div>

      <p className="relative z-10 mt-4 text-3xl font-extrabold leading-none tracking-tight tabular-nums text-ink">
        {value}
      </p>
      <h3 className="relative z-10 mt-2 text-sm font-semibold text-ink">{label}</h3>
      {hint ? (
        <p className="relative z-10 mt-1 text-xs leading-snug text-ink-soft">{hint}</p>
      ) : null}

      <SnowWave className={TONES[tone].text} />
    </Card>
  );
}
