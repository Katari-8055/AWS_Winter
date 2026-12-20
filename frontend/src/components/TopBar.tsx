/**
 * The top bar (Phase 11): slim. Search where a screen can filter, then
 * language and alerts. On a desktop the person and Sign out live at the foot
 * of the rail; on a phone the rail is gone, so the mark, the person and the
 * way out come up here.
 *
 * The sample-data label stays on every signed-in screen (AGENTS.md rule 13):
 * in the rail's profile card on a desktop, under the name here on a phone.
 */

import { useTranslation } from 'react-i18next';
import { LogOut, Search, Snowflake, X } from 'lucide-react';
import type { Role } from '../api/types.js';
import { NotificationBell } from './NotificationBell.jsx';
import { LanguageSwitcher } from './LanguageSwitcher.jsx';
import { useSearchBox } from './SearchProvider.jsx';

/**
 * Initials for the avatar. Two at most, from whatever the token's name is.
 * Only words that start with a letter count, so "Demo Centre Staff (sample)"
 * is "DS", not "D(".
 */
export function initialsOf(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter((part) => /^\p{L}/u.test(part));
  if (parts.length === 0) return '?';
  const first = parts[0]?.[0] ?? '';
  const last = parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? '') : '';
  return (first + last).toUpperCase();
}

function SearchBox() {
  const { t } = useTranslation();
  const { query, setQuery, placeholder } = useSearchBox();
  if (!placeholder) return null;
  return (
    <div className="relative min-w-0 flex-1 sm:max-w-md">
      <Search
        className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-faint"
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
        className="h-11 w-full rounded-control border border-line bg-surface pl-10 pr-10 text-sm text-ink transition placeholder:text-ink-faint focus:border-accent-blue/50 focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-blue"
      />
      {query ? (
        <button
          type="button"
          onClick={() => {
            setQuery('');
          }}
          aria-label={t('shell.clearSearch')}
          className="absolute right-1.5 top-1/2 flex h-8 w-8 -translate-y-1/2 cursor-pointer items-center justify-center rounded-control text-ink-soft transition hover:bg-ice hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-blue"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      ) : null}
    </div>
  );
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
  const { placeholder } = useSearchBox();

  return (
    <header className="sticky top-0 z-30 border-b border-line bg-frost/90 backdrop-blur-md">
      <div className="mx-auto flex max-w-[1280px] items-center gap-3 px-4 py-3 lg:px-10">
        {/* Phone: the mark and the person, since the rail is not there. */}
        <div className="flex min-w-0 items-center gap-2.5 lg:hidden">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-control bg-navy text-amber">
            <Snowflake className="h-[18px] w-[18px]" aria-hidden="true" />
          </span>
          <span className="min-w-0 leading-tight">
            <span className="block truncate text-sm font-semibold text-ink">{name}</span>
            <span className="block truncate text-[11px] text-ink-soft">
              {t(`roles.${role}`)} · {t('app.sampleData')}
            </span>
          </span>
        </div>

        <div className="hidden min-w-0 flex-1 lg:flex">
          <SearchBox />
        </div>
        <div className="min-w-0 flex-1 lg:hidden" />

        <div className="flex shrink-0 items-center gap-2">
          <LanguageSwitcher tone="light" />
          <NotificationBell />
          {/*
            The rail carries Sign out on a desktop, but it is display:none
            on a phone - so the only way out must also live up here.
          */}
          <button
            type="button"
            onClick={onSignOut}
            aria-label={t('app.signOut')}
            title={t('app.signOut')}
            className="flex h-11 w-11 cursor-pointer items-center justify-center rounded-control border border-line bg-surface text-ink-soft transition hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-blue lg:hidden"
          >
            <LogOut className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Phone: the search gets its own row instead of squeezing the name. */}
      {placeholder ? (
        <div className="flex px-4 pb-3 lg:hidden">
          <SearchBox />
        </div>
      ) : null}
    </header>
  );
}
