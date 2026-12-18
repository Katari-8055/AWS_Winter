/**
 * The frame around every signed-in screen: the navy rail, the top bar, and the
 * thumb-reachable nav a phone gets instead of the rail.
 *
 * Volunteers are mobile-first (AGENTS.md UX rules), so below `lg` every role
 * gets the bottom bar rather than a hidden drawer. The sidebar is genuinely
 * display:none there, which also keeps a single accessible name per nav item.
 */

import { useTranslation } from 'react-i18next';
import { NavLink, Outlet } from 'react-router-dom';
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
import { Sidebar, type NavItem } from './Sidebar.jsx';
import { TopBar } from './TopBar.jsx';
import { SearchProvider } from './SearchProvider.jsx';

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
  /*
   * Only what an admin account can actually carry out.
   *
   * The task board and the stock screens used to be listed here, but the API
   * refuses both to an admin - GET /tasks is volunteer-only, and
   * GET /centre/stock has no org to read for an account that belongs to none.
   * A nav item that can only ever end in a red box is worse than no nav item,
   * so they are gone. Requests stays: an admin genuinely sees every shelter's.
   */
  admin: [
    { to: '/admin', labelKey: 'nav.overview', icon: LayoutDashboard },
    { to: '/shelter', labelKey: 'nav.requests', icon: Inbox },
    { to: '/proof-lab', labelKey: 'nav.proofLab', icon: FlaskConical },
  ],
};

export function AppShell() {
  const { t } = useTranslation();
  const { session, signOut } = useAuth();
  if (!session) return null;

  const items = NAV[session.role];

  return (
    <SearchProvider>
      <div className="min-h-full lg:grid lg:grid-cols-[272px_minmax(0,1fr)]">
        <aside className="hidden lg:sticky lg:top-0 lg:block lg:h-screen lg:overflow-hidden">
          <Sidebar items={items} roleLabel={t(`roles.${session.role}`)} onSignOut={signOut} />
        </aside>

        <div className="flex min-h-full min-w-0 flex-col">
          <TopBar name={session.name} role={session.role} onSignOut={signOut} />

          <main className="mx-auto w-full max-w-[1240px] flex-1 px-4 pb-28 pt-6 lg:px-8 lg:pb-12">
            <Outlet />
          </main>
        </div>
      </div>

      {/* Thumb-reachable nav on small screens. */}
      <nav
        aria-label={t('nav.sections')}
        className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface/95 backdrop-blur-md lg:hidden"
      >
        <div className="mx-auto flex max-w-md">
          {items.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end
              className={({ isActive }) =>
                [
                  'flex min-h-[56px] flex-1 flex-col items-center justify-center gap-1 px-2 py-2 text-[11px] font-semibold transition',
                  'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent-blue',
                  isActive ? 'text-ink' : 'text-ink-soft',
                ].join(' ')
              }
            >
              {({ isActive }) => (
                <>
                  <span
                    className={`flex h-7 w-10 items-center justify-center rounded-full transition ${
                      isActive ? 'bg-amber/20 text-[#8a5200]' : ''
                    }`}
                  >
                    <item.icon className="h-5 w-5" aria-hidden="true" />
                  </span>
                  {t(item.labelKey)}
                </>
              )}
            </NavLink>
          ))}
        </div>
      </nav>
    </SearchProvider>
  );
}
