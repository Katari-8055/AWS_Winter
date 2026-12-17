/**
 * The top bar's search box, and the pages it filters.
 *
 * There is no search endpoint, and a box that does nothing is worse than no
 * box at all - so this filters rows the page has ALREADY fetched, in the
 * browser, and nothing else. A screen with nothing to filter calls
 * `useSearchable` with nothing, and the box is not rendered there at all.
 */

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

interface SearchState {
  query: string;
  setQuery: (next: string) => void;
  /** What the current screen can filter, or null when it cannot filter. */
  placeholder: string | null;
  register: (placeholder: string | null) => void;
}

const SearchContext = createContext<SearchState | undefined>(undefined);

export function SearchProvider({ children }: { children: ReactNode }) {
  const [query, setQuery] = useState('');
  const [placeholder, setPlaceholder] = useState<string | null>(null);

  const register = useCallback((next: string | null) => {
    setPlaceholder(next);
    // A query typed on one screen must not silently filter the next one.
    if (next === null) setQuery('');
  }, []);

  const value = useMemo(
    () => ({ query, setQuery, placeholder, register }),
    [query, placeholder, register],
  );

  return <SearchContext.Provider value={value}>{children}</SearchContext.Provider>;
}

/** For the top bar. */
export function useSearchBox(): SearchState {
  const ctx = useContext(SearchContext);
  return (
    ctx ?? {
      query: '',
      setQuery: () => undefined,
      placeholder: null,
      register: () => undefined,
    }
  );
}

/**
 * For a screen that can filter its own rows: declares the placeholder while it
 * is mounted and hands back the current query, trimmed and lower-cased.
 */
export function useSearchable(placeholder: string): string {
  const { query, register } = useSearchBox();

  useEffect(() => {
    register(placeholder);
    return () => {
      register(null);
    };
  }, [placeholder, register]);

  return query.trim().toLowerCase();
}

/** True when `haystack` contains the search term. An empty term matches all. */
export function matches(term: string, ...haystack: (string | number | undefined)[]): boolean {
  if (!term) return true;
  return haystack.some((part) => part !== undefined && String(part).toLowerCase().includes(term));
}
