/**
 * The guards must not open a screen the API will then refuse.
 *
 * An admin used to pass every RequireRole unconditionally. The volunteer task
 * board and the centre stock screen both rendered for an admin and then showed
 * a red box, because GET /tasks is volunteer-only and GET /centre/stock has no
 * org to read for an account that belongs to none.
 */

import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { AuthProvider } from './AuthContext.jsx';
import type { Session } from './AuthClient.js';
import { RequireRole } from './guards.jsx';
import type { Role } from '../api/types.js';

function sessionFor(role: Role): Session {
  return {
    token: 'demo-token',
    userId: `${role}-demo`,
    role,
    name: `Demo ${role}`,
    orgId: role === 'shelter' || role === 'centre' ? `${role}-a` : null,
    lat: null,
    lng: null,
  };
}

/** Renders `path` as `role` and reports which screen won. */
function visit(role: Role, path: string, allowed: Role | readonly Role[]) {
  render(
    <AuthProvider initialSession={sessionFor(role)}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route
            path={path}
            element={
              <RequireRole role={allowed}>
                <p>guarded screen</p>
              </RequireRole>
            }
          />
          <Route path="/admin" element={<p>admin overview</p>} />
          <Route path="/volunteer" element={<p>task board</p>} />
          <Route path="/shelter" element={<p>our requests</p>} />
          <Route path="/centre" element={<p>stock</p>} />
        </Routes>
      </MemoryRouter>
    </AuthProvider>,
  );
}

describe('RequireRole', () => {
  it('sends an admin back to the overview instead of a volunteer-only screen', () => {
    visit('admin', '/volunteer', 'volunteer');
    expect(screen.getByText('admin overview')).toBeInTheDocument();
    expect(screen.queryByText('guarded screen')).not.toBeInTheDocument();
  });

  it('sends an admin back to the overview instead of a centre-only screen', () => {
    visit('admin', '/centre', 'centre');
    expect(screen.getByText('admin overview')).toBeInTheDocument();
  });

  it('lets an admin through where the route names admin', () => {
    visit('admin', '/shelter', ['shelter', 'admin']);
    expect(screen.getByText('guarded screen')).toBeInTheDocument();
  });

  it('still lets the role the screen belongs to through', () => {
    visit('volunteer', '/volunteer', 'volunteer');
    expect(screen.getByText('guarded screen')).toBeInTheDocument();
  });

  it('sends a volunteer who typed a centre URL to their own home', () => {
    visit('volunteer', '/centre', 'centre');
    expect(screen.getByText('task board')).toBeInTheDocument();
  });
});
