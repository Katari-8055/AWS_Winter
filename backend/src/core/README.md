# core — pure business logic

No imports of fastify, `@aws-sdk/*`, node builtins, adapters, http or config.
No `process.env`. Enforced by ESLint (`eslint.config.js`) and proved by
`backend/test/boundary.test.ts`.

Everything here takes its capabilities as arguments (see `src/ports`).
