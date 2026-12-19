/**
 * How the app signs somebody in (AGENTS.md rule 6: the frontend talks to an
 * AuthClient interface, local demo login now, Cognito later).
 *
 * The interface is deliberately narrow: sign in, sign out, restore a session.
 * Everything else the app knows about a user comes from the verified token via
 * GET /auth/me, never from anything the client made up.
 *
 * AGENTS.md rule 8: a userId is an opaque string. Nothing here parses one.
 */

import type { Role } from '../api/types.js';

export interface Session {
  token: string;
  userId: string;
  role: Role;
  name: string;
  /** Volunteers and admins have no org. */
  orgId: string | null;
  /** The volunteer's stored location, used as the task board's default. */
  lat: number | null;
  lng: number | null;
}

/**
 * Signed in with a genuine token, but no role yet: signed up and waiting for
 * an admin. Only the registration screens can do anything with it.
 */
export interface PendingAccount {
  token: string;
  userId: string;
  email: string | null;
  name: string;
}

export type SignInResult =
  | { kind: 'session'; session: Session }
  | { kind: 'pending'; account: PendingAccount };

/**
 * Real accounts: sign up, the emailed code, and email + password sign-in.
 * Cognito on AWS; the API's local stand-in (/auth/local/*) locally.
 */
export interface AccountAuth {
  /** `devCode` is set locally only, where there is no mail server. */
  signUp(input: { email: string; password: string; name: string }): Promise<{ devCode?: string }>;
  confirmSignUp(email: string, code: string): Promise<void>;
  resendCode(email: string): Promise<{ devCode?: string }>;
  signInWithPassword(email: string, password: string): Promise<SignInResult>;
  /**
   * A fresh token from the identity provider, which picks up a role an admin
   * granted since sign-in. Null when the session is gone.
   */
  refresh(): Promise<SignInResult | null>;
  /** A waiting (role-less) sign-in kept across a reload, if any. */
  restorePending(): Promise<PendingAccount | null>;
}

export interface AuthClient {
  /** How the sign-in screen labels itself. */
  readonly kind: 'demo' | 'cognito';
  /**
   * Signs in. For the demo client the handle is a seeded sample userId; for
   * Cognito it is a seeded demo username (`demo-shelter`), signed in with the
   * throwaway demo password the build carries (VITE_DEMO_PASSWORD).
   */
  signIn(handle: string): Promise<Session>;
  /** Re-reads a stored token and confirms the server still accepts it. */
  restore(): Promise<Session | null>;
  signOut(): void;
  /**
   * A token for the Proof Lab's own volunteer (`vol-lab` locally, the
   * `lab-runner` Cognito user on AWS), on a session of its own: the person at
   * the keyboard stays signed in as themselves.
   */
  labToken(): Promise<string>;
  /**
   * Sessions the client changed on its own: a token refreshed in the
   * background, or a refresh that found the session revoked (null). Returns an
   * unsubscribe function. The demo client never changes a session by itself.
   */
  subscribe?(listener: (session: Session | null) => void): () => void;
  /** Email + password accounts. Absent only in test fakes. */
  readonly accounts?: AccountAuth;
}
