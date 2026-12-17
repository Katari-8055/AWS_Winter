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
}: {
  value: number;
  min?: number;
  max: number;
  onChange: (next: number) => void;
  label: string;
  unit: string;
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  const clamp = (n: number) => Math.min(max, Math.max(min, n));
  const atMin = value <= min;
  const atMax = value >= max;

  return (
    <div className="flex items-center gap-3">
      <span className="text-sm font-medium text-navy/70">{label}</span>
      <div className="flex items-center gap-1 rounded-lg border border-navy/20 bg-white p-1">
        <button
          type="button"
          onClick={() => onChange(clamp(value - 1))}
          disabled={disabled || atMin}
          aria-label={t('stepper.fewer', { unit })}
          className="rounded-md p-2 text-navy transition hover:bg-ice focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber disabled:opacity-30"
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
          className="w-16 border-0 bg-transparent text-center text-lg font-semibold tabular-nums text-navy focus:outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
        />

        <button
          type="button"
          onClick={() => onChange(clamp(value + 1))}
          disabled={disabled || atMax}
          aria-label={t('stepper.more', { unit })}
          className="rounded-md p-2 text-navy transition hover:bg-ice focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber disabled:opacity-30"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
      <span className="text-xs text-navy/60">{t('stepper.ofAvailable', { count: max })}</span>
    </div>
  );
}
