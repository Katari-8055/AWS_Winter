/**
 * The claim lifecycle as a tracker (AGENTS.md rule 6):
 * CLAIMED > PICKED_UP > IN_TRANSIT > DELIVERED > CONFIRMED.
 *
 * EXPIRED and TRIMMED are not steps on the way anywhere, so they are shown as
 * an end state instead of a position in the sequence.
 */

import { useTranslation } from 'react-i18next';
import { Check, CircleSlash, PackageX } from 'lucide-react';
import type { ClaimStatus } from '../api/types.js';

const STEPS: { status: ClaimStatus; labelKey: string; whoKey: string }[] = [
  { status: 'CLAIMED', labelKey: 'steps.claimed', whoKey: 'steps.whoVolunteer' },
  { status: 'PICKED_UP', labelKey: 'steps.pickedUp', whoKey: 'steps.whoCentre' },
  { status: 'IN_TRANSIT', labelKey: 'steps.inTransit', whoKey: 'steps.whoVolunteer' },
  { status: 'DELIVERED', labelKey: 'steps.delivered', whoKey: 'steps.whoProof' },
  { status: 'CONFIRMED', labelKey: 'steps.confirmed', whoKey: 'steps.whoShelter' },
];

export const STEP_ORDER: ClaimStatus[] = STEPS.map((s) => s.status);

export function stepIndexOf(status: ClaimStatus): number {
  return STEP_ORDER.indexOf(status);
}

export function StepTracker({ status }: { status: ClaimStatus }) {
  const { t } = useTranslation();

  if (status === 'EXPIRED' || status === 'TRIMMED') {
    const expired = status === 'EXPIRED';
    const Icon = expired ? CircleSlash : PackageX;
    return (
      <div
        className="flex items-center gap-2 rounded-lg bg-navy/5 px-3 py-2 text-sm text-navy/70"
        role="status"
      >
        <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span>{expired ? t('steps.expired') : t('steps.trimmed')}</span>
      </div>
    );
  }

  const current = stepIndexOf(status);

  return (
    <ol
      className="flex items-start gap-1"
      aria-label={t('steps.progress', { status: t(`claimStatus.${status}`) })}
    >
      {STEPS.map((step, index) => {
        const done = index < current;
        const active = index === current;
        return (
          <li key={step.status} className="flex min-w-0 flex-1 flex-col items-center gap-1.5">
            <div className="flex w-full items-center gap-1">
              <span
                className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${
                  done
                    ? 'bg-navy text-white'
                    : active
                      ? 'bg-amber text-navy ring-2 ring-amber/40'
                      : 'bg-navy/10 text-navy/40'
                }`}
                aria-hidden="true"
              >
                {done ? <Check className="h-3.5 w-3.5" /> : index + 1}
              </span>
              {index < STEPS.length - 1 ? (
                <span
                  className={`h-0.5 min-w-0 flex-1 rounded ${done ? 'bg-navy' : 'bg-navy/10'}`}
                  aria-hidden="true"
                />
              ) : null}
            </div>
            <span
              className={`text-center text-[11px] leading-tight ${
                active ? 'font-semibold text-navy' : 'text-navy/50'
              }`}
            >
              {t(step.labelKey)}
              {active ? (
                <span className="sr-only">{t('steps.currentStep', { who: t(step.whoKey) })}</span>
              ) : null}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
