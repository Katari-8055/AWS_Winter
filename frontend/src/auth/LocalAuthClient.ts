/**
 * The local demo AuthClient: POST /auth/demo-login with a seeded sample userId.
 *
 * The endpoint only exists when the API runs with APP_ENV=local and only
 * accepts accounts the seed marked as samples, so this cannot be pointed at a
 * real account even by accident.
 */

import { demoLogin, getMe } from '../api/client.js';
import type { AuthClient, Session } from './AuthClient.js';
import { clearStoredSession, readStoredSession, writeStoredSession } from './session-store.js';

export class LocalAuthClient implements AuthClient {
  readonly kind = 'demo' as const;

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
  }

  /** The seeded Proof Lab volunteer; its token is never stored. */
  async labToken(): Promise<string> {
    const { token } = await demoLogin('vol-lab');
    return token;
  }
}
