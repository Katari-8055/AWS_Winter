import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: { port: 5173, strictPort: false },
  build: { outDir: 'dist', sourcemap: true },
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
