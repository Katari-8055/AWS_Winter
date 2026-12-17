/**
 * The Proof Lab run: fire N claims at one bundle and report what the server did.
 *
 * This is deliberately thin. It does not decide who wins, it does not retry,
 * and it never infers a result it did not receive - the whole point of the
 * demo is that the SERVER settles the race (AGENTS.md rule 1), so every row
 * here is an answer that came back over the wire.
 *
 * HONEST ABOUT "SIMULTANEOUS". The browser caps concurrent connections per
 * origin (roughly 6 on HTTP/1.1), so these requests are issued as fast as the
 * browser will open sockets, not literally at the same instant. The race is
 * still real - it is decided by one DynamoDB transaction per claim - but the
 * UI says "fired together", not "sent in the same microsecond". The true
 * parallel proof is the backend's own claim-concurrency test.
 */

import { ApiError, createClaim } from '../api/client.js';
import type { CreateClaimResponse } from '../api/types.js';

export interface LabAttempt {
  /** 1-based, in the order the requests were issued. */
  index: number;
  claimId: string;
  /** HTTP status the server returned, or undefined if the request never landed. */
  status?: number;
  outcome: 'success' | 'conflict' | 'error';
  /** Server wording, for the conflicts and the failures alike. */
  message: string;
  /** Round trip in milliseconds, measured in the browser. */
  ms: number;
}

export interface LabRunResult {
  attempts: LabAttempt[];
  successes: number;
  conflicts: number;
  errors: number;
  /** Wall clock for the whole burst. */
  totalMs: number;
}

export interface LabRunInput {
  token: string;
  requestId: string;
  centreId: string;
  qty: number;
  count: number;
  /** Injected in tests. */
  now?: () => number;
  newId?: () => string;
}

export async function runLabBurst(input: LabRunInput): Promise<LabRunResult> {
  const now = input.now ?? (() => performance.now());
  const newId = input.newId ?? (() => crypto.randomUUID());

  const started = now();

  const attempts = await Promise.all(
    Array.from({ length: input.count }, (_, i) => i).map(async (i): Promise<LabAttempt> => {
      const claimId = newId();
      const at = now();
      try {
        const res: CreateClaimResponse = await createClaim(
          { claimId, requestId: input.requestId, centreId: input.centreId, qty: input.qty },
          { token: input.token },
        );
        return {
          index: i + 1,
          claimId,
          status: 201,
          outcome: 'success',
          message: `Claimed ${res.claim.qty}.`,
          ms: Math.round(now() - at),
        };
      } catch (err) {
        const ms = Math.round(now() - at);
        if (err instanceof ApiError) {
          return {
            index: i + 1,
            claimId,
            ...(err.status === undefined ? {} : { status: err.status }),
            outcome: err.isConflict ? 'conflict' : 'error',
            message: err.message,
            ms,
          };
        }
        return {
          index: i + 1,
          claimId,
          outcome: 'error',
          message: err instanceof Error ? err.message : 'Unknown failure.',
          ms,
        };
      }
    }),
  );

  const by = (o: LabAttempt['outcome']) => attempts.filter((a) => a.outcome === o).length;

  return {
    attempts: attempts.sort((a, b) => a.index - b.index),
    successes: by('success'),
    conflicts: by('conflict'),
    errors: by('error'),
    totalMs: Math.round(now() - started),
  };
}
