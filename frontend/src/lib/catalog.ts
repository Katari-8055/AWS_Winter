/**
 * Item names, in the language the user is reading.
 *
 * The names are NOT defined here. They come from `GET /catalog`, which serves
 * the catalogue rows the API validates every request against (AGENTS.md: item
 * names come from the catalog: nameEn, nameHi, and `names` for bn, mr, te, ta,
 * gu). A language the catalogue has no name for falls back to English. This file used to hold a
 * hand-mirrored copy of that list, which meant the Hindi names existed twice
 * and could drift from the rows that actually matter.
 *
 * Falling back to the itemId is deliberate: `JACKET-L` is readable, and it never
 * lies about what the bundle is.
 */

import type { CatalogItem } from '../api/types.js';

/**
 * A payload that already carries both catalogue names, as every task does.
 * Using them avoids a second query on the busiest screen in the app.
 */
export interface NamedItem {
  itemNameEn: string;
  itemNameHi: string;
  itemNames?: Record<string, string>;
}

/** The two-letter base of a language tag: 'hi-IN' -> 'hi'. */
const baseOf = (language: string) => language.slice(0, 2).toLowerCase();

/** Picks a name for `language` from the catalogue's columns, else English. */
export function pickName(
  names: { en: string; hi: string; more?: Record<string, string> | undefined },
  language: string,
): string {
  const code = baseOf(language);
  if (code === 'en') return names.en;
  if (code === 'hi') return names.hi || names.en;
  return names.more?.[code] || names.en;
}

export function itemNameOf(item: NamedItem, language: string): string {
  return pickName({ en: item.itemNameEn, hi: item.itemNameHi, more: item.itemNames }, language);
}

export interface CatalogIndex {
  items: CatalogItem[];
  /** The item's name in the active language, or the id if it is unknown. */
  name: (itemId: string) => string;
  /** The same name, lower-cased for mid-sentence use. Indian scripts are unaffected. */
  lower: (itemId: string) => string;
  /** True once the names have arrived; until then `name` returns ids. */
  ready: boolean;
}

export function indexCatalog(items: CatalogItem[] | undefined, language: string): CatalogIndex {
  const list = items ?? [];
  const byId = new Map(list.map((item) => [item.itemId, item]));
  const name = (itemId: string): string => {
    const item = byId.get(itemId);
    if (!item) return itemId;
    // A language with no name yet falls back to English rather than blank.
    return pickName({ en: item.nameEn, hi: item.nameHi, more: item.names }, language) || itemId;
  };

  return {
    items: list,
    name,
    lower: (itemId: string) => name(itemId).toLowerCase(),
    ready: list.length > 0,
  };
}
