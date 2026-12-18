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
        <span className="inline-flex items-center gap-1.5 font-medium text-navy">
          <Icon className="h-4 w-4 text-navy/50" aria-hidden="true" />
          {label}
        </span>
        <span className="tabular-nums text-navy/70">
          {factor.points} / {factor.max}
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
        className="h-2 overflow-hidden rounded-full bg-line"
      >
        <div className="wr-grow h-full rounded-full bg-accent-blue" style={{ width: `${pct}%` }} />
      </div>
      <p className="text-xs text-navy/60">{factor.reason}</p>
    </li>
  );
}

export function WhyThisMatch({ breakdown, score }: { breakdown: ScoreFactor[]; score: number }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const panelId = useId();

  return (
    <div className="rounded-lg border border-navy/10 bg-ice/50">
      <button
        type="button"
        onClick={() => {
          setOpen((v) => !v);
        }}
        aria-expanded={open}
        aria-controls={panelId}
        className="flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2.5 text-left text-sm font-medium text-navy transition hover:bg-ice focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber"
      >
        <span>
          {t('task.whyThisMatchQ')}{' '}
          <span className="font-semibold tabular-nums text-navy/70">
            {t('task.score', { score })}
          </span>
        </span>
        <ChevronDown
          className={`h-4 w-4 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`}
          aria-hidden="true"
        />
      </button>

      {open ? (
        <div id={panelId} className="border-t border-navy/10 px-3 py-3">
          {breakdown.length === 0 ? (
            <p className="text-xs text-navy/60">{t('task.noBreakdown')}</p>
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
