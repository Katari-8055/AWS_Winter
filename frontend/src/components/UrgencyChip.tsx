/**
 * Urgency chips (AGENTS.md UX rules): icon + label, ALWAYS. Never colour alone,
 * because roughly one man in twelve cannot tell the red one from the orange one.
 */

import { useTranslation } from 'react-i18next';
import { AlertTriangle, ArrowUp, Circle, Minus } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { Urgency } from '../api/types.js';

interface ChipStyle {
  icon: LucideIcon;
  className: string;
}

export const URGENCY_STYLE: Record<Urgency, ChipStyle> = {
  CRITICAL: {
    icon: AlertTriangle,
    className: 'bg-urgency-critical/10 text-urgency-critical ring-urgency-critical/30',
  },
  HIGH: {
    icon: ArrowUp,
    className: 'bg-urgency-high/10 text-urgency-high ring-urgency-high/30',
  },
  NORMAL: {
    icon: Circle,
    className: 'bg-urgency-normal/10 text-urgency-normal ring-urgency-normal/30',
  },
  LOW: {
    icon: Minus,
    className: 'bg-urgency-low/10 text-urgency-low ring-urgency-low/30',
  },
};

/** The label, translated. Exported so a form can label a radio the same way. */
export function useUrgencyLabel(): (urgency: Urgency) => string {
  const { t } = useTranslation();
  return (urgency: Urgency) => t(`urgency.${urgency}`);
}

/** On a photo header the faint tint would vanish, so the chip sits on a solid navy disc. */
const ON_DARK: Record<Urgency, string> = {
  CRITICAL: 'bg-navy/85 text-urgency-critical ring-urgency-critical/55',
  HIGH: 'bg-navy/85 text-urgency-high ring-urgency-high/55',
  NORMAL: 'bg-navy/85 text-urgency-normal ring-urgency-normal/55',
  LOW: 'bg-navy/85 text-urgency-low ring-white/30',
};

export function UrgencyChip({
  urgency,
  onDark = false,
  className = '',
}: {
  urgency: Urgency;
  onDark?: boolean;
  className?: string;
}) {
  const style = URGENCY_STYLE[urgency];
  const Icon = style.icon;
  const label = useUrgencyLabel()(urgency);

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-bold ring-1 ring-inset ${
        onDark ? ON_DARK[urgency] : style.className
      } ${className}`}
    >
      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
      {label}
    </span>
  );
}
