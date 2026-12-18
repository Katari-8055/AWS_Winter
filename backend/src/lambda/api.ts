/** API Lambda entry point (template.yaml: ApiFunction). */

import { corsOrigins } from '../config.js';
import { buildApp } from '../http/app.js';
import { makeApiHandler } from './api-handler.js';
import { composition } from './runtime.js';

export const handler = makeApiHandler(async () => {
  const { cfg, deps } = await composition();
  return buildApp({ deps, corsOrigins: corsOrigins(cfg), logLevel: cfg.LOG_LEVEL });
});
