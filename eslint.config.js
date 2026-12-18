// @ts-check
import js from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';
import prettier from 'eslint-config-prettier';

/**
 * Hexagonal boundaries (AGENTS.md rule 3 + rule 5).
 *
 * src/core must stay pure business logic: no framework, no AWS SDK, no node builtins,
 * no adapters, no http, and no process.env. A violation fails `npm run verify`.
 * backend/test/boundary.test.ts proves these rules actually fire.
 */
const FORBIDDEN_IN_CORE = [
  {
    group: ['fastify', 'fastify/*', '@fastify/*'],
    message: 'core must not import fastify. Keep HTTP concerns in src/http.',
  },
  {
    group: ['@aws-sdk', '@aws-sdk/*', 'aws-sdk', '@smithy/*'],
    message: 'core must not import the AWS SDK. Go through a port in src/ports.',
  },
  {
    group: [
      'node:*',
      'fs',
      'fs/*',
      'path',
      'os',
      'crypto',
      'http',
      'https',
      'child_process',
      'worker_threads',
    ],
    message: 'core must not import node builtins. Inject capability through a port.',
  },
  {
    group: ['**/adapters/**', '../adapters/*', '../../adapters/*', '../**/adapters/**'],
    message: 'core must not import adapters. Depend on src/ports interfaces instead.',
  },
  {
    group: ['**/http/**', '../http/*', '../../http/*', '../**/http/**'],
    message: 'core must not import the http layer.',
  },
  {
    group: ['**/config', '**/config.js', '../config', '../../config'],
    message: 'core must not read config. Pass values in as arguments.',
  },
];

const NO_PROCESS_ENV = [
  'error',
  {
    object: 'process',
    property: 'env',
    message: 'Only src/config.ts may read process.env (AGENTS.md rule 4).',
  },
];

export default tseslint.config(
  {
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      '**/build/**',
      '**/coverage/**',
      '**/.vite/**',
      'docker-data/**',
    ],
  },

  js.configs.recommended,
  ...tseslint.configs.recommended,

  {
    // Explicit so `eslint .` picks up TypeScript, not just .js
    files: ['**/*.{js,mjs,cjs,ts,tsx}'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: { ...globals.node, ...globals.es2022 },
    },
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      '@typescript-eslint/consistent-type-imports': [
        'error',
        { prefer: 'type-imports', fixStyle: 'inline-type-imports' },
      ],
      eqeqeq: ['error', 'always'],
      'no-console': 'off',
    },
  },

  // ---- hexagonal boundary: core ----
  {
    files: ['backend/src/core/**/*.ts'],
    rules: {
      'no-restricted-imports': ['error', { patterns: FORBIDDEN_IN_CORE }],
      'no-restricted-properties': NO_PROCESS_ENV,
      'no-restricted-globals': [
        'error',
        { name: 'process', message: 'core must not touch process. Inject what you need.' },
      ],
    },
  },

  // ---- hexagonal boundary: ports are interfaces only ----
  {
    files: ['backend/src/ports/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['fastify', '@fastify/*', '@aws-sdk/*', 'aws-sdk', '**/adapters/**'],
              message: 'ports declare interfaces only; they must not depend on an implementation.',
            },
          ],
        },
      ],
      'no-restricted-properties': NO_PROCESS_ENV,
    },
  },

  // ---- hexagonal boundary: adapters must not reach across families ----
  {
    files: ['backend/src/adapters/local/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            { group: ['**/adapters/aws/**'], message: 'local adapters must not import aws adapters.' },
          ],
        },
      ],
      'no-restricted-properties': NO_PROCESS_ENV,
    },
  },
  {
    files: ['backend/src/adapters/aws/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['**/adapters/local/**'],
              message: 'aws adapters must not import local adapters.',
            },
          ],
        },
      ],
      'no-restricted-properties': NO_PROCESS_ENV,
    },
  },

  // ---- Phase 8: shared adapters serve both families, so they import neither ----
  {
    files: ['backend/src/adapters/shared/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['**/adapters/local/**', '**/adapters/aws/**'],
              message: 'shared adapters must not import local or aws adapters.',
            },
          ],
        },
      ],
      'no-restricted-properties': NO_PROCESS_ENV,
    },
  },

  // ---- Phase 8: Lambda entry points get adapters from composition.ts only ----
  {
    files: ['backend/src/lambda/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['**/adapters/**'],
              message: 'Lambda handlers get their adapters from src/composition.ts only.',
            },
          ],
        },
      ],
      'no-restricted-properties': NO_PROCESS_ENV,
    },
  },

  // ---- only config.ts reads env ----
  {
    files: ['backend/src/http/**/*.ts', 'backend/src/composition.ts'],
    rules: { 'no-restricted-properties': NO_PROCESS_ENV },
  },

  // ---- frontend ----
  {
    files: ['frontend/**/*.{ts,tsx}'],
    languageOptions: { globals: { ...globals.browser } },
    rules: {
      'no-restricted-properties': [
        'error',
        {
          object: 'process',
          property: 'env',
          message: 'The frontend reads import.meta.env (VITE_*) only.',
        },
      ],
    },
  },

  // ---- tests may do whatever they need ----
  {
    files: ['**/test/**/*.ts', '**/*.test.ts', '**/*.test.tsx'],
    rules: {
      'no-restricted-imports': 'off',
      'no-restricted-properties': 'off',
      'no-restricted-globals': 'off',
      '@typescript-eslint/no-explicit-any': 'off',
    },
  },

  prettier,
);
