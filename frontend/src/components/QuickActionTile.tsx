/**
 * A large, colourful route tile. Each one goes somewhere that exists.
 */

import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { TONES, type Tone } from './ui/tokens.js';
import { SnowWave } from './ui/SnowWave.jsx';

export function QuickActionTile({
  to,
  icon: Icon,
  title,
  description,
  tone = 'blue',
}: {
  to: string;
  icon: LucideIcon;
  title: string;
  description: string;
  tone?: Tone;
}) {
  return (
    <Link
      to={to}
      className={`group relative flex min-h-[104px] flex-col justify-between overflow-hidden rounded-card p-5 shadow-card transition duration-200 hover:-translate-y-0.5 hover:shadow-lift focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-blue motion-reduce:hover:translate-y-0 ${TONES[tone].solid}`}
    >
      <span className="relative z-10 flex items-center justify-between gap-3">
        <Icon className="h-6 w-6 shrink-0" aria-hidden="true" />
        <ArrowRight
          className="h-4 w-4 shrink-0 opacity-60 transition group-hover:translate-x-1 motion-reduce:group-hover:translate-x-0"
          aria-hidden="true"
        />
      </span>
      <span className="relative z-10 mt-4 block">
        <span className="block text-base font-bold leading-tight">{title}</span>
        <span className="mt-0.5 block text-xs leading-snug opacity-80">{description}</span>
      </span>
      <SnowWave className="text-white" />
    </Link>
  );
}
