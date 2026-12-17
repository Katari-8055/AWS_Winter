/**
 * The greeting banner at the top of a role's home screen.
 *
 * It carries ONE main action (AGENTS.md UX rules) and, optionally, a status
 * card beside it. Everything in that card is passed in by the page from data
 * the API returned - this component invents nothing.
 */

import type { ReactNode } from 'react';
import { Snowfall } from './ui/Snowfall.jsx';
import { TentArt } from './ui/WinterArt.jsx';

export function HeroBanner({
  greeting,
  line,
  action,
  aside,
}: {
  greeting: string;
  line: string;
  action?: ReactNode;
  aside?: ReactNode;
}) {
  return (
    <section className="relative overflow-hidden rounded-card bg-gradient-to-br from-nav-from via-nav-from to-nav-to text-white shadow-card">
      <Snowfall />

      {/* The tent sits behind the words and fades out before it reaches them. */}
      <TentArt className="pointer-events-none absolute -bottom-2 right-0 h-44 w-72 text-white/30 opacity-70 [mask-image:linear-gradient(to_left,black,transparent)] sm:h-52 sm:w-96" />

      <div className="relative z-10 flex flex-col gap-6 p-6 sm:p-8 lg:flex-row lg:items-center lg:justify-between">
        <div className="max-w-xl">
          <h1 className="text-2xl font-extrabold leading-tight tracking-tight sm:text-3xl">
            {greeting}
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-white/75 sm:text-base">{line}</p>
          {action ? <div className="mt-6">{action}</div> : null}
        </div>

        {aside ? <div className="w-full shrink-0 lg:w-72">{aside}</div> : null}
      </div>
    </section>
  );
}

/**
 * The glass panel that sits beside the greeting. A plain definition list: the
 * page supplies the rows, so an absent figure is simply not passed in.
 */
export function HeroStatus({
  title,
  rows,
}: {
  title: string;
  rows: { label: string; value: string; tone?: 'default' | 'alert' }[];
}) {
  return (
    <div className="rounded-control border border-white/15 bg-white/10 p-4 backdrop-blur-sm">
      <p className="text-xs font-bold uppercase tracking-wide text-white/60">{title}</p>
      <dl className="mt-3 space-y-2.5">
        {rows.map((row) => (
          <div key={row.label} className="flex items-baseline justify-between gap-3 text-sm">
            <dt className="text-white/70">{row.label}</dt>
            <dd
              className={`shrink-0 font-bold tabular-nums ${
                row.tone === 'alert' ? 'text-amber' : 'text-white'
              }`}
            >
              {row.value}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
