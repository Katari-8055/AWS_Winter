/**
 * One composition per Lambda execution environment, built on first use and
 * reused by every warm invocation. Config is validated here, so a bad deploy
 * fails on its first invocation with the zod message in the log.
 */

import { loadConfig } from '../config.js';
import { compose, type Composition } from '../composition.js';

let composed: Promise<Composition> | undefined;

export function composition(): Promise<Composition> {
  composed ??= Promise.resolve()
    .then(() => compose(loadConfig()))
    .catch((err: unknown) => {
      composed = undefined; // let the next invocation try again
      throw err;
    });
  return composed;
}
