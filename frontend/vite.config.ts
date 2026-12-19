import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: { port: 5173, strictPort: false },
  /*
   * es2022, not Vite's default 'modules' target: main.tsx awaits initI18n at
   * the top level so the first paint is already in the chosen language, and
   * the default target (chrome87) cannot emit top-level await. Without this
   * `vite build` fails - `npm run verify` only typechecks, lints and tests, so
   * nothing else catches it.
   */
  build: {
    outDir: 'dist',
    sourcemap: true,
    target: 'es2022',
    rollupOptions: {
      /*
       * Phase 9 (Amplify deploy fix): at most 64 files open at once while
       * Rollup loads modules (default 1000). lucide-react's icon barrel alone
       * opened enough to hit EMFILE under a 1024 open-files limit on Linux.
       */
      maxParallelFileOps: 64,
    },
  },
  test: {
    // Component tests need a DOM. The API client tests run here too and do not
    // care either way.
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx'],
    // .env is gitignored, so the suite must not depend on it: a clean checkout
    // would otherwise fail every test with "VITE_API_URL is not set".
    env: { VITE_API_URL: 'http://api.test' },
    restoreMocks: true,
  },
});
