/**
 * The local AuthClient.
 *
 * - Demo buttons: POST /auth/demo-login with a seeded sample userId. The
 *   endpoint only exists when the API runs with APP_ENV=local and only accepts
 *   accounts the seed marked as samples.
 * - Real accounts: /auth/local/* (sign up, emailed code, password sign-in),
 *   the API's local stand-in for Cognito, also APP_ENV=local only.
 */

import {
  demoLogin,
  getMe,
  getMyRegistration,
  localConfirm,
  localLogin,
  localRefresh,
  localResendCode,
  localSignUp,
} from '../api/client.js';
import type { LocalLoginResponse } from '../api/types.js';
import type { AccountAuth, AuthClient, PendingAccount, Session, SignInResult } from './AuthClient.js';
import {
  clearStoredPending,
  clearStoredSession,
  readStoredPending,
  readStoredSession,
  writeStoredPending,
  writeStoredSession,
} from './session-store.js';

/** Turns a login answer into a session (approved) or a waiting account. */
function resultOf(res: LocalLoginResponse, email: string | null): SignInResult {
  const { token, user } = res;
  if (user.role) {
    const session: Session = {
      token,
      userId: user.userId,
      role: user.role,
      name: user.name,
      orgId: user.orgId,
      lat: user.lat,
      lng: user.lng,
    };
    clearStoredPending();
    writeStoredSession(session);
    return { kind: 'session', session };
  }
  const account: PendingAccount = { token, userId: user.userId, email, name: user.name };
  clearStoredSession();
  writeStoredPending(account);
  return { kind: 'pending', account };
}

class LocalAccounts implements AccountAuth {
  async signUp(input: { email: string; password: string; name: string }) {
    const res = await localSignUp(input);
    return res.devCode ? { devCode: res.devCode } : {};
  }

  async confirmSignUp(email: string, code: string): Promise<void> {
    await localConfirm(email, code);
  }

  async resendCode(email: string) {
    const res = await localResendCode(email);
    return res.devCode ? { devCode: res.devCode } : {};
  }

  async signInWithPassword(email: string, password: string): Promise<SignInResult> {
    return resultOf(await localLogin(email, password), email);
  }

  async refresh(): Promise<SignInResult | null> {
    const pending = readStoredPending();
    const token = pending?.token ?? readStoredSession()?.token;
    if (!token) return null;
    try {
      return resultOf(await localRefresh(token), pending?.email ?? null);
    } catch {
      return null;
    }
  }

  async restorePending(): Promise<PendingAccount | null> {
    const stored = readStoredPending();
    if (!stored) return null;
    try {
      // Still a good token? (A reset or an expired token says no.)
      await getMyRegistration(stored.token);
      return stored;
    } catch {
      clearStoredPending();
      return null;
    }
  }
}

export class LocalAuthClient implements AuthClient {
  readonly kind = 'demo' as const;
  readonly accounts: AccountAuth = new LocalAccounts();

  async signIn(userId: string): Promise<Session> {
    const { token, user } = await demoLogin(userId);
    const session: Session = {
      token,
      userId: user.userId,
      role: user.role,
      name: user.name,
      orgId: user.orgId,
      lat: user.lat,
      lng: user.lng,
    };
    clearStoredPending();
    writeStoredSession(session);
    return session;
  }

  /**
   * A stored token is only a claim. Ask the server who it thinks we are: if the
   * token expired or the table was reset under us, we find out here rather than
   * when the first screen 401s.
   */
  async restore(): Promise<Session | null> {
    const stored = readStoredSession();
    if (!stored) return null;

    try {
      const me = await getMe(stored.token);
      return { ...stored, userId: me.userId, role: me.role as Session['role'] };
    } catch {
      clearStoredSession();
      return null;
    }
  }

  signOut(): void {
    clearStoredSession();
    clearStoredPending();
  }

  /** The seeded Proof Lab volunteer; its token is never stored. */
  async labToken(): Promise<string> {
    const { token } = await demoLogin('vol-lab');
    return token;
  }
}
