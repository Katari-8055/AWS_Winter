/**
 * Wording helpers for the activity feed and notifications. Pure string work.
 *
 * Item names come from the catalog, where a size is part of the id and the name
 * ("Jacket (L)", "Socks"). Naive pluralisation would produce "sockss", so a word
 * already ending in s is left alone. That covers every item in the catalog; it is
 * deliberately not a general English pluraliser.
 */

export function plural(count: number, noun: string): string {
  if (count === 1) return noun;
  if (noun.endsWith('s')) return noun;
  return `${noun}s`;
}

/** "30 blankets", "1 blanket", "12 socks". */
export function countOf(count: number, noun: string): string {
  return `${count} ${plural(count, noun)}`;
}
