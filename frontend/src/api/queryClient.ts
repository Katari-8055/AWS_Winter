/**
 * One QueryClient for the app.
 *
 * The defaults that matter: a definitive answer from the server is never
 * retried. A 409 means somebody else got there first (AGENTS.md rule 3) and a
 * 4xx means the request itself was wrong - retrying either just wastes a second
 * and makes the UI look broken. Network and 5xx faults are worth one retry.
 */

import { QueryClient } from '@tanstack/react-query';
import { ApiError } from './client.js';

export function isRetryableError(error: unknown): boolean {
  if (error instanceof ApiError) {
    if (error.status === undefined) return true; // never reached the server
    return error.status >= 500;
  }
  return false;
}

export function makeQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        retry: (failureCount, error) => failureCount < 1 && isRetryableError(error),
        staleTime: 2_000,
        refetchOnWindowFocus: true,
      },
      mutations: {
        // Writes are never retried automatically. A claim is an idempotency
        // key the user owns; replaying it is the user's decision, not ours.
        retry: false,
      },
    },
  });
}
