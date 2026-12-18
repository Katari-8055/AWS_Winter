/**
 * Phase 8: sign-out (and a 401, which signs out) clears the query cache, and a
 * session the AuthClient refreshed in the background replaces the old one.
 */

import { describe, expect, it } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider, useAuth } from './AuthContext.jsx';
import type { AuthClient, Session } from './AuthClient.js';

const SESSION: Session = {
  token: 'token-1',
  userId: 'u-1',
  role: 'shelter',
  name: 'Demo Shelter Manager (sample)',
  orgId: 'shelter-a',
  lat: null,
  lng: null,
};

function fakeClient() {
  let listener: ((s: Session | null) => void) | undefined;
  const client: AuthClient & { push: (s: Session | null) => void; signedOut: number } = {
    kind: 'cognito',
    signedOut: 0,
    signIn: async () => SESSION,
    restore: async () => SESSION,
    labToken: async () => 'lab',
    signOut() {
      client.signedOut += 1;
    },
    subscribe(l) {
      listener = l;
      return () => {
        listener = undefined;
      };
    },
    push: (s) => listener?.(s),
  };
  return client;
}

function Probe() {
  const { session, signOut, onUnauthenticated } = useAuth();
  return (
    <div>
      <span data-testid="token">{session?.token ?? 'none'}</span>
      <button onClick={signOut}>out</button>
      <button onClick={onUnauthenticated}>401</button>
    </div>
  );
}

function renderWith(client: AuthClient, queryClient: QueryClient) {
  return render(
    <QueryClientProvider client={queryClient}>
      <AuthProvider client={client} initialSession={SESSION}>
        <Probe />
      </AuthProvider>
    </QueryClientProvider>,
  );
}

describe('AuthProvider (Phase 8)', () => {
  it('sign-out clears the session AND every cached query', () => {
    const queryClient = new QueryClient();
    queryClient.setQueryData(['requests', 'mine'], { requests: [{ reqId: 'r-1' }] });
    const client = fakeClient();
    renderWith(client, queryClient);

    act(() => screen.getByText('out').click());

    expect(screen.getByTestId('token').textContent).toBe('none');
    expect(queryClient.getQueryCache().getAll()).toHaveLength(0);
    expect(client.signedOut).toBe(1);
  });

  it('a 401 does the same', () => {
    const queryClient = new QueryClient();
    queryClient.setQueryData(['tasks'], { tasks: [] });
    renderWith(fakeClient(), queryClient);

    act(() => screen.getByText('401').click());

    expect(screen.getByTestId('token').textContent).toBe('none');
    expect(queryClient.getQueryCache().getAll()).toHaveLength(0);
  });

  it('takes a refreshed token from the client', () => {
    const client = fakeClient();
    renderWith(client, new QueryClient());

    act(() => client.push({ ...SESSION, token: 'token-2' }));
    expect(screen.getByTestId('token').textContent).toBe('token-2');

    act(() => client.push(null));
    expect(screen.getByTestId('token').textContent).toBe('none');
  });
});
