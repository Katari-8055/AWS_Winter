/**
 * The top bar: search, alerts, language, and who you are signed in as.
 *
 * The sample-data label lives here (AGENTS.md rule 13) so it is on every
 * signed-in screen without each page repeating it.
 */

import { useTranslation } from 'react-i18next';
import { LogOut, Search, X } from 'lucide-react';
import type { Role } from '../api/types.js';
import { NotificationBell } from './NotificationBell.jsx';
import { LanguageSwitcher } from './LanguageSwitcher.jsx';
import { useSearchBox } from './SearchProvider.jsx';

/** Initials for the avatar. Two at most, from whatever the token's name is. */
function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  const first = parts[0]?.[0] ?? '';
  const last = parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? '') : '';
  return (first + last).toUpperCase();
}

export function TopBar({
  name,
  role,
  onSignOut,
}: {
  name: string;
  role: Role;
  onSignOut: () => void;
}) {
  const { t } = useTranslation();
  const { query, setQuery, placeholder } = useSearchBox();

  return (
    <header className="sticky top-0 z-30 border-b border-line/70 bg-app-to/85 backdrop-blur-md">
      <div className="mx-auto flex max-w-[1240px] items-center gap-3 px-4 py-3 lg:px-8">
        {/* Only rendered where it has something real to filter. */}
        {placeholder ? (
          <div className="relative min-w-0 flex-1 sm:max-w-sm">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-soft"
              aria-hidden="true"
            />
            <input
              type="search"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
              }}
              placeholder={placeholder}
              aria-label={placeholder}
              className="h-11 w-full rounded-full border border-line bg-surface pl-9 pr-9 text-sm text-ink shadow-sm transition placeholder:text-ink-soft/80 focus:border-accent-blue/50 focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-blue"
            />
            {query ? (
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                }}
                aria-label={t('shell.clearSearch')}
                className="absolute right-2 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full text-ink-soft transition hover:bg-ice hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-blue"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            ) : null}
          </div>
        ) : (
          <div className="min-w-0 flex-1" />
        )}

        <div className="flex shrink-0 items-center gap-2">
          <LanguageSwitcher tone="light" />
          <NotificationBell />

          <div className="flex items-center gap-2.5 rounded-full border border-line bg-surface py-1 pl-1 pr-1 sm:pr-3">
            <span
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-nav-from to-nav-to text-xs font-bold text-white"
              aria-hidden="true"
            >
              {initialsOf(name)}
            </span>
            <span className="hidden min-w-0 leading-tight sm:block">
              <span className="block truncate text-sm font-semibold text-ink">{name}</span>
              <span className="block truncate text-[11px] text-ink-soft">
                {t(`roles.${role}`)} · {t('app.sampleData')}
              </span>
            </span>
          </div>

          {/*
            The sidebar carries Sign out on a desktop, but it is display:none
            on a phone - so the only way out must also live up here.
          */}
          <button
            type="button"
            onClick={onSignOut}
            aria-label={t('app.signOut')}
            title={t('app.signOut')}
            className="flex h-11 w-11 items-center justify-center rounded-full border border-line bg-surface text-ink-soft transition hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-blue lg:hidden"
          >
            <LogOut className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
      </div>
    </header>
  );
}
