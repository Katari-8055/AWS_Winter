/**
 * Wording helpers, mirroring backend/src/core/text.ts.
 *
 * The reason this exists at all: "15 blanket" reads like a bug, and naive
 * pluralising turns socks into "sockss". A word already ending in s is left
 * alone, exactly as the server does it, so the same bundle is described the
 * same way on both sides.
 *
 * OTHER LANGUAGES. English pluralisation must not be applied to an Indian-
 * language noun: "कंबल" or "போர்வை" would come out as "कंबलs" / "போர்வைs".
 * The catalogue gives each name in the form to show, so outside English the
 * noun is left exactly as given. A noun with no Latin letter is left alone
 * too, whatever language is passed, because some callers do not pass one.
 */

export function plural(count: number, noun: string, language = 'en'): string {
  if (!language.startsWith('en')) return noun;
  if (!/[a-z]/i.test(noun)) return noun;
  if (count === 1) return noun;
  if (noun.endsWith('s')) return noun;
  return `${noun}s`;
}

export function countOf(count: number, noun: string, language = 'en'): string {
  return `${count} ${plural(count, noun, language)}`;
}
