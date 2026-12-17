/**
 * The two bundles must stay in step.
 *
 * A missing Hindi key does not crash: i18next quietly falls back to English, so
 * a Hindi screen would show a stray English sentence and nobody would notice
 * until a judge did. This test is the thing that notices.
 */

import { describe, expect, it } from 'vitest';
import en from './locales/en.json';
import hi from './locales/hi.json';
import { initI18n, isLanguageCode, LANGUAGES } from './index.js';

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

describe('translation bundles', () => {
  const enKeys = flatten(en as Tree).sort();
  const hiKeys = flatten(hi as Tree).sort();

  it('have exactly the same keys', () => {
    expect(
      hiKeys.filter((k) => !enKeys.includes(k)),
      'keys only in Hindi',
    ).toEqual([]);
    expect(
      enKeys.filter((k) => !hiKeys.includes(k)),
      'keys missing from Hindi',
    ).toEqual([]);
  });

  it('use the same interpolation placeholders in both languages', () => {
    const enEntries = new Map(entries(en as Tree));
    for (const [key, value] of entries(hi as Tree)) {
      expect(placeholders(value), `placeholders differ at ${key}`).toEqual(
        placeholders(enEntries.get(key) ?? ''),
      );
    }
  });

  it('has no untranslated Hindi string left as its English original', () => {
    const enEntries = new Map(entries(en as Tree));
    /*
     * Allowed to match: a value with no words in it at all. `detailTitle` is
     * "{{count}} × {{item}}" in both, which is not an untranslated string, it is
     * punctuation around two placeholders.
     */
    const allowed = new Set(['requests.detailTitle']);
    const copied = entries(hi as Tree)
      .filter(([key, value]) => !allowed.has(key) && value === enEntries.get(key))
      .map(([key]) => key);

    expect(copied, 'these Hindi values are still the English text').toEqual([]);
  });

  it('actually switches language at runtime', async () => {
    const i18n = await initI18n('en');
    expect(i18n.t('nav.taskBoard')).toBe('Task board');

    await i18n.changeLanguage('hi');
    expect(i18n.t('nav.taskBoard')).toBe('कार्य सूची');
    expect(document.documentElement.lang).toBe('hi');

    await i18n.changeLanguage('en');
    expect(document.documentElement.lang).toBe('en');
  });

  it('knows which language codes exist', () => {
    expect(LANGUAGES.map((l) => l.code)).toEqual(['en', 'hi']);
    expect(isLanguageCode('hi')).toBe(true);
    expect(isLanguageCode('fr')).toBe(false);
    expect(isLanguageCode(null)).toBe(false);
  });
});
