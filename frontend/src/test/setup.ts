/**
 * Test setup: jest-dom matchers and DOM cleanup.
 *
 * The matchers are registered explicitly rather than by importing
 * '@testing-library/jest-dom/vitest', because this project runs vitest without
 * `globals: true` - that entry point extends a global `expect` which does not
 * exist here, and the matchers silently never arrive.
 */

import * as matchers from '@testing-library/jest-dom/matchers';
import { afterEach, expect } from 'vitest';
import { cleanup } from '@testing-library/react';
import { initI18n } from '../i18n/index.js';

expect.extend(matchers);

/*
 * The real English bundle, not a stub: a component test that asserted on
 * translation KEYS would pass while the screen showed `board.title` to a user.
 * Every assertion in the suite is therefore against the copy that ships.
 *
 * Top-level await, not a `beforeAll`: a setup file runs before the test runner
 * exists, so registering a hook here fails with "Vitest failed to find the
 * runner". Awaiting at module scope is both simpler and earlier.
 */
await initI18n('en');

// Testing Library only auto-cleans when it is set up with globals.
afterEach(() => {
  cleanup();
});
