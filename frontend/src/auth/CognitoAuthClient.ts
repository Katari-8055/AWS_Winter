/**
 * Sign-in against the Cognito user pool (Phase 8), behind the same AuthClient
 * interface as the local demo client, chosen by VITE_AUTH_MODE=cognito.
 *
 * - The "Try as ..." buttons sign in to the seeded demo users (demo-volunteer,
 *   demo-shelter, demo-centre, demo-admin) with VITE_DEMO_PASSWORD. That
 *   password is a THROWAWAY, public in the bundle by design: the accounts are
 *   labelled sample data and must never share a password with anything real.
 * - The API receives the ID token: custom:orgId is only in the ID token.
 * - Who the user is comes from the API (/auth/me), which verifies the token;
 *   decoding a JWT in the browser decides nothing (AGENTS.md rule 1).
 * - The token is refreshed 5 minutes before it expires; a refresh that finds the
 *   session revoked publishes a sign-out.
 * - Tokens live in sessionStorage (cleared when the tab closes), like the demo
 *   client's session.
 */

import { decodeJWT } from 'amazon-cognito-identity-js';
import type { AuthSession, SignInInput, SignInOutput } from 'amazon-cognito-identity-js';
import { getMe } from '../api/client.js';
import type { Role } from '../api/types.js';
import type { AuthClient, Session } from './AuthClient.js';

/** The slice of the SDK's CognitoAuth this client uses, so tests can fake it. */
export interface CognitoAuthLike {
  signIn(input: SignInInput): Promise<SignInOutput>;
  fetchAuthSession(options?: { forceRefresh?: boolean }): Promise<AuthSession>;
  signOut(): Promise<void>;
}

export interface CognitoAuthClientOptions {
  /** The user's own session (sessionStorage). */
  auth: CognitoAuthLike;
  /** A separate, in-memory session for the Proof Lab's lab-runner. */
  labAuth: () => CognitoAuthLike;
  /** VITE_DEMO_PASSWORD. Throwaway; see the header. */
  demoPassword: string | undefined;
  /** Injected in tests. */
  me?: (token: string) => Promise<{ userId: string; role: string; orgId?: string }>;
}

export const LAB_RUNNER_USERNAME = 'lab-runner';
/** Refresh this long before the ID token expires. */
const REFRESH_LEAD_MS = 5 * 60 * 1000;

export class CognitoAuthClient implements AuthClient {
  readonly kind = 'cognito' as const;
  private readonly listeners = new Set<(s: Session | null) => void>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private readonly me: NonNullable<CognitoAuthClientOptions['me']>;

  constructor(private readonly opts: CognitoAuthClientOptions) {
    this.me = opts.me ?? ((token) => getMe(token));
  }

  private password(): string {
    if (!this.opts.demoPassword) {
      throw new Error(
        'This build has no demo password (VITE_DEMO_PASSWORD). Set it in the Amplify environment variables and rebuild.',
      );
    }
    return this.opts.demoPassword;
  }

  private async signInWith(auth: CognitoAuthLike, username: string): Promise<void> {
    const input = { username, password: this.password() };
    let out: SignInOutput;
    try {
      out = await auth.signIn(input);
    } catch (err) {
      // A session left behind by a closed tab: sign it out, then try once more.
      if ((err as { name?: string }).name !== 'UserAlreadyAuthenticatedException') throw err;
      await auth.signOut();
      out = await auth.signIn(input);
    }
    if (!out.isSignedIn) {
      throw new Error(
        `Sign-in for ${username} needs another step (${out.nextStep.signInStep}). Re-run scripts/seed-aws.ts.`,
      );
    }
  }

  /** The session as the SERVER sees it, built from the current ID token. */
  private async sessionFrom(idToken: string): Promise<Session> {
    const me = await this.me(idToken);
    const claims = decodeJWT(idToken).payload;
    return {
      token: idToken,
      userId: me.userId,
      role: me.role as Role,
      orgId: me.orgId ?? null,
      name: typeof claims.name === 'string' ? claims.name : me.userId,
      // The API falls back to the stored location for the volunteer board.
      lat: null,
      lng: null,
    };
  }

  private async currentIdToken(forceRefresh = false): Promise<string | undefined> {
    const session = await this.opts.auth.fetchAuthSession(forceRefresh ? { forceRefresh } : undefined);
    return session.tokens?.idToken?.toString();
  }

  private schedule(idToken: string): void {
    this.stop();
    const exp = decodeJWT(idToken).payload.exp;
    if (typeof exp !== 'number') return;
    const delay = Math.max(exp * 1000 - REFRESH_LEAD_MS - Date.now(), 0);
    this.timer = setTimeout(() => void this.refresh(), delay);
  }

  private stop(): void {
    if (this.timer !== undefined) clearTimeout(this.timer);
    this.timer = undefined;
  }

  private async refresh(): Promise<void> {
    try {
      const token = await this.currentIdToken(true);
      if (!token) {
        this.publish(null);
        return;
      }
      this.schedule(token);
      this.publish(await this.sessionFrom(token));
    } catch {
      // Revoked, deleted, or the API refused the new token: the session is over.
      this.stop();
      this.publish(null);
    }
  }

  private publish(session: Session | null): void {
    for (const l of this.listeners) l(session);
  }

  async signIn(username: string): Promise<Session> {
    await this.signInWith(this.opts.auth, username);
    const token = await this.currentIdToken();
    if (!token) throw new Error('Cognito signed in but returned no ID token.');
    const session = await this.sessionFrom(token);
    this.schedule(token);
    return session;
  }

  async restore(): Promise<Session | null> {
    const token = await this.currentIdToken().catch(() => undefined);
    if (!token) return null;
    try {
      const session = await this.sessionFrom(token);
      this.schedule(token);
      return session;
    } catch {
      // The table was reset, or the user lost their group: start clean.
      await this.opts.auth.signOut().catch(() => undefined);
      return null;
    }
  }

  signOut(): void {
    this.stop();
    void this.opts.auth.signOut().catch(() => undefined);
  }

  async labToken(): Promise<string> {
    const lab = this.opts.labAuth();
    await this.signInWith(lab, LAB_RUNNER_USERNAME);
    const session = await lab.fetchAuthSession();
    const token = session.tokens?.idToken?.toString();
    if (!token) throw new Error('The Proof Lab account signed in but returned no ID token.');
    return token;
  }

  subscribe(listener: (session: Session | null) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}
