/**
 * One demo account, as a product card on the night side of the auth screen.
 *
 * Each role has its own picture (from the generated art set) and its own
 * accent, so the four read as four different doors, not four radio rows. The
 * accent is only ever beside the role's NAME and icon, never the sole signal.
 *
 * Phone: a compact row (picture left, words right). From `lg`: a tall card,
 * picture on top. The whole card is one button, so it is one tab stop and one
 * accessible name: the action ("Try as Volunteer") and what the role does.
 */

import type { CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import { ArrowRight, Loader2 } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { ArtImage, type ArtName } from '../ui/Art.jsx';

export interface RoleCardProps {
  name: string;
  /** The spoken name of the button: "Try as Volunteer". Starts with the action. */
  actionLabel: string;
  blurb: string;
  icon: LucideIcon;
  art: ArtName;
  /** The role's accent, readable on midnight navy. */
  accent: string;
  busy: boolean;
  disabled: boolean;
  onPick: () => void;
}

export function RoleCard({
  name,
  actionLabel,
  blurb,
  icon: Icon,
  art,
  accent,
  busy,
  disabled,
  onPick,
}: RoleCardProps) {
  const { t } = useTranslation();
  return (
    <button
      type="button"
      onClick={onPick}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      aria-label={`${actionLabel}. ${blurb}`}
      style={{ '--role': accent } as CSSProperties}
      className="group relative flex h-full w-full cursor-pointer items-stretch overflow-hidden rounded-card bg-[#10263d] text-left ring-1 ring-inset ring-white/12 transition duration-300 hover:-translate-y-1 hover:bg-[#143049] hover:shadow-[0_24px_48px_-24px_rgb(0_0_0/0.7)] hover:ring-[color:var(--role)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--role)] disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:translate-y-0 motion-reduce:hover:translate-y-0 lg:flex-col"
    >
      {/* The picture. */}
      <div className="relative w-24 shrink-0 overflow-hidden sm:w-28 lg:h-28 lg:w-full xl:h-32">
        <ArtImage
          name={art}
          className="absolute inset-0"
          imgClassName="transition duration-700 ease-out group-hover:scale-[1.06] motion-reduce:group-hover:scale-100"
          sizes="(min-width: 1024px) 320px, 112px"
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-r from-transparent to-navy/30 lg:bg-gradient-to-b lg:from-transparent lg:via-transparent lg:to-navy/80"
        />
        <span
          className="absolute left-2.5 top-2.5 hidden rounded-full bg-navy/75 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white/90 ring-1 ring-inset ring-white/20 lg:inline-block"
          aria-hidden="true"
        >
          {t('login.demoTag')}
        </span>
      </div>

      {/* The words. */}
      <div className="flex min-w-0 flex-1 flex-col p-4">
        <div className="flex items-center gap-2.5">
          <span
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-control bg-[color:var(--role)] text-navy"
            aria-hidden="true"
          >
            <Icon className="h-4 w-4" />
          </span>
          <span className="min-w-0 text-base font-bold leading-tight text-white">{name}</span>
        </div>
        <span className="mt-2 block text-sm leading-snug text-white/65">{blurb}</span>
        <span className="mt-auto flex items-center justify-between gap-2 pt-2.5">
          <span className="text-[11px] font-bold uppercase tracking-wider text-white/45 lg:hidden">
            {t('login.demoTag')}
          </span>
          <span className="ml-auto inline-flex items-center gap-1.5 text-sm font-bold text-[color:var(--role)]">
            {t('login.enter')}
            <ArrowRight
              className="h-4 w-4 transition-transform duration-300 group-hover:translate-x-1 motion-reduce:group-hover:translate-x-0"
              aria-hidden="true"
            />
          </span>
        </span>
      </div>

      {busy ? (
        <span className="wr-fade-in absolute inset-0 flex items-center justify-center gap-2 bg-navy/80 text-sm font-semibold text-white">
          <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
          {t('login.signingIn')}
        </span>
      ) : null}
    </button>
  );
}
