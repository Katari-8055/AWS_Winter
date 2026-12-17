/**
 * The cold-snap control: set an area's temperature and watch the match score
 * move.
 *
 * This is a DEMO control over the mock weather source, and it is labelled as
 * one. It writes through the same path the scheduled job uses, so the cold
 * boost a volunteer sees is computed exactly as it would be from a real
 * reading - only the reading is forced.
 */

import { useState } from 'react';
import { Snowflake, Thermometer } from 'lucide-react';
import { Button } from './Button.jsx';
import { ErrorText } from './ErrorText.jsx';
import { Field } from './Field.jsx';
import { useWeatherOverride } from '../hooks/useApi.js';
import { useToast } from './ToastProvider.jsx';

const inputClass =
  'h-11 w-full rounded-control border border-line bg-surface px-3 text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-blue';

export function WeatherControl({ areas }: { areas: readonly string[] }) {
  const override = useWeatherOverride();
  const { push } = useToast();
  const [area, setArea] = useState(areas[0] ?? '');
  const [temp, setTemp] = useState('3');

  const submit = () => {
    const tempC = Number.parseFloat(temp);
    if (Number.isNaN(tempC) || !area) return;

    override.mutate(
      { area, tempC },
      {
        onSuccess: (res) => {
          const w = res.area;
          push(
            w.coldBoost > 0
              ? `${w.area} set to ${w.tempC}°C. Cold boost is now ${w.coldBoost} points. ${w.reason}`
              : `${w.area} set to ${w.tempC}°C. No cold boost at that temperature.`,
            'success',
          );
        },
      },
    );
  };

  return (
    <div className="space-y-3 rounded-control border border-line bg-surface-sunk p-4">
      <p className="flex items-center gap-2 text-sm font-bold text-ink">
        <Snowflake className="h-4 w-4" aria-hidden="true" />
        Force a cold snap
      </p>
      <p className="text-xs leading-relaxed text-ink-soft">
        Demo control over the sample weather source. The cold boost it produces is the same one the
        scheduled job would compute from a live reading.
      </p>

      <div className="grid gap-3 sm:grid-cols-[1fr_auto_auto] sm:items-end">
        <Field label="Area">
          {({ id }) => (
            <select
              id={id}
              className={inputClass}
              value={area}
              onChange={(e) => {
                setArea(e.target.value);
              }}
            >
              {areas.map((a) => (
                <option key={a} value={a}>
                  {a}
                </option>
              ))}
            </select>
          )}
        </Field>

        <Field label="Temperature °C">
          {({ id }) => (
            <input
              id={id}
              type="number"
              inputMode="decimal"
              className={`${inputClass} sm:w-28`}
              value={temp}
              onChange={(e) => {
                setTemp(e.target.value);
              }}
            />
          )}
        </Field>

        <Button onClick={submit} busy={override.isPending} busyLabel="Applying…">
          <Thermometer className="h-4 w-4" aria-hidden="true" />
          Apply
        </Button>
      </div>

      {override.isError ? <ErrorText error={override.error} /> : null}
    </div>
  );
}
