/**
 * How many units to claim. Clamped to what is actually available, so the UI
 * does not invite a request the server is bound to refuse.
 */

import { useTranslation } from 'react-i18next';
import { Minus, Plus } from 'lucide-react';

export function QuantityStepper({
  value,
  min = 1,
  max,
  onChange,
  label,
  unit,
  disabled = false,
  compact = false,
}: {
  value: number;
  min?: number;
  max: number;
  onChange: (next: number) => void;
  label: string;
  unit: string;
  disabled?: boolean;
  /**
   * Drops the two pieces of helper text so the stepper can sit beside the
   * action button. The same words stay on the control's own labels, so what a
   * screen reader hears does not change.
   */
  compact?: boolean;
}) {
  const { t } = useTranslation();
  const clamp = (n: number) => Math.min(max, Math.max(min, n));
  const atMin = value <= min;
  const atMax = value >= max;

  return (
    <div className="flex items-center gap-3">
      {compact ? null : <span className="text-sm font-semibold text-ink-soft">{label}</span>}
      <div className="flex items-center gap-1 rounded-control border border-line bg-surface p-1">
        <button
          type="button"
          onClick={() => onChange(clamp(value - 1))}
          disabled={disabled || atMin}
          aria-label={t('stepper.fewer', { unit })}
          className="flex h-10 w-10 items-center justify-center rounded-[10px] text-ink transition hover:bg-app-from focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-blue disabled:opacity-30"
        >
          <Minus className="h-4 w-4" aria-hidden="true" />
        </button>

        <input
          type="number"
          inputMode="numeric"
          value={value}
          min={min}
          max={max}
          disabled={disabled}
          aria-label={t('stepper.field', { label, min, max })}
          onChange={(e) => {
            const parsed = Number.parseInt(e.target.value, 10);
            // An empty or half-typed field must not become NaN downstream.
            onChange(Number.isNaN(parsed) ? min : clamp(parsed));
          }}
          className="w-14 border-0 bg-transparent text-center text-lg font-extrabold tabular-nums text-ink focus:outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
        />

        <button
          type="button"
          onClick={() => onChange(clamp(value + 1))}
          disabled={disabled || atMax}
          aria-label={t('stepper.more', { unit })}
          className="flex h-10 w-10 items-center justify-center rounded-[10px] text-ink transition hover:bg-app-from focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-blue disabled:opacity-30"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
      {compact ? null : (
        <span className="text-xs text-ink-soft">{t('stepper.ofAvailable', { count: max })}</span>
      )}
    </div>
  );
}
