/**
 * The greeting banner at the top of a role's home screen.
 *
 * It carries ONE main action (AGENTS.md UX rules). The photograph sits on the
 * right and its left edge is masked into the card's own background, so the
 * greeting and the button never cross it and there is no hard seam between
 * picture and page.
 */

import type { ReactNode } from 'react';
import { Snowfall } from './ui/Snowfall.jsx';
import { HeroPhoto, PhotoBand } from './ui/WinterPhoto.jsx';

export function HeroBanner({
  greeting,
  line,
  action,
}: {
  greeting: string;
  line: string;
  action?: ReactNode;
}) {
  return (
    <section className="relative isolate flex flex-col overflow-hidden rounded-[22px] border border-line bg-gradient-to-b from-[#dde8fb] to-[#f4f8ff] shadow-card sm:min-h-[260px]">
      {/* Narrow screens stack: a band on top, the words at full width below. */}
      <PhotoBand className="h-28 sm:hidden" />

      <HeroPhoto
        className="hidden sm:block"
        widthClass="sm:w-[62%]"
        objectPosition="right 60%"
        fadeStop="46%"
        zoom
        eager
      />

      {/* Over the picture, where white droplets have something to show against. */}
      <Snowfall className="left-[30%] hidden sm:block" />

      <div className="relative z-10 flex flex-1 flex-col justify-center gap-4 p-6 sm:max-w-[56%] sm:p-8">
        <div>
          <h1 className="text-2xl font-extrabold leading-tight tracking-tight text-ink sm:text-3xl">
            {greeting}
          </h1>
          <p className="mt-2 max-w-md text-sm leading-relaxed text-ink-soft">{line}</p>
        </div>
        {action ? <div>{action}</div> : null}
      </div>
    </section>
  );
}
