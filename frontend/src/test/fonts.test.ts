/**
 * Phase 9 (Amplify deploy fix): the self-hosted fonts.
 *
 * The Amplify build failed with EMFILE: index.css imported each fontsource
 * package's per-weight file, which pulls EVERY subset (woff2 + woff each), and
 * Vite resolved all 166 url()s at once. Now only each script's own subset is
 * imported. This pins that, and that no UI language lost its font doing it.
 *
 * jsdom cannot render glyphs, so this checks the CSS contract a browser uses
 * to pick a font: the family is in the stack, a face exists for the weights
 * the UI uses, and its unicode-range covers the characters the translation
 * really contains (e.g. hi.json's Devanagari -> 'Noto Sans Devanagari').
 */

import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const HERE = dirname(fileURLToPath(import.meta.url));
const SRC = resolve(HERE, '..');
const NODE_MODULES = resolve(SRC, '../../node_modules');
const INDEX_CSS = readFileSync(resolve(SRC, 'index.css'), 'utf8');
const FONTS_CSS = readFileSync(resolve(SRC, 'fonts.css'), 'utf8');
const DISPLAY_CSS = readFileSync(resolve(SRC, 'display-font.css'), 'utf8');

/** UI language -> the Noto script that draws it (en is drawn by Plus Jakarta Sans). */
const SCRIPT_OF: Record<string, { script: string; family: string } | null> = {
  en: null,
  hi: { script: 'devanagari', family: 'Noto Sans Devanagari' },
  mr: { script: 'devanagari', family: 'Noto Sans Devanagari' },
  bn: { script: 'bengali', family: 'Noto Sans Bengali' },
  te: { script: 'telugu', family: 'Noto Sans Telugu' },
  ta: { script: 'tamil', family: 'Noto Sans Tamil' },
  gu: { script: 'gujarati', family: 'Noto Sans Gujarati' },
};
const WEIGHTS = ['400', '600', '700'];

const imports = [...INDEX_CSS.matchAll(/@import\s+'([^']+)'/g)]
  .map((m) => m[1]!)
  .filter((i) => i !== 'tailwindcss');

interface Face {
  family: string;
  weight: string;
  /** e.g. @fontsource/noto-sans-tamil/files/noto-sans-tamil-tamil-400-normal.woff2 */
  file: string;
  range: string;
}

/** The @font-face rules declared in src/fonts.css. */
const faces: Face[] = FONTS_CSS.split('@font-face')
  .slice(1)
  .map((block) => ({
    family: /font-family:\s*'([^']+)'/.exec(block)![1]!,
    weight: /font-weight:\s*(\d+)/.exec(block)![1]!,
    file: /url\('([^']+)'\)/.exec(block)![1]!,
    range: /unicode-range:\s*([^;]+);/.exec(block)![1]!.trim(),
  }));

function cssOf(spec: string): string {
  // A bare package import means its package.json "main"/index.css.
  const file = spec.endsWith('.css') ? spec : `${spec}/index.css`;
  return readFileSync(resolve(NODE_MODULES, file), 'utf8');
}

/** [start, end] code point pairs from every unicode-range in a CSS file. */
function ranges(css: string): [number, number][] {
  const out: [number, number][] = [];
  for (const m of css.matchAll(/unicode-range:\s*([^;]+);/g)) {
    for (const part of m[1]!.split(',')) {
      const r = /U\+([0-9A-F]+)(?:-([0-9A-F]+))?/i.exec(part.trim());
      if (r) out.push([parseInt(r[1]!, 16), parseInt(r[2] ?? r[1]!, 16)]);
    }
  }
  return out;
}

/** Every string value in a nested translation object. */
function strings(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  if (value && typeof value === 'object') return Object.values(value).flatMap(strings);
  return [];
}

