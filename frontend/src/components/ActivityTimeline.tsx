/**
 * The activity feed as a timeline.
 *
 * The sentences are composed by the SERVER and stored as finished prose, so
 * they are rendered verbatim and stay English in both languages - the known
 * gap recorded in docs/PROGRESS.md. Only the chrome around them is translated.
 */

import {
  Activity,
  AlertTriangle,
  CircleCheck,
  CircleSlash,
  Database,
  Inbox,
  Package,
  PackageCheck,
  PackageX,
  Snowflake,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { ActivityRow, ActivityType } from '../api/types.js';
import { TONES, type Tone } from './ui/tokens.js';

interface Look {
  icon: LucideIcon;
  tone: Tone;
}

const LOOK: Record<ActivityType, Look> = {
  CLAIM: { icon: Package, tone: 'blue' },
  DELIVERY: { icon: PackageCheck, tone: 'green' },
  CONFIRM: { icon: CircleCheck, tone: 'green' },
  REQUEST: { icon: Inbox, tone: 'purple' },
  EXPIRY: { icon: CircleSlash, tone: 'orange' },
  TRIM: { icon: PackageX, tone: 'orange' },
  SHORTAGE: { icon: AlertTriangle, tone: 'orange' },
  WEATHER: { icon: Snowflake, tone: 'blue' },
  SEED: { icon: Database, tone: 'navy' },
};

/**
 * A row whose type this build has never heard of is still a real event, and
 * dropping it - or throwing on it - would be worse than drawing it plainly.
 */
const UNKNOWN: Look = { icon: Activity, tone: 'navy' };

export function ActivityTimeline({
  rows,
  labLabel,
}: {
  rows: readonly ActivityRow[];
  /** How a Proof Lab row is marked, when one is shown at all. */
  labLabel: string;
}) {
  return (
    <ol className="relative space-y-4">
      {/* The spine. Decorative: the list itself carries the order. */}
      <span className="absolute bottom-2 left-[15px] top-2 w-px bg-line" aria-hidden="true" />

      {rows.map((row) => {
        const look = LOOK[row.type] ?? UNKNOWN;
        const Icon = look.icon;
        return (
          <li key={row.activityId} className="relative flex gap-3">
            <span
              className={`relative z-10 flex h-8 w-8 shrink-0 items-center justify-center rounded-full ring-4 ring-surface ${TONES[look.tone].badge}`}
            >
              <Icon className="h-4 w-4" aria-hidden="true" />
            </span>

            <div className="min-w-0 flex-1 pt-0.5">
              <p className="text-sm leading-snug text-ink">{row.text}</p>
              <p className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-ink-soft">
                <time dateTime={row.ts} className="tabular-nums">
                  {new Date(row.ts).toLocaleTimeString(undefined, {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </time>
                {row.lab ? (
                  <span className="rounded-full bg-ink/5 px-2 py-0.5 font-semibold text-ink-soft">
                    {labLabel}
                  </span>
                ) : null}
              </p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
