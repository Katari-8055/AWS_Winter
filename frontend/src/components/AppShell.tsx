/**
 * The frame around every signed-in screen: the navy rail, the top bar, and the
 * thumb-reachable nav a phone gets instead of the rail.
 *
 * Volunteers are mobile-first (AGENTS.md UX rules), so below `lg` every role
 * gets the bottom bar rather than a hidden drawer. The sidebar is genuinely
 * display:none there, which also keeps a single accessible name per nav item.
 */

import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import {
  Boxes,
  Building2,
  ClipboardList,
  FlaskConical,
  Inbox,
  LayoutDashboard,
  MoreHorizontal,
  PackageCheck,
  Plus,
  ScrollText,
  Truck,
  UserPlus,
  Wrench,
  X,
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
   * Only what an admin account can actually carry out, one topic per page.
   *
   * The volunteer task board and the centre stock screen are not listed: the
   * API refuses both to an admin (GET /tasks is volunteer-only; GET
   * /centre/stock needs an org). The admin's own Stock page reads every centre
   * through GET /admin/stock instead.
   */
  admin: [
    { to: '/admin', labelKey: 'nav.overview', icon: LayoutDashboard },
    { to: '/admin/stock', labelKey: 'nav.stock', icon: Boxes },
    { to: '/admin/deliveries', labelKey: 'nav.deliveries', icon: Truck },
    { to: '/shelter', labelKey: 'nav.requests', icon: Inbox },
    { to: '/admin/registrations', labelKey: 'nav.registrations', icon: UserPlus },
    { to: '/admin/organisations', labelKey: 'nav.organisations', icon: Building2 },
    { to: '/admin/tools', labelKey: 'nav.demoTools', icon: Wrench },
    { to: '/proof-lab', labelKey: 'nav.proofLab', icon: FlaskConical },
  ],
};

/** A phone's bottom bar holds at most five (UX Pro Max: bottom-nav-limit). */
const BAR_SLOTS = 5;

function BarLink({ item, onClick }: { item: NavItem; onClick?: () => void }) {
  const { t } = useTranslation();
  return (
    <NavLink
      to={item.to}
      end
      {...(onClick ? { onClick } : {})}
      className={({ isActive }) =>
        [
          'flex min-h-[60px] flex-1 flex-col items-center justify-center gap-1 px-1 py-2 text-[11px] font-semibold transition',
          'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent-blue',
          isActive ? 'text-ink' : 'text-ink-soft',
        ].join(' ')
      }
    >
      {({ isActive }) => (
        <>
          <span
            className={`flex h-7 w-12 items-center justify-center rounded-full transition duration-200 ${
              isActive ? 'bg-navy text-amber' : ''
            }`}
          >
            <item.icon className="h-5 w-5" aria-hidden="true" />
          </span>
          <span className="max-w-full truncate">{t(item.labelKey)}</span>
        </>
      )}
    </NavLink>
  );
}

/**
 * The sections that do not fit the bar, as a sheet from the bottom edge.
 * Escape, the backdrop and choosing a section all close it.
 */
function MoreSheet({ items, onClose }: { items: readonly NavItem[]; onClose: () => void }) {
  const { t } = useTranslation();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-40 lg:hidden">
      <div
        className="wr-fade-in absolute inset-0 bg-navy/45"
        onClick={onClose}
        aria-hidden="true"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t('nav.more')}
        className="wr-sheet absolute inset-x-0 bottom-0 rounded-t-[20px] bg-surface px-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-3 shadow-lift"
      >
        <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-line-strong" aria-hidden="true" />
        <div className="flex items-center justify-between px-2 pb-2">
          <p className="wr-display text-lg text-ink">{t('nav.more')}</p>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('common.close')}
            className="flex h-11 w-11 cursor-pointer items-center justify-center rounded-control text-ink-soft hover:bg-ice hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-blue"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
        <ul className="grid grid-cols-2 gap-2">
          {items.map((item) => (
            <li key={item.to}>
              <NavLink
                to={item.to}
                end
                onClick={onClose}
                className={({ isActive }) =>
                  `flex min-h-[56px] items-center gap-3 rounded-control border px-3 text-sm font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-blue ${
                    isActive
                      ? 'border-amber/50 bg-amber/15 text-amber'
                      : 'border-line bg-surface-sunk text-ink'
                  }`
                }
              >
                <item.icon className="h-5 w-5 shrink-0" aria-hidden="true" />
                {t(item.labelKey)}
              </NavLink>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

export function AppShell() {
  const { t } = useTranslation();
  const { session, signOut } = useAuth();
  const { pathname } = useLocation();
  const [moreOpen, setMoreOpen] = useState(false);
  if (!session) return null;

  const items = NAV[session.role];
  const overflow = items.length > BAR_SLOTS;
  const barItems = overflow ? items.slice(0, BAR_SLOTS - 1) : items;
  const moreItems = overflow ? items.slice(BAR_SLOTS - 1) : [];
  const moreActive = moreItems.some((item) => item.to === pathname);

  return (
    <SearchProvider>
      <div className="min-h-full lg:grid lg:grid-cols-[280px_minmax(0,1fr)]">
        <aside className="hidden lg:sticky lg:top-0 lg:block lg:h-screen lg:overflow-hidden">
          <Sidebar
            items={items}
            roleLabel={t(`roles.${session.role}`)}
            name={session.name}
            onSignOut={signOut}
          />
        </aside>

        <div className="flex min-h-full min-w-0 flex-col">
          <TopBar name={session.name} role={session.role} onSignOut={signOut} />

          <main className="mx-auto w-full max-w-[1280px] flex-1 px-4 pb-32 pt-6 sm:pt-8 lg:px-10 lg:pb-14">
            {/* Keyed by path, so each screen arrives with the same short fade. */}
            <div key={pathname} className="wr-page">
              <Outlet />
            </div>
          </main>
        </div>
      </div>

      {/* Thumb-reachable nav on small screens. */}
      <nav
        aria-label={t('nav.sections')}
        className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md lg:hidden"
      >
        <div className="mx-auto flex max-w-lg">
          {barItems.map((item) => (
            <BarLink key={item.to} item={item} />
          ))}
          {overflow ? (
            <button
              type="button"
              onClick={() => setMoreOpen(true)}
              aria-expanded={moreOpen}
              aria-haspopup="dialog"
              className={`flex min-h-[60px] flex-1 cursor-pointer flex-col items-center justify-center gap-1 px-1 py-2 text-[11px] font-semibold transition focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent-blue ${
                moreActive ? 'text-ink' : 'text-ink-soft'
              }`}
            >
              <span
                className={`flex h-7 w-12 items-center justify-center rounded-full ${
                  moreActive ? 'bg-navy text-amber' : ''
                }`}
              >
                <MoreHorizontal className="h-5 w-5" aria-hidden="true" />
              </span>
              {t('nav.more')}
            </button>
          ) : null}
        </div>
      </nav>
      {moreOpen ? <MoreSheet items={moreItems} onClose={() => setMoreOpen(false)} /> : null}
    </SearchProvider>
  );
}
