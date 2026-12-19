/**
 * Where a session lives between reloads.
 *
 * sessionStorage, not localStorage: a demo token should not outlive the tab a
 * judge opened it in. It is readable by any script on the page, which is the
 * accepted trade for a seeded sample account; Cognito changes this in Phase 6.
 */

import type { PendingAccount, Session } from './AuthClient.js';

const KEY = 'winterrelief.session';

export function readStoredSession(): Session | null {
  try {
    const raw = window.sessionStorage.getItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<Session>;
    // Anything missing means the stored shape is from an older build; drop it
    // rather than hand a half-built session to the rest of the app.
    if (!parsed.token || !parsed.userId || !parsed.role) return null;
    return parsed as Session;
  } catch {
    return null;
  }
}

export function writeStoredSession(session: Session): void {
  try {
    window.sessionStorage.setItem(KEY, JSON.stringify(session));
  } catch {
    // A private-mode browser with storage disabled still works; the session
    // just does not survive a reload.
  }
}

export function clearStoredSession(): void {
  try {
    window.sessionStorage.removeItem(KEY);
  } catch {
    /* nothing to undo */
  }
}

/* --------------------------------------------- a sign-in waiting for approval */

const PENDING_KEY = 'winterrelief.pending';

export function readStoredPending(): PendingAccount | null {
  try {
    const raw = window.sessionStorage.getItem(PENDING_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PendingAccount>;
    if (!parsed.token || !parsed.userId) return null;
    return {
      token: parsed.token,
      userId: parsed.userId,
      email: parsed.email ?? null,
      name: parsed.name ?? '',
    };
  } catch {
    return null;
  }
}

export function writeStoredPending(account: PendingAccount): void {
  try {
    window.sessionStorage.setItem(PENDING_KEY, JSON.stringify(account));
  } catch {
    /* see writeStoredSession */
  }
}

export function clearStoredPending(): void {
  try {
    window.sessionStorage.removeItem(PENDING_KEY);
  } catch {
    /* nothing to undo */
  }
}
