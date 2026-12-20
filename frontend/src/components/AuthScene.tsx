/**
 * The winter side of the full-page auth screens (waiting for approval,
 * finishing a sign-up): the cabin in the woods at dusk, falling snow, the
 * brand, and the product's three guarantees (AGENTS.md pitch) - not
 * marketing figures.
 *
 * Below `lg` it shrinks to a banner above the step: the step is the one main
 * action on these screens and must not sit below a full-height picture.
 */

import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Camera, HeartHandshake, ShieldCheck, Snowflake } from 'lucide-react';
import { ArtImage } from './ui/Art.jsx';
import { Snowfall } from './ui/Snowfall.jsx';

const POINTS = [
  { key: 'login.scene.match', icon: HeartHandshake },
  { key: 'login.scene.safe', icon: ShieldCheck },
  { key: 'login.scene.proof', icon: Camera },
] as const;

export function AuthScene({
  brandAs: Brand = 'p',
  chip,
}: {
  /** h1 where the app name is the page's title; a paragraph where the step is. */
  brandAs?: 'h1' | 'p';
  /** A small label above the brand. */
  chip?: ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <div className="relative isolate flex min-h-[12rem] flex-col overflow-hidden bg-navy text-white lg:sticky lg:top-0 lg:h-screen">
      <ArtImage
        name="auth"
        eager
        sizes="(min-width: 1024px) 45vw, 100vw"
        objectPosition="50% 70%"
        className="absolute inset-0 -z-20"
      />
      <div
        aria-hidden="true"
        className="absolute inset-0 -z-10 bg-gradient-to-b from-navy/85 via-navy/50 to-navy/20 lg:from-navy/80 lg:via-navy/35 lg:to-transparent"
      />
      <Snowfall className="-z-10 hidden sm:block" />

      <div className="relative flex flex-1 flex-col px-6 py-8 sm:px-10 lg:py-14">
        {chip ? (
          <span className="mb-4 inline-flex w-fit items-center gap-2 rounded-full bg-white/12 px-3 py-1 text-xs font-bold uppercase tracking-wide text-white/90 ring-1 ring-inset ring-white/20">
            <Snowflake className="wr-spin-slow h-3.5 w-3.5" aria-hidden="true" />
            {chip}
          </span>
        ) : null}
        <Brand className="wr-display max-w-md text-3xl sm:text-4xl">
          <Link
            to="/login"
            className="inline-flex items-center gap-3 rounded-control focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-amber"
          >
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-control bg-amber text-navy shadow-glow">
              <Snowflake className="h-6 w-6" aria-hidden="true" />
            </span>
            {t('login.title')}
          </Link>
        </Brand>
        <p className="mt-3 max-w-md leading-relaxed text-white/85">{t('login.taglineLong')}</p>

        <ul className="mt-auto hidden max-w-md space-y-3 pt-10 lg:block">
          {POINTS.map(({ key, icon: Icon }) => (
            <li key={key} className="flex items-center gap-3 text-sm font-semibold text-white/90">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-navy/60 ring-1 ring-inset ring-white/20">
                <Icon className="h-4 w-4 text-amber" aria-hidden="true" />
              </span>
              {t(key)}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
