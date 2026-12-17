/**
 * Proves the hexagonal boundary is actually enforced (AGENTS.md rule 5).
 *
 * A comment in a config file is not enforcement. This test writes a file into
 * src/core that breaks each rule, lints it through the ESLint API, and asserts
 * the violation is reported. If someone deletes the rules, these tests fail.
 */

import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';
import { afterEach, describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, '../..');
const coreDir = resolve(repoRoot, 'backend/src/core');

/** Not dot-prefixed: ESLint skips dotfiles. Excluded from git and tsconfig via *.tmp.ts. */
const tmpFile = join(coreDir, 'boundary-check.tmp.ts');

async function lintInCore(source: string): Promise<ESLint.LintResult> {
  mkdirSync(coreDir, { recursive: true });
  writeFileSync(tmpFile, source, 'utf8');
  const eslint = new ESLint({ cwd: repoRoot });
  const results = await eslint.lintFiles([tmpFile]);
  const result = results[0];
  if (!result) throw new Error('ESLint returned no result for the fixture');
  return result;
}

function ruleIds(result: ESLint.LintResult): string[] {
  return result.messages.map((m) => m.ruleId ?? 'fatal');
}

afterEach(() => {
  rmSync(tmpFile, { force: true });
});

describe('core boundary rules fire', () => {
  it('rejects core importing an adapter', async () => {
    const result = await lintInCore(
      `import { systemClock } from '../adapters/local/system-clock.js';\nexport const x = systemClock;\n`,
    );
    expect(ruleIds(result)).toContain('no-restricted-imports');
    expect(result.messages.map((m) => m.message).join(' ')).toMatch(/must not import adapters/i);
  });

  it('rejects core importing fastify', async () => {
    const result = await lintInCore(`import Fastify from 'fastify';\nexport const x = Fastify;\n`);
    expect(ruleIds(result)).toContain('no-restricted-imports');
  });

  it('rejects core importing the AWS SDK', async () => {
    const result = await lintInCore(
      `import { DynamoDBClient } from '@aws-sdk/client-dynamodb';\nexport const x = DynamoDBClient;\n`,
    );
    expect(ruleIds(result)).toContain('no-restricted-imports');
  });

  it('rejects core importing a node builtin', async () => {
    const result = await lintInCore(
      `import { readFileSync } from 'node:fs';\nexport const x = readFileSync;\n`,
    );
    expect(ruleIds(result)).toContain('no-restricted-imports');
  });

  it('rejects core importing the http layer', async () => {
    const result = await lintInCore(
      `import { buildApp } from '../http/app.js';\nexport const x = buildApp;\n`,
    );
    expect(ruleIds(result)).toContain('no-restricted-imports');
  });

  it('rejects core reading process.env', async () => {
    const result = await lintInCore(`export const table = process.env.TABLE_NAME;\n`);
    const ids = ruleIds(result);
    expect(ids.includes('no-restricted-properties') || ids.includes('no-restricted-globals')).toBe(
      true,
    );
  });

  it('allows core importing a port, so the rule is not simply blocking everything', async () => {
    const result = await lintInCore(
      `import type { Clock } from '../ports/clock.js';\nexport function f(c: Clock): number {\n  return c.now();\n}\n`,
    );
    expect(result.errorCount).toBe(0);
  });
});
