/**
 * Item names, in the language the user is reading.
 *
 * The names are NOT defined here. They come from `GET /catalog`, which serves
 * the catalogue rows the API validates every request against (AGENTS.md: item
 * names come from the catalog, nameEn/nameHi). This file used to hold a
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
}

export function itemNameOf(item: NamedItem, language: string): string {
  return language.startsWith('hi') ? item.itemNameHi || item.itemNameEn : item.itemNameEn;
}

export interface CatalogIndex {
  items: CatalogItem[];
  /** The item's name in the active language, or the id if it is unknown. */
  name: (itemId: string) => string;
  /** The same name, lower-cased for mid-sentence use. Devanagari is unaffected. */
  lower: (itemId: string) => string;
  /** True once the names have arrived; until then `name` returns ids. */
  ready: boolean;
}

export function indexCatalog(items: CatalogItem[] | undefined, language: string): CatalogIndex {
  const list = items ?? [];
  const byId = new Map(list.map((item) => [item.itemId, item]));
  const hindi = language.startsWith('hi');

  const name = (itemId: string): string => {
    const item = byId.get(itemId);
    if (!item) return itemId;
    // An item with no Hindi name yet falls back to English rather than blank.
    return (hindi ? item.nameHi || item.nameEn : item.nameEn) || itemId;
  };

  return {
    items: list,
    name,
    lower: (itemId: string) => name(itemId).toLowerCase(),
    ready: list.length > 0,
  };
}
