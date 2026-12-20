import { describe, expect, it } from 'vitest';
import { initialsOf } from './TopBar.js';

describe('initialsOf', () => {
  it('skips words that do not start with a letter, like "(sample)"', () => {
    expect(initialsOf('Demo Centre Staff (sample)')).toBe('DS');
  });

  it('takes the first and last word', () => {
    expect(initialsOf('asha rao')).toBe('AR');
    expect(initialsOf('Asha')).toBe('A');
  });

  it('works for a name in another script', () => {
    expect(initialsOf('आशा राव')).toBe('आर');
  });

  it('falls back to "?" when nothing is usable', () => {
    expect(initialsOf('   ')).toBe('?');
    expect(initialsOf('(sample)')).toBe('?');
  });
});
