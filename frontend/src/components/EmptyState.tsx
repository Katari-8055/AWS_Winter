import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { ArtImage } from './ui/Art.jsx';

/**
 * Friendly empty states (AGENTS.md UX rules). An empty board is good news in
 * this app - everybody is covered - so it should not read like a failure.
 *
 * Phase 11: a small original illustration (the cabin on its hill, or a sled
 * of blankets ready to go) with the screen's own icon pinned to it, then the
 * sentence and the one thing to do next. The picture is decoration only; the
 * title and text carry the meaning.
 */
export function EmptyState({
  icon: Icon,
  title,
  children,
  action,
  art = 'cabin',
  compact = false,
}: {
  icon: LucideIcon;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
  /** cabin: nothing here yet. sled: everything handled / ready. */
  art?: 'cabin' | 'sled';
  /** Inside a card that already has a frame: no border of its own. */
  compact?: boolean;
}) {
  return (
    <div
      className={`wr-rise text-center ${
        compact
          ? 'px-4 py-6'
          : 'rounded-card border border-line bg-surface px-6 pb-10 pt-6 shadow-card'
      }`}
    >
      <div className="relative mx-auto w-fit">
        <ArtImage
          name={art === 'sled' ? 'emptySled' : 'emptyCabin'}
          className="mx-auto h-36 w-36 rounded-full ring-4 ring-line brightness-[0.82] sm:h-40 sm:w-40"
        />
        <span className="absolute bottom-2 right-1 flex h-10 w-10 items-center justify-center rounded-full bg-surface shadow-card ring-1 ring-line">
          <Icon className="h-[18px] w-[18px] text-accent-blue" aria-hidden="true" />
        </span>
      </div>
      <h3 className="wr-display mt-3 text-xl text-ink">{title}</h3>
      {children ? (
        <div className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-ink-soft">
          {children}
        </div>
      ) : null}
      {action ? <div className="mt-5 flex justify-center">{action}</div> : null}
    </div>
  );
}
