import { describe, expect, it } from 'vitest';
import { countOf, plural } from './text.js';

describe('plural', () => {
  it('leaves a single item alone', () => {
    expect(countOf(1, 'blanket')).toBe('1 blanket');
  });

  it('pluralises more than one', () => {
    expect(countOf(15, 'blanket')).toBe('15 blankets');
    expect(countOf(0, 'jacket')).toBe('0 jackets');
  });

  it('does not turn socks into sockss', () => {
    expect(plural(5, 'socks')).toBe('socks');
    expect(countOf(5, 'socks')).toBe('5 socks');
  });
});
