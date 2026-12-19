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
import type {
  AuthSession,
  ConfirmSignUpInput,
  ResendSignUpCodeInput,
  SignInInput,
  SignInOutput,
  SignUpInput,
} from 'amazon-cognito-identity-js';
import { ApiError, getMe } from '../api/client.js';
import type { Role } from '../api/types.js';
import type {
  AccountAuth,
  AuthClient,
  PendingAccount,
  Session,
  SignInResult,
} from './AuthClient.js';

/** The slice of the SDK's CognitoAuth this client uses, so tests can fake it. */
export interface CognitoAuthLike {
  signIn(input: SignInInput): Promise<SignInOutput>;
  fetchAuthSession(options?: { forceRefresh?: boolean }): Promise<AuthSession>;
  signOut(): Promise<void>;
  /** Sign-up (self-registration). Optional so older fakes still type-check. */
  signUp?(input: SignUpInput): Promise<unknown>;
  confirmSignUp?(input: ConfirmSignUpInput): Promise<unknown>;
  resendSignUpCode?(input: ResendSignUpCodeInput): Promise<unknown>;
}

/**
 * Cognito's exception names, in words a person can act on. The code is kept
 * so a screen can react (NOT_CONFIRMED sends them to the code step).
 */
const COGNITO_ERRORS: Record<string, [code: string, message: string]> = {
  UsernameExistsException: [
    'EMAIL_TAKEN',
    'An account with this email already exists. Sign in instead.',
  ],
  CodeMismatchException: ['BAD_CODE', 'That code is not right. Check the email and try again.'],
  ExpiredCodeException: ['CODE_EXPIRED', 'That code has expired. Ask for a new code.'],
  NotAuthorizedException: ['BAD_CREDENTIALS', 'Email or password is not right.'],
  UserNotFoundException: ['BAD_CREDENTIALS', 'Email or password is not right.'],
  UserNotConfirmedException: [
    'NOT_CONFIRMED',
    'Confirm your email with the code we sent first.',
  ],
  LimitExceededException: ['TOO_MANY_ATTEMPTS', 'Too many attempts. Wait a few minutes and try again.'],
  TooManyRequestsException: ['TOO_MANY_ATTEMPTS', 'Too many attempts. Wait a few minutes and try again.'],
  TooManyFailedAttemptsException: [
    'TOO_MANY_ATTEMPTS',
    'Too many attempts. Wait a few minutes and try again.',
  ],
};

export function friendlyCognitoError(err: unknown): Error {
  const name = (err as { name?: string }).name ?? '';
  const known = COGNITO_ERRORS[name];
  if (known) return new ApiError(known[1], undefined, known[0]);
  if (name === 'InvalidPasswordException' || name === 'InvalidParameterException') {
    return new ApiError((err as Error).message, undefined, 'INVALID_INPUT');
  }
  return err instanceof Error ? err : new Error('Sign-in failed.');
}

function isNoRole(err: unknown): boolean {
  return err instanceof ApiError
    ? err.status === 403 && err.code === 'NO_ROLE'
    : (err as { status?: number }).status === 403;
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
    } catch (err) {
      // Signed up and waiting for an admin: restorePending picks this up.
      if (isNoRole(err)) return null;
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

  /* ------------------------------------------------- real accounts (sign-up) */

  /**
   * A session if the token carries a role, else a waiting account. The API
   * decides (GET /auth/me answers 403 NO_ROLE for a user in no group).
   */
  private async resultFrom(idToken: string): Promise<SignInResult> {
    try {
      return { kind: 'session', session: await this.sessionFrom(idToken) };
    } catch (err) {
      if (!isNoRole(err)) throw err;
      const claims = decodeJWT(idToken).payload;
      const email = typeof claims.email === 'string' ? claims.email : null;
      const account: PendingAccount = {
        token: idToken,
        userId: typeof claims.sub === 'string' ? claims.sub : '',
        email,
        name: typeof claims.name === 'string' ? claims.name : (email ?? ''),
      };
      return { kind: 'pending', account };
    }
  }

  private need<K extends 'signUp' | 'confirmSignUp' | 'resendSignUpCode'>(
    method: K,
  ): NonNullable<CognitoAuthLike[K]> {
    const fn = this.opts.auth[method];
    if (!fn) throw new Error(`This Cognito client cannot ${method}.`);
    return fn.bind(this.opts.auth) as NonNullable<CognitoAuthLike[K]>;
  }

  readonly accounts: AccountAuth = {
    signUp: async ({ email, password, name }) => {
      try {
        // The email is the username: one less thing to remember.
        await this.need('signUp')({
          username: email,
          password,
          options: { userAttributes: { email, name } },
        });
      } catch (err) {
        throw friendlyCognitoError(err);
      }
      return {};
    },
    confirmSignUp: async (email, code) => {
      try {
        await this.need('confirmSignUp')({ username: email, confirmationCode: code });
      } catch (err) {
        throw friendlyCognitoError(err);
      }
    },
    resendCode: async (email) => {
      try {
        await this.need('resendSignUpCode')({ username: email });
      } catch (err) {
        throw friendlyCognitoError(err);
      }
      return {};
    },
    signInWithPassword: async (email, password) => {
      const auth = this.opts.auth;
      const input = { username: email, password };
      let out: SignInOutput;
      try {
        try {
          out = await auth.signIn(input);
        } catch (err) {
          if ((err as { name?: string }).name !== 'UserAlreadyAuthenticatedException') throw err;
          await auth.signOut();
          out = await auth.signIn(input);
        }
      } catch (err) {
        throw friendlyCognitoError(err);
      }
      if (!out.isSignedIn) {
        if (out.nextStep.signInStep === 'CONFIRM_SIGN_UP') {
          throw friendlyCognitoError({ name: 'UserNotConfirmedException' });
        }
        throw new Error(`Sign-in needs another step (${out.nextStep.signInStep}).`);
      }
      const token = await this.currentIdToken();
      if (!token) throw new Error('Cognito signed in but returned no ID token.');
      const result = await this.resultFrom(token);
      if (result.kind === 'session') this.schedule(token);
      return result;
    },
    refresh: async () => {
      // forceRefresh: a new ID token carries a group added since sign-in.
      const token = await this.currentIdToken(true).catch(() => undefined);
      if (!token) return null;
      const result = await this.resultFrom(token);
      if (result.kind === 'session') this.schedule(token);
      return result;
    },
    restorePending: async () => {
      const token = await this.currentIdToken().catch(() => undefined);
      if (!token) return null;
      try {
        const result = await this.resultFrom(token);
        return result.kind === 'pending' ? result.account : null;
      } catch {
        return null;
      }
    },
  };
}
