/**
 * Idempotency keys that survive a reload (AGENTS.md rule 4).
 *
 * THE BUG THIS FIXES. `claimId` used to be minted in the card's own state, so it
 * lived exactly as long as the component. A volunteer who pressed Claim, lost
 * patience and reloaded while the request was still in flight came back to a
 * remounted card with a BRAND NEW key. Pressing Claim again then sent a second,
 * different idempotency key for the same bundle, and the server - correctly, it
 * has no way to know better - booked a second claim. Rule 4 says the same claim
 * is never applied twice; across a refresh it was.
 *
 * Keying the id by volunteer + bundle and keeping it in sessionStorage makes the
 * second attempt a REPLAY of the first: same key, same answer, nothing
 * double-booked. The key is released once an attempt has settled, so a volunteer
 * who genuinely wants a second bundle from the same pairing gets a fresh one.
 *
 * sessionStorage, like the session itself: per tab, gone when the tab closes.
 */

const PREFIX = 'winterrelief.claim.';

function mint(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `claim-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

/** `<userId>:<requestId>:<centreId>` - one volunteer's attempt at one bundle. */
export function claimScope(userId: string, requestId: string, centreId: string): string {
  return `${userId}:${requestId}:${centreId}`;
}

/**
 * The key for this scope: the one already in flight, or a new one.
 * Falls back to an unpersisted id when storage is unavailable (private mode),
 * which is no worse than the behaviour this replaced.
 */
export function claimIdFor(scope: string): string {
  try {
    const existing = window.sessionStorage.getItem(PREFIX + scope);
    if (existing) return existing;
    const fresh = mint();
    window.sessionStorage.setItem(PREFIX + scope, fresh);
    return fresh;
  } catch {
    return mint();
  }
}

/** Called once an attempt has settled: the next claim is a new one, not a replay. */
export function releaseClaimId(scope: string): void {
  try {
    window.sessionStorage.removeItem(PREFIX + scope);
  } catch {
    /* nothing to undo */
  }
}

/** Sign-out housekeeping: no stale keys waiting for the next account in this tab. */
export function clearAllClaimIds(): void {
  try {
    const doomed: string[] = [];
    for (let i = 0; i < window.sessionStorage.length; i++) {
      const key = window.sessionStorage.key(i);
      if (key?.startsWith(PREFIX)) doomed.push(key);
    }
    for (const key of doomed) window.sessionStorage.removeItem(key);
  } catch {
    /* nothing to undo */
  }
}
