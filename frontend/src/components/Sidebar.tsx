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
    <div className="flex h-full flex-col bg-gradient-to-b from-nav-from to-nav-to text-white">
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

      <div className="px-4 pb-4">
        <button
          type="button"
          onClick={onSignOut}
          className="flex w-full items-center gap-3 rounded-control px-3 py-2.5 text-sm font-semibold text-white/65 transition hover:bg-white/8 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber"
        >
          <LogOut className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
          {t('app.signOut')}
        </button>
      </div>

      {/*
        The cabin, dissolving into the navy above it. It is given a share of
        the rail rather than a fixed 360px, so a short laptop screen keeps the
        navigation reachable instead of pushing it off the bottom.
      */}
      <CabinPhoto className="h-[360px] max-h-[42vh] shrink-0" />
    </div>
  );
}
