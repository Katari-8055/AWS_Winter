/**
 * The closing banner: a line about why the thing holds, with the winter scene
 * beside it. Decoration plus copy - no figures, so nothing here can go stale.
 */

import type { LucideIcon } from 'lucide-react';
import { HeroPhoto, PhotoBand } from './ui/WinterPhoto.jsx';

export function WinterBanner({
  tag,
  title,
  body,
  icon: Icon,
}: {
  tag: string;
  title: string;
  body: string;
  icon: LucideIcon;
}) {
  return (
    <section className="relative isolate overflow-hidden rounded-card border border-line bg-gradient-to-b from-[#e4edfc] to-[#f4f8ff] shadow-card">
      <PhotoBand className="h-24 sm:hidden" objectPosition="22% 60%" />

      <HeroPhoto
        className="hidden sm:block"
        widthClass="sm:w-[46%]"
        objectPosition="22% 60%"
        fadeStop="52%"
      />

      <div className="relative z-10 p-6 sm:max-w-[58%] sm:p-7">
        <p className="inline-flex items-center gap-2 rounded-full bg-accent-blue/10 px-3 py-1 text-xs font-bold uppercase tracking-wide text-accent-blue">
          <Icon className="h-3.5 w-3.5" aria-hidden="true" />
          {tag}
        </p>
        <h2 className="mt-3 text-xl font-extrabold text-ink">{title}</h2>
        <p className="mt-2 text-sm leading-relaxed text-ink-soft">{body}</p>
      </div>
    </section>
  );
}
