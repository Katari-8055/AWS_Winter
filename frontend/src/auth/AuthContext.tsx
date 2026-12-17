/**
 * The session, and the one place that knows how to attach it to a request.
 *
 * Every hook that calls the API takes its token from here, so there is no
 * second copy of "where the token lives" to forget about. A 401 anywhere means
 * the session is gone: `onUnauthenticated` clears it and the guards send the
 * user back to the sign-in screen.
 */

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { AuthClient, Session } from './AuthClient.js';
import { clearAllClaimIds } from '../lib/claim-key.js';
import { LocalAuthClient } from './LocalAuthClient.js';

export interface AuthState {
  session: Session | null;
  /** True until the stored token has been checked with the server. */
  restoring: boolean;
  signIn: (handle: string) => Promise<Session>;
  signOut: () => void;
  /** Called by the query layer when the API says the token is no longer good. */
  onUnauthenticated: () => void;
  client: AuthClient;
}

const AuthContext = createContext<AuthState | undefined>(undefined);

export function AuthProvider({
  children,
  client,
  initialSession,
}: {
  children: ReactNode;
  /** Overridden in tests; the app uses the local demo client. */
  client?: AuthClient;
  /** Lets a test start signed in without stubbing storage. */
  initialSession?: Session | null;
}) {
  const authClient = useMemo(() => client ?? new LocalAuthClient(), [client]);
  const [session, setSession] = useState<Session | null>(initialSession ?? null);
  const [restoring, setRestoring] = useState(initialSession === undefined);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    if (initialSession !== undefined) return;
    let cancelled = false;

    void authClient
      .restore()
      .then((restored) => {
        if (!cancelled) setSession(restored);
      })
      .catch(() => {
        if (!cancelled) setSession(null);
      })
      .finally(() => {
        if (!cancelled) setRestoring(false);
      });

    return () => {
      cancelled = true;
    };
  }, [authClient, initialSession]);

  const signIn = useCallback(
    async (handle: string) => {
      const next = await authClient.signIn(handle);
      if (mounted.current) setSession(next);
      return next;
    },
    [authClient],
  );

  const signOut = useCallback(() => {
    authClient.signOut();
    // The next account in this tab must not inherit a half-used idempotency key.
    clearAllClaimIds();
    setSession(null);
  }, [authClient]);

  const value = useMemo<AuthState>(
    () => ({
      session,
      restoring,
      signIn,
      signOut,
      onUnauthenticated: signOut,
      client: authClient,
    }),
    [session, restoring, signIn, signOut, authClient],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside an AuthProvider');
  return ctx;
}

/** The token for an API call, or undefined when signed out. */
export function useToken(): string | undefined {
  return useAuth().session?.token;
}
