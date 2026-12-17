import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['test/**/*.test.ts'],
    // DynamoDB Local is a single shared process; table-per-file keeps files isolated,
    // but table create/delete is slow, so allow a generous timeout.
    testTimeout: 30_000,
    hookTimeout: 60_000,
    pool: 'threads',
    // DynamoDB Local is a single process. Unbounded file parallelism starves it
    // and turns slow-but-correct operations into timeouts.
    poolOptions: { threads: { maxThreads: 4, minThreads: 1 } },
    sequence: { concurrent: false },
  },
});
