/**
 * The navigation rail (Phase 11).
 *
 * The rail IS the night: the generated sidebar illustration fills it, dark
 * sky at the top where the menu sits, the snowy ridge and its one lit cabin
 * at the foot where the profile card rests. A navy wash keeps every label at
 * full contrast, and a light snowfall drifts over it, behind the menu.
 *
 * Desktop only. Below `lg` the same items are rendered by AppShell as a
 * thumb-reachable bar at the bottom of the screen, because a volunteer uses
 * this on a phone (AGENTS.md: volunteer is mobile-first).
 */

import { useTranslation } from 'react-i18next';
import { NavLink } from 'react-router-dom';
import { LogOut, Snowflake } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { ArtImage } from './ui/Art.jsx';
import { Snowfall } from './ui/Snowfall.jsx';
import { initialsOf } from './TopBar.jsx';

export interface NavItem {
  to: string;
  labelKey: string;
  icon: LucideIcon;
}

export function Sidebar({
  items,
  roleLabel,
  name,
  onSignOut,
}: {
  items: readonly NavItem[];
  roleLabel: string;
  name: string;
  onSignOut: () => void;
}) {
  const { t } = useTranslation();

  return (
    <div className="relative isolate flex h-full flex-col overflow-hidden bg-navy text-white">
      <ArtImage name="sidebar" objectPosition="50% 100%" className="absolute inset-0 -z-20" />
      {/* Navy wash: solid behind the menu, opening up over the ridge. */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 -z-10 bg-gradient-to-b from-navy/85 via-navy/55 to-navy/10"
      />
      <Snowfall density="light" className="-z-10" />

      {/* The mark */}
      <div className="flex items-center gap-3 px-6 pb-3 pt-7">
        <span className="flex h-10 w-10 items-center justify-center rounded-control bg-amber text-navy shadow-glow">
          <Snowflake className="h-5 w-5" aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <p className="wr-display truncate text-xl leading-tight">{t('app.name')}</p>
          <p className="wr-eyebrow mt-0.5 truncate text-[10px] text-amber/90">{roleLabel}</p>
        </div>
      </div>

      <nav aria-label={t('nav.sections')} className="mt-6 min-h-0 flex-1 overflow-y-auto px-4">
        <p className="wr-eyebrow px-3 pb-2 text-white/40">{t('shell.workspace')}</p>
        <ul className="space-y-0.5">
          {items.map((item) => (
            <li key={item.to}>
              <NavLink
                to={item.to}
                end
                className={({ isActive }) =>
                  [
                    'group relative flex min-h-[44px] items-center gap-3 rounded-control px-3 text-sm font-semibold transition duration-200',
                    'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber',
                    isActive
                      ? 'bg-white/[0.11] text-white shadow-[inset_0_0_0_1px_rgb(255_255_255/0.08)]'
                      : 'text-white/70 hover:bg-white/[0.06] hover:text-white',
                  ].join(' ')
                }
              >
                {({ isActive }) => (
                  <>
                    {/* The active marker is a shape, not just a tint. */}
                    <span
                      className={`absolute -left-4 top-1/2 h-6 w-1 -translate-y-1/2 rounded-r-full bg-amber transition-opacity ${
                        isActive ? 'opacity-100' : 'opacity-0'
                      }`}
                      aria-hidden="true"
                    />
                    <item.icon
                      className={`h-[18px] w-[18px] shrink-0 transition ${
                        isActive ? 'text-amber' : 'text-white/55 group-hover:text-white/90'
                      }`}
                      aria-hidden="true"
                    />
                    {t(item.labelKey)}
                  </>
                )}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>

      {/* Who is signed in, and the way out - together, at the foot. */}
      <div className="shrink-0 p-4">
        <div className="flex items-center gap-3 rounded-card bg-navy/80 p-3 ring-1 ring-inset ring-white/12 shadow-lift">
          <span
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-amber to-[#e08a10] text-xs font-bold text-navy"
            aria-hidden="true"
          >
            {initialsOf(name)}
          </span>
          <div className="min-w-0 flex-1 leading-tight">
            <p className="truncate text-sm font-semibold">{name}</p>
            <p className="truncate text-[11px] text-white/55">
              {roleLabel} · {t('app.sampleData')}
            </p>
          </div>
          <button
            type="button"
            onClick={onSignOut}
            aria-label={t('app.signOut')}
            title={t('app.signOut')}
            className="flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-control text-white/70 transition hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber"
          >
            <LogOut className="h-[18px] w-[18px]" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
}
