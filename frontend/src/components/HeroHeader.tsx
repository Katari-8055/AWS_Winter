/**
 * The opening of a role's home screen (Phase 11): a band of winter night with
 * the generated village panorama behind the title, a little snow, the page's
 * one action, and - optionally - a strip of live figures along its foot.
 *
 * Used on the four homes only (board, requests, stock, overview). Inner
 * screens open with the lighter PageHeader, so a page's weight says where in
 * the product you are.
 *
 * Every figure in the strip is passed in by the page from an API response.
 */

import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { ArtImage, type ArtName } from './ui/Art.jsx';
import { Snowfall } from './ui/Snowfall.jsx';

export function HeroHeader({
  eyebrow,
  title,
  lead,
  actions,
  art = 'hero',
  objectPosition = '75% 60%',
  children,
}: {
  eyebrow?: string;
  title: string;
  lead?: ReactNode;
  actions?: ReactNode;
  art?: ArtName;
  objectPosition?: string;
  /** A strip of HeroStat along the foot. */
  children?: ReactNode;
}) {
  return (
    <section className="relative isolate overflow-hidden rounded-[18px] bg-navy text-white shadow-lift">
      <ArtImage
        name={art}
        eager
        sizes="(min-width: 1024px) 70vw, 100vw"
        objectPosition={objectPosition}
        className="absolute inset-y-0 right-0 -z-20 w-full [mask-image:linear-gradient(to_right,transparent,black_35%)] md:w-[78%]"
      />
      <div
        aria-hidden="true"
        className="absolute inset-0 -z-10 bg-gradient-to-r from-navy via-navy/85 to-navy/15 md:via-navy/70"
      />
      <Snowfall density="light" className="-z-10 hidden sm:block" />

      <div className="flex flex-wrap items-end justify-between gap-6 px-6 py-7 sm:px-9 sm:py-10">
        <div className="min-w-0 max-w-2xl">
          {eyebrow ? <p className="wr-eyebrow text-amber">{eyebrow}</p> : null}
          <h1 className="wr-display mt-2 text-3xl leading-tight sm:text-[2.6rem]">{title}</h1>
          {lead ? (
            <div className="mt-3 max-w-xl text-sm leading-relaxed text-white/75 sm:text-[15px]">
              {lead}
            </div>
          ) : null}
        </div>
        {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
      </div>

      {children ? (
        <div className="border-t border-white/10 bg-navy/55 px-6 py-4 backdrop-blur-[2px] sm:px-9">
          {children}
        </div>
      ) : null}
    </section>
  );
}

/** One live figure in a hero's strip. */
export function HeroStat({
  icon: Icon,
  label,
  value,
  tone = 'text-white',
}: {
  icon: LucideIcon;
  label: string;
  value: ReactNode;
  /** The figure's colour, e.g. 'text-amber' for the one that matters most. */
  tone?: string;
}) {
  return (
    <div className="min-w-0">
      <dt className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-white/55">
        <Icon className="h-3.5 w-3.5" aria-hidden="true" />
        <span className="truncate">{label}</span>
      </dt>
      <dd className={`wr-figure mt-1.5 text-2xl sm:text-3xl ${tone}`}>{value}</dd>
    </div>
  );
}

/** The strip's grid: two across on a phone, up to four from `sm`. */
export function HeroStats({ children }: { children: ReactNode }) {
  return <dl className="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-4">{children}</dl>;
}
