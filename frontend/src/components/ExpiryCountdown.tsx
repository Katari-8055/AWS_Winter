/**
 * How long a CLAIMED bundle is held before the expiry sweep returns it.
 *
 * Only shown while a claim is still CLAIMED: once it is picked up the hold is
 * spent and a ticking clock would be a lie. The server is the authority - this
 * renders `expiresAt` as the server set it and never extends or enforces it.
 */

import { useEffect, useState } from 'react';
import { AlarmClock } from 'lucide-react';

export interface ExpiryCountdownProps {
  /** ISO timestamp from the claim. */
  expiresAt: string;
  /** Injected in tests. Defaults to the real clock. */
  now?: () => number;
  className?: string;
}

/** "12m 05s", "1h 04m", or "Expired". Seconds only matter near the end. */
export function formatRemaining(ms: number): string {
  if (ms <= 0) return 'Expired';

  const total = Math.floor(ms / 1000);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;

  const pad = (n: number) => String(n).padStart(2, '0');
  if (hours > 0) return `${hours}h ${pad(minutes)}m`;
  return `${minutes}m ${pad(seconds)}s`;
}

export function ExpiryCountdown({ expiresAt, now, className = '' }: ExpiryCountdownProps) {
  const read = now ?? (() => Date.now());
  const [remaining, setRemaining] = useState(() => new Date(expiresAt).getTime() - read());

  useEffect(() => {
    const tick = () => {
      setRemaining(new Date(expiresAt).getTime() - (now ?? (() => Date.now()))());
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => {
      clearInterval(id);
    };
  }, [expiresAt, now]);

  const expired = remaining <= 0;
  // Under five minutes is when a volunteer still has time to act on it.
  const urgent = !expired && remaining < 5 * 60_000;

  return (
    <p
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-bold ${
        expired
          ? 'bg-ink/8 text-ink-soft'
          : urgent
            ? 'bg-accent-red/10 text-accent-red'
            : 'bg-accent-blue/10 text-accent-blue'
      } ${className}`}
    >
      <AlarmClock className="h-3.5 w-3.5" aria-hidden="true" />
      {/*
        polite, not assertive: a clock ticking every second must never
        interrupt a screen reader mid-sentence.
      */}
      <span aria-live="polite">
        {expired ? 'Hold expired' : `Held for ${formatRemaining(remaining)}`}
      </span>
    </p>
  );
}
