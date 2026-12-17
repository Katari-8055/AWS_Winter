/**
 * Teaches TypeScript about the jest-dom matchers that src/test/setup.ts
 * registers at run time.
 *
 * The interfaces are empty on purpose: this is declaration merging, and the
 * members come from TestingLibraryMatchers. There is no non-empty form of the
 * same augmentation, so the rule is switched off for these two lines only.
 */

import 'vitest';
import type { TestingLibraryMatchers } from '@testing-library/jest-dom/matchers';

declare module 'vitest' {
  /* eslint-disable @typescript-eslint/no-empty-object-type */
  interface Assertion<T = unknown> extends TestingLibraryMatchers<T, void> {}
  interface AsymmetricMatchersContaining extends TestingLibraryMatchers<unknown, void> {}
  /* eslint-enable @typescript-eslint/no-empty-object-type */
}
