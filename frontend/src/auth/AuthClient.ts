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

export interface AuthClient {
  /** How the sign-in screen labels itself. */
  readonly kind: 'demo' | 'cognito';
  /**
   * Signs in. For the demo client the handle is a seeded sample userId; for
   * Cognito it will be the hosted-UI flow and this signature grows then, not
   * now.
   */
  signIn(handle: string): Promise<Session>;
  /** Re-reads a stored token and confirms the server still accepts it. */
  restore(): Promise<Session | null>;
  signOut(): void;
}