describe('self-hosted fonts (Phase 9)', () => {
  it('has a font mapping for every UI language that ships', () => {
    const locales = readdirSync(resolve(SRC, 'i18n/locales')).map((f) => f.replace(/\.json$/, ''));
    expect(locales.sort()).toEqual(Object.keys(SCRIPT_OF).sort());
  });

  it('imports only Plus Jakarta Sans and our own font files, never a fontsource weight file', () => {
    expect(imports).toEqual([
      '@fontsource-variable/plus-jakarta-sans',
      './fonts.css',
      './display-font.css',
    ]);
    expect(FONTS_CSS).not.toMatch(/@import/);
    expect(DISPLAY_CSS).not.toMatch(/@import/);
  });

  it('declares the display face (Fraunces) once, Latin woff2 only, exactly as fontsource does', () => {
    const blocks = DISPLAY_CSS.split('@font-face').slice(1);
    expect(blocks).toHaveLength(1);
    const block = blocks[0]!;
    const file = /url\('([^']+)'\)/.exec(block)![1]!;
    expect(file).toBe('@fontsource-variable/fraunces/files/fraunces-latin-wght-normal.woff2');
    expect(existsSync(resolve(NODE_MODULES, file))).toBe(true);
    const source = cssOf('@fontsource-variable/fraunces')
      .split('@font-face')
      .find((b) => b.includes('fraunces-latin-wght-normal.woff2'))!;
    expect(/unicode-range:\s*([^;]+);/.exec(block)![1]!.trim()).toBe(
      /unicode-range:\s*([^;]+);/.exec(source)![1]!.trim(),
    );
    expect(block).toContain("font-family: 'Fraunces Variable'");
  });

  it('declares each face exactly as fontsource does: same woff2 file, same unicode-range', () => {
    expect(faces.length).toBe(17); // Inter 2 + 5 Noto scripts x 3 weights
    for (const face of faces) {
      expect(face.file, face.file).toMatch(
        /^@fontsource\/[a-z-]+\/files\/[a-z-]+-\d{3}-normal\.woff2$/,
      );
      expect(existsSync(resolve(NODE_MODULES, face.file)), face.file).toBe(true);
      // fontsource's per-weight CSS declares every subset WITH its unicode-range.
      const [, pkg] = /^@fontsource\/([a-z-]+)\//.exec(face.file)!;
      const source = cssOf(`@fontsource/${pkg}/${face.weight}.css`)
        .split('@font-face')
        .find((b) => b.includes(face.file.split('/files/')[1]!));
      expect(source, `${face.file} in fontsource ${face.weight}.css`).toBeDefined();
      expect(face.range, face.file).toBe(/unicode-range:\s*([^;]+);/.exec(source!)![1]!.trim());
      expect(source).toContain(`font-family: '${face.family}'`);
    }
  });

  it('stays far below the url() count that broke the Amplify build (166)', () => {
    const urls =
      (cssOf('@fontsource-variable/plus-jakarta-sans').match(/url\(/g)?.length ?? 0) +
      (FONTS_CSS.match(/url\(/g)?.length ?? 0) +
      (DISPLAY_CSS.match(/url\(/g)?.length ?? 0);
    expect(urls).toBeLessThanOrEqual(25);
  });

  it('keeps Inter as a Latin fallback behind Plus Jakarta Sans, 400 and 700 only', () => {
    const stack = /--font-sans:\s*([^;]+);/.exec(INDEX_CSS)![1]!;
    expect(stack.indexOf('Plus Jakarta Sans Variable')).toBeLessThan(stack.indexOf("'Inter'"));
    expect(faces.filter((f) => f.family === 'Inter').map((f) => f.weight)).toEqual(['400', '700']);
  });

  for (const [lang, target] of Object.entries(SCRIPT_OF)) {
    if (!target) continue;
    it(`${lang}: '${target.family}' is in the stack, at 400/600/700, covering every ${target.script} character in ${lang}.json`, () => {
      const stack = /--font-sans:\s*([^;]+);/.exec(INDEX_CSS)![1]!;
      expect(stack).toContain(`'${target.family}'`);

      const own = faces.filter((f) => f.family === target.family);
      expect(own.map((f) => f.weight)).toEqual(WEIGHTS);

      const text = strings(
        JSON.parse(readFileSync(resolve(SRC, `i18n/locales/${lang}.json`), 'utf8')),
      );
      // The script's own letters, matras and digits (everything from U+0900 up).
      const scriptChars = new Set([...text.join('')].filter((c) => c.codePointAt(0)! >= 0x0900));
      expect(scriptChars.size, `${lang}.json has ${target.script} text`).toBeGreaterThan(20);

      for (const face of own) {
        expect(face.file).toContain(`-${target.script}-${face.weight}-normal.woff2`);
        const covered = ranges(`unicode-range: ${face.range};`);
        const missing = [...scriptChars].filter(
          (c) =>
            !covered.some(([a, b]) => c.codePointAt(0)! >= a && c.codePointAt(0)! <= b) &&
            // General punctuation and symbols (dashes, quotes, arrows): drawn by Jakarta or the system.
            !(c.codePointAt(0)! >= 0x2000 && c.codePointAt(0)! <= 0x2bff),
        );
        expect(missing, `${face.file} misses ${missing.join(' ')}`).toEqual([]);
      }
    });
  }
});
