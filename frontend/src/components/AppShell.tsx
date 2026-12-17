/**
 * The frame around every signed-in screen: navy header, role-appropriate nav,
 * the bell, and the sample-data label rule 13 asks for.
 *
 * Volunteers are mobile-first, so their nav sits at the bottom of the screen
 * where a thumb is; centre and shelter are desktop-first and keep theirs in the
 * header.
 */

import { useTranslation } from 'react-i18next';
import { NavLink, Outlet } from 'react-router-dom';
import { LogOut, Snowflake } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import {
  Boxes,
  ClipboardList,
  FlaskConical,
  Inbox,
  LayoutDashboard,
  PackageCheck,
  Plus,
  ScrollText,
  Truck,
} from 'lucide-react';
import type { Role } from '../api/types.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { NotificationBell } from './NotificationBell.jsx';
import { LanguageSwitcher } from './LanguageSwitcher.jsx';

interface NavItem {
  to: string;
  /** A translation key, resolved at render: the nav must follow the language. */
  labelKey: string;
  icon: LucideIcon;
}

const NAV: Record<Role, NavItem[]> = {
  volunteer: [
    { to: '/volunteer', labelKey: 'nav.taskBoard', icon: ClipboardList },
    { to: '/volunteer/deliveries', labelKey: 'nav.myDeliveries', icon: Truck },
    { to: '/proof-lab', labelKey: 'nav.proofLab', icon: FlaskConical },
  ],
  shelter: [
    { to: '/shelter', labelKey: 'nav.ourRequests', icon: ClipboardList },
    { to: '/shelter/new', labelKey: 'nav.askForItems', icon: Plus },
  ],
  centre: [
    { to: '/centre', labelKey: 'nav.stock', icon: Boxes },
    { to: '/centre/claims', labelKey: 'nav.pickups', icon: PackageCheck },
    { to: '/centre/ledger', labelKey: 'nav.ledger', icon: ScrollText },
  ],
  admin: [
    { to: '/admin', labelKey: 'nav.overview', icon: LayoutDashboard },
    { to: '/volunteer', labelKey: 'nav.taskBoard', icon: ClipboardList },
    { to: '/shelter', labelKey: 'nav.requests', icon: Inbox },
    { to: '/centre', labelKey: 'nav.stock', icon: Boxes },
    { to: '/proof-lab', labelKey: 'nav.proofLab', icon: FlaskConical },
  ],
};

function navClass({ isActive }: { isActive: boolean }): string {
  return [
    'inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition',
    'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber',
    isActive ? 'bg-white/15 text-white' : 'text-white/70 hover:bg-white/10 hover:text-white',
  ].join(' ');
}

export function AppShell() {
  const { t } = useTranslation();
  const { session, signOut } = useAuth();
  if (!session) return null;

  const items = NAV[session.role];
  const mobileFirst = session.role === 'volunteer';

  return (
    <div className="flex min-h-full flex-col">
      <header className="sticky top-0 z-20 bg-navy text-white">
        <div className="mx-auto flex max-w-6xl items-center gap-3 px-4 py-3">
          <Snowflake className="h-6 w-6 shrink-0 text-amber" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <p className="text-base font-semibold leading-tight">{t('app.name')}</p>
            <p className="truncate text-xs text-white/60">
              {session.name} · {t(`roles.${session.role}`)} · {t('app.sampleData')}
            </p>
          </div>

          <nav
            aria-label={t('nav.sections')}
            className={mobileFirst ? 'hidden sm:flex sm:gap-1' : 'hidden md:flex md:gap-1'}
          >
            {items.map((item) => (
              <NavLink key={item.to} to={item.to} end className={navClass}>
                <item.icon className="h-4 w-4" aria-hidden="true" />
                {t(item.labelKey)}
              </NavLink>
            ))}
          </nav>

          <LanguageSwitcher />

          <NotificationBell />

          <button
            type="button"
            onClick={signOut}
            className="rounded-lg p-2 text-white/80 transition hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber"
            aria-label={t('app.signOut')}
            title={t('app.signOut')}
          >
            <LogOut className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 pb-24 sm:pb-6">
        <Outlet />
      </main>

      {/* Thumb-reachable nav on small screens. */}
      <nav
        aria-label={t('nav.sections')}
        className={`fixed inset-x-0 bottom-0 z-20 border-t border-navy/10 bg-white ${
          mobileFirst ? 'sm:hidden' : 'md:hidden'
        }`}
      >
        <div className="mx-auto flex max-w-md">
          {items.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end
              className={({ isActive }) =>
                [
                  'flex flex-1 flex-col items-center gap-1 px-2 py-3 text-[11px] font-medium transition',
                  'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-amber',
                  isActive ? 'text-navy' : 'text-navy/50',
                ].join(' ')
              }
            >
              {({ isActive }) => (
                <>
                  <item.icon
                    className={`h-5 w-5 ${isActive ? 'text-amber' : ''}`}
                    aria-hidden="true"
                  />
                  {t(item.labelKey)}
                </>
              )}
            </NavLink>
          ))}
        </div>
      </nav>
    </div>
  );
}
