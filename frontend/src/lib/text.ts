/**
 * Wording helpers, mirroring backend/src/core/text.ts.
 *
 * The reason this exists at all: "15 blanket" reads like a bug, and naive
 * pluralising turns socks into "sockss". A word already ending in s is left
 * alone, exactly as the server does it, so the same bundle is described the
 * same way on both sides.
 *
 * HINDI. English pluralisation must not be applied to a Hindi noun: "कंबल"
 * pluralised by this function would read "कंबलs". The nouns in the catalogue -
 * कंबल, जैकेट, स्वेटर, मोज़े - are unchanged in the plural, so the honest rule
 * is to leave a Hindi noun exactly as the catalogue gives it.
 */

export function plural(count: number, noun: string, language = 'en'): string {
  if (language.startsWith('hi')) return noun;
  if (count === 1) return noun;
  if (noun.endsWith('s')) return noun;
  return `${noun}s`;
}

export function countOf(count: number, noun: string, language = 'en'): string {
  return `${count} ${plural(count, noun, language)}`;
}
