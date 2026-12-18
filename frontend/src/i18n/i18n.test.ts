/**
 * Every bundle must stay in step with English.
 *
 * A missing key does not crash: i18next quietly falls back to English, so a
 * Tamil or Hindi screen would show a stray English sentence and nobody would
 * notice until a judge did. These tests are the thing that notices, for each
 * of the six non-English languages.
 */

import { describe, expect, it } from 'vitest';
import en from './locales/en.json';
import hi from './locales/hi.json';
import bn from './locales/bn.json';
import mr from './locales/mr.json';
import te from './locales/te.json';
import ta from './locales/ta.json';
import gu from './locales/gu.json';
import { DEFAULT_LANGUAGE, initI18n, isLanguageCode, LANGUAGES, storedLanguage } from './index.js';

type Tree = { [key: string]: string | Tree };

function flatten(tree: Tree, prefix = ''): string[] {
  return Object.entries(tree).flatMap(([key, value]) =>
    typeof value === 'string' ? [`${prefix}${key}`] : flatten(value, `${prefix}${key}.`),
  );
}

function entries(tree: Tree, prefix = ''): [string, string][] {
  return Object.entries(tree).flatMap(([key, value]) =>
    typeof value === 'string'
      ? ([[`${prefix}${key}`, value]] as [string, string][])
      : entries(value, `${prefix}${key}.`),
  );
}

/** `{{name}}` placeholders, which must match or an interpolation renders empty. */
function placeholders(value: string): string[] {
  return [...value.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1] as string).sort();
}

/** Each bundle, with the Unicode block its own script lives in. */
const BUNDLES: [string, Tree, RegExp][] = [
  ['hi', hi as Tree, /[\u0900-\u097F]/],
  ['bn', bn as Tree, /[\u0980-\u09FF]/],
  ['mr', mr as Tree, /[\u0900-\u097F]/],
  ['te', te as Tree, /[\u0C00-\u0C7F]/],
  ['ta', ta as Tree, /[\u0B80-\u0BFF]/],
  ['gu', gu as Tree, /[\u0A80-\u0AFF]/],
];

/*
 * Allowed to match English: a value with no words in it at all. `detailTitle`
 * is "{{count}} × {{item}}" everywhere, which is not an untranslated string, it
 * is punctuation around two placeholders.
 */
const NO_WORDS = new Set(['requests.detailTitle']);

describe('translation bundles', () => {
  const enKeys = flatten(en as Tree).sort();
  const enEntries = new Map(entries(en as Tree));

  describe.each(BUNDLES)('%s', (code, bundle, script) => {
    it('has exactly the same keys as English', () => {
      const keys = flatten(bundle).sort();
      expect(
        keys.filter((k) => !enKeys.includes(k)),
        `keys only in ${code}`,
      ).toEqual([]);
      expect(
        enKeys.filter((k) => !keys.includes(k)),
        `keys missing from ${code}`,
      ).toEqual([]);
    });

    it('uses the same interpolation placeholders', () => {
      for (const [key, value] of entries(bundle)) {
        expect(placeholders(value), `placeholders differ at ${code}:${key}`).toEqual(
          placeholders(enEntries.get(key) ?? ''),
        );
      }
    });

    it('has no value left as its English original', () => {
      const copied = entries(bundle)
        .filter(([key, value]) => !NO_WORDS.has(key) && value === enEntries.get(key))
        .map(([key]) => key);
      expect(copied, `these ${code} values are still the English text`).toEqual([]);
    });

    it('is written in its own script, with Latin digits only', () => {
      for (const [key, value] of entries(bundle)) {
        if (NO_WORDS.has(key)) continue;
        expect(value, `${code}:${key} is not in its script`).toMatch(script);
        // Numerals stay 0-9 in every language, so figures are easy to check.
        expect(value, `${code}:${key} uses native digits`).not.toMatch(
          /[\u0966-\u096F\u09E6-\u09EF\u0AE6-\u0AEF\u0BE6-\u0BEF\u0C66-\u0C6F]/,
        );
      }
    });
  });

  it('actually switches language at runtime', async () => {
    const i18n = await initI18n('en');
    expect(i18n.t('nav.taskBoard')).toBe('Task board');

    await i18n.changeLanguage('hi');
    expect(i18n.t('nav.taskBoard')).toBe('कार्य सूची');
    expect(document.documentElement.lang).toBe('hi');

    await i18n.changeLanguage('ta');
    expect(i18n.t('nav.taskBoard')).toBe('பணிப் பட்டியல்');
    expect(document.documentElement.lang).toBe('ta');

    await i18n.changeLanguage('en');
    expect(document.documentElement.lang).toBe('en');
  });

  it('starts a first visit in English, and remembers a choice after that', () => {
    window.localStorage.removeItem('winterrelief.lang');
    expect(DEFAULT_LANGUAGE).toBe('en');
    expect(storedLanguage()).toBe('en');

    window.localStorage.setItem('winterrelief.lang', 'gu');
    expect(storedLanguage()).toBe('gu');

    // Anything unrecognised falls back to English rather than a blank screen.
    window.localStorage.setItem('winterrelief.lang', 'fr');
    expect(storedLanguage()).toBe('en');
    window.localStorage.removeItem('winterrelief.lang');
  });

  it('knows which language codes exist, English first as the default', () => {
    expect(LANGUAGES.map((l) => l.code)).toEqual(['en', 'hi', 'bn', 'mr', 'te', 'ta', 'gu']);
    expect(isLanguageCode('hi')).toBe(true);
    expect(isLanguageCode('ta')).toBe(true);
    expect(isLanguageCode('fr')).toBe(false);
    expect(isLanguageCode(null)).toBe(false);
  });
});
