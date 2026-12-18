import { describe, expect, it } from 'vitest';
import type { CatalogItem } from '../api/types.js';
import { indexCatalog, itemNameOf } from './catalog.js';
import { countOf } from './text.js';

const BLANKET: CatalogItem = {
  itemId: 'BLANKET',
  nameEn: 'Blanket',
  nameHi: 'कंबल',
  names: { bn: 'কম্বল', mr: 'घोंगडी', te: 'దుప్పటి', ta: 'போர்வை', gu: 'ધાબળો' },
};

describe('item names by language', () => {
  it('picks the catalogue name for every supported language', () => {
    const name = (lang: string) => indexCatalog([BLANKET], lang).name('BLANKET');
    expect(name('en')).toBe('Blanket');
    expect(name('hi')).toBe('कंबल');
    expect(name('bn')).toBe('কম্বল');
    expect(name('mr')).toBe('घोंगडी');
    expect(name('te')).toBe('దుప్పటి');
    expect(name('ta')).toBe('போர்வை');
    expect(name('gu')).toBe('ધાબળો');
    // A regional tag resolves to its base language.
    expect(name('ta-IN')).toBe('போர்வை');
  });

  it('falls back to English when the catalogue has no name in that language', () => {
    const bare: CatalogItem = { itemId: 'SOCKS', nameEn: 'Socks', nameHi: 'मोज़े' };
    expect(indexCatalog([bare], 'ta').name('SOCKS')).toBe('Socks');
    expect(indexCatalog([bare], 'ta').name('UNKNOWN')).toBe('UNKNOWN');
  });

  it('reads the names a task carries, without a catalogue query', () => {
    const task = { itemNameEn: 'Blanket', itemNameHi: 'कंबल', itemNames: { gu: 'ધાબળો' } };
    expect(itemNameOf(task, 'gu')).toBe('ધાબળો');
    expect(itemNameOf(task, 'te')).toBe('Blanket');
    expect(itemNameOf(task, 'hi')).toBe('कंबल');
  });
});

describe('plurals never touch an Indian-language noun', () => {
  it('leaves the noun as given, even when no language is passed', () => {
    expect(countOf(15, 'போர்வை', 'ta')).toBe('15 போர்வை');
    expect(countOf(15, 'ધાબળો')).toBe('15 ધાબળો');
    expect(countOf(15, 'blanket')).toBe('15 blankets');
    // An English fallback name on a Tamil screen is not pluralised either.
    expect(countOf(15, 'blanket', 'ta')).toBe('15 blanket');
  });
});
