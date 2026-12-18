/**
 * The navigation rail: deep navy, the app mark, the role's sections, and a
 * snowy cabin at the foot of it.
 *
 * Desktop only. Below `lg` the same items are rendered by AppShell as a
 * thumb-reachable bar at the bottom of the screen, because a volunteer uses
 * this on a phone (AGENTS.md: volunteer is mobile-first).
 */

import { useTranslation } from 'react-i18next';
import { NavLink } from 'react-router-dom';
import { LogOut, Snowflake } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { CabinPhoto } from './ui/WinterPhoto.jsx';

export interface NavItem {
  to: string;
  labelKey: string;
  icon: LucideIcon;
}

export function Sidebar({
  items,
  roleLabel,
  onSignOut,
}: {
  items: readonly NavItem[];
  roleLabel: string;
  onSignOut: () => void;
}) {
  const { t } = useTranslation();

  return (
    <div className="relative isolate flex h-full flex-col overflow-hidden bg-gradient-to-b from-nav-from to-nav-to text-white">
      {/*
        The cabin sits BEHIND the rail, anchored to the bottom, instead of
        taking a fixed share of its height. It used to claim 42vh, which
        squeezed the menu into a scrolling box and left Sign out stranded in
        the middle of the rail.
      */}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 -z-10 h-[360px] max-h-[45vh]">
        <CabinPhoto className="h-full" />
      </div>

      <div className="flex items-center gap-3 px-6 pb-2 pt-6">
        <span className="flex h-10 w-10 items-center justify-center rounded-control bg-amber/15">
          <Snowflake className="h-5 w-5 text-amber" aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <p className="truncate text-base font-extrabold leading-tight">{t('app.name')}</p>
          <p className="truncate text-xs text-white/55">{roleLabel}</p>
        </div>
      </div>

      <nav aria-label={t('nav.sections')} className="mt-6 min-h-0 flex-1 overflow-y-auto px-4">
        <ul className="space-y-1">
          {items.map((item) => (
            <li key={item.to}>
              <NavLink
                to={item.to}
                end
                className={({ isActive }) =>
                  [
                    'group relative flex items-center gap-3 rounded-control px-3 py-2.5 text-sm font-semibold transition',
                    'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber',
                    isActive
                      ? 'bg-white/12 text-white'
                      : 'text-white/65 hover:bg-white/8 hover:text-white',
                  ].join(' ')
                }
              >
                {({ isActive }) => (
                  <>
                    {/* The active marker is a shape, not just a tint. */}
                    <span
                      className={`absolute left-0 top-1/2 h-6 w-1 -translate-y-1/2 rounded-r-full bg-amber transition-opacity ${
                        isActive ? 'opacity-100' : 'opacity-0'
                      }`}
                      aria-hidden="true"
                    />
                    <item.icon
                      className={`h-[18px] w-[18px] shrink-0 ${isActive ? 'text-amber' : ''}`}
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

      {/* Pinned to the foot of the rail, on a dark pill so it reads over the snow. */}
      <div className="shrink-0 px-4 pb-5 pt-3">
        <button
          type="button"
          onClick={onSignOut}
          className="flex w-full items-center gap-3 rounded-control border border-white/15 bg-nav-to/80 px-3 py-2.5 text-sm font-semibold text-white/85 shadow-lg backdrop-blur-sm transition hover:bg-nav-to hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber"
        >
          <LogOut className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
          {t('app.signOut')}
        </button>
      </div>
    </div>
  );
}
