/**
 * "Why this match" (AGENTS.md rule 5): the per-factor breakdown the API sends,
 * drawn as bars.
 *
 * Nothing is recomputed here. The server scores the board and sends points, max
 * and a reason per factor; this panel renders exactly that, so what a volunteer
 * reads is what the matcher actually did.
 */

import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronDown, Clock, MapPin, Snowflake, TriangleAlert } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { ScoreFactor, ScoreFactorName } from '../api/types.js';

/** Icons only: the names are translated, the reasons come from the server. */
const FACTOR_ICON: Record<ScoreFactorName, LucideIcon> = {
  urgency: TriangleAlert,
  cold: Snowflake,
  distance: MapPin,
  waiting: Clock,
};

export function FactorBar({ factor }: { factor: ScoreFactor }) {
  const { t } = useTranslation();
  const Icon = FACTOR_ICON[factor.factor];
  const label = t(`factors.${factor.factor}`);
  const pct = factor.max > 0 ? Math.round((factor.points / factor.max) * 100) : 0;

  return (
    <li className="space-y-1.5">
      <div className="flex items-baseline justify-between gap-3 text-sm">
        <span className="inline-flex items-center gap-2 font-semibold text-ink">
          <span className="flex h-6 w-6 items-center justify-center rounded-full bg-surface ring-1 ring-line">
            <Icon className="h-3.5 w-3.5 text-accent-blue" aria-hidden="true" />
          </span>
          {label}
        </span>
        <span className="tabular-nums text-ink-soft">
          <span className="font-bold text-ink">{factor.points}</span> / {factor.max}
        </span>
      </div>
      <div
        role="meter"
        aria-valuenow={factor.points}
        aria-valuemin={0}
        aria-valuemax={factor.max}
        aria-label={t('factors.ariaMeter', {
          factor: label,
          points: factor.points,
          max: factor.max,
          reason: factor.reason,
        })}
        className="h-2 overflow-hidden rounded-full bg-line/80"
      >
        <div
          className="wr-grow h-full rounded-full bg-gradient-to-r from-accent-blue to-winter-soft"
          style={{ width: `${pct}%` }}
        />
      </div>
      <p className="pl-8 text-xs text-ink-soft">{factor.reason}</p>
    </li>
  );
}

export function WhyThisMatch({ breakdown, score }: { breakdown: ScoreFactor[]; score: number }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const panelId = useId();

  return (
    <div
      className={`rounded-control border transition-colors duration-200 ${open ? 'border-line-strong bg-surface-sunk' : 'border-line bg-surface'}`}
    >
      <button
        type="button"
        onClick={() => {
          setOpen((v) => !v);
        }}
        aria-expanded={open}
        aria-controls={panelId}
        className="flex min-h-[44px] w-full cursor-pointer items-center justify-between gap-2 rounded-control px-3 py-2 text-left text-sm font-semibold text-ink transition hover:bg-frost focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-blue"
      >
        <span>
          {t('task.whyThisMatchQ')}{' '}
          <span className="font-medium tabular-nums text-ink-soft">
            {t('task.score', { score })}
          </span>
        </span>
        <ChevronDown
          className={`h-4 w-4 shrink-0 text-ink-soft transition-transform duration-300 ${open ? 'rotate-180' : ''}`}
          aria-hidden="true"
        />
      </button>

      {open ? (
        <div id={panelId} className="wr-expand border-t border-line px-3 py-3.5">
          {breakdown.length === 0 ? (
            <p className="text-xs text-ink-soft">{t('task.noBreakdown')}</p>
          ) : (
            <ul className="space-y-3">
              {breakdown.map((factor) => (
                <FactorBar key={factor.factor} factor={factor} />
              ))}
            </ul>
          )}
        </div>
      ) : null}
    </div>
  );
}
