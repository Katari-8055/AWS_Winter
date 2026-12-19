/**
 * Role-based route guards, in one place (AGENTS.md rule 6).
 *
 * These are a convenience for the person using the app, never a security
 * control: the server checks role and ownership on every route, and a guard
 * here only decides which screen to render. Hiding a button has never stopped
 * anybody from calling an endpoint.
 */

import { Navigate, useLocation } from 'react-router-dom';
import type { ReactNode } from 'react';
import type { Role } from '../api/types.js';
import { useAuth } from './AuthContext.jsx';
import { FullPageSpinner } from '../components/Spinner.jsx';

/** Where each role starts after signing in. One main action per screen. */
export const HOME_FOR: Record<Role, string> = {
  volunteer: '/volunteer',
  shelter: '/shelter',
  centre: '/centre',
  admin: '/admin',
};

export function RequireAuth({ children }: { children: ReactNode }) {
  const { session, pending, restoring } = useAuth();
  const location = useLocation();

  if (restoring) return <FullPageSpinner label="Checking your session" />;
  // Signed up but not approved: the waiting screen is the only place to go.
  if (!session && pending) return <Navigate to="/pending" replace />;
  if (!session) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  return <>{children}</>;
}

/**
 * Sends a signed-in user of the wrong role to their own home rather than
 * showing a dead end. A judge clicking /centre as a volunteer lands somewhere
 * useful instead of on an error.
 *
 * An admin used to pass every one of these unconditionally, which read as
 * generous and behaved as a trap: the screen rendered, then the API refused
 * the call behind it (GET /tasks is volunteer-only, GET /centre/stock needs an
 * org the account does not have) and the judge was left on a red box with a
 * Try again button that could never succeed. Each route now names every role
 * it admits, admin included where the API really does allow it.
 */
export function RequireRole({
  role,
  children,
}: {
  /** One role, or any of several. Every role that may enter is listed. */
  role: Role | readonly Role[];
  children: ReactNode;
}) {
  const { session, restoring } = useAuth();
  const location = useLocation();

  if (restoring) return <FullPageSpinner label="Checking your session" />;
  if (!session) return <Navigate to="/login" replace state={{ from: location.pathname }} />;

  const allowed = Array.isArray(role) ? role : [role as Role];
  if (!allowed.includes(session.role)) {
    return <Navigate to={HOME_FOR[session.role]} replace />;
  }
  return <>{children}</>;
}
