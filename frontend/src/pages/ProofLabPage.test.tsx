/**
 * Phase 9: on AWS the Proof Lab must not show a judge Lambda-throttling 503s.
 * With Cognito sign-in (VITE_AUTH_MODE=cognito) "Fire 20 claims" asks the
 * server to start them together inside one Lambda (POST /admin/lab/burst);
 * locally it keeps the browser-parallel path, which stays available as an
 * option either way. The label must say honestly which one ran.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider } from '../auth/AuthContext.jsx';
import type { AuthClient, Session } from '../auth/AuthClient.js';
import { ToastProvider } from '../components/ToastProvider.jsx';
import ProofLabPage from './ProofLabPage.jsx';

const SESSION: Session = {
  token: 'volunteer-token',
  userId: 'opaque-sub-1',
  role: 'volunteer',
  name: 'Demo Volunteer (sample)',
  orgId: null,
  lat: null,
  lng: null,
};

const STATS = (conflictsPrevented: number) => ({
  itemsDelivered: 0,
  conflictsPrevented,
  openCritical: 1,
  peopleHelped: 0,
  openRequests: 4,
  weatherMode: 'live',
  generatedAt: '2026-12-19T00:00:00.000Z',
  sampleData: true,
});

const BURST = {
  attempts: [
    { index: 1, claimId: 'c-1', outcome: 'success', message: 'Claimed 10.', ms: 120 },
    ...Array.from({ length: 19 }, (_, i) => ({
      index: i + 2,
      claimId: `c-${i + 2}`,
      outcome: 'conflict',
      code: 'INSUFFICIENT_STOCK',
      message: 'Someone just claimed this bundle.',
      ms: 130,
    })),
  ],
  successes: 1,
  conflicts: 19,
  errors: 0,
  totalMs: 1210,
  volunteerId: 'lab-sub',
  lab: true,
  sampleData: true,
};

const LAB_STATE = {
  centreId: 'centre-lab',
  stock: [{ itemId: 'BLANKET', available: 0, reserved: 10 }],
  request: null,
  lab: true,
  sampleData: true,
};

interface Call {
  method: string;
  path: string;
  auth: string | null;
}

let calls: Call[];
let conflicts: number;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

beforeEach(() => {
  calls = [];
  conflicts = 100;
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = new URL(typeof input === 'string' ? input : (input as Request).url);
    const method = init?.method ?? 'GET';
    const headers = new Headers(init?.headers);
    calls.push({ method, path: url.pathname, auth: headers.get('authorization') });
    if (url.pathname === '/stats') return json(STATS(conflicts));
    if (url.pathname === '/admin/lab/burst') {
      conflicts += 19;
      return json(BURST);
    }
    if (url.pathname === '/lab/state') return json(LAB_STATE);
    if (url.pathname === '/claims' && method === 'POST') {
      const first = calls.filter((c) => c.path === '/claims').length === 1;
      if (!first) conflicts += 1;
      return first
        ? json({ claim: { claimId: 'x', qty: 10 }, replay: false }, 201)
        : json({ error: 'INSUFFICIENT_STOCK', message: 'Someone just claimed this bundle.' }, 409);
    }
    return json({ error: 'NOT_FOUND', message: `unexpected ${method} ${url.pathname}` }, 404);
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

function fakeClient(kind: AuthClient['kind']): AuthClient & { labTokens: number } {
  const client = {
    kind,
    labTokens: 0,
    signIn: async () => SESSION,
    restore: async () => SESSION,
    signOut: () => undefined,
    labToken: async () => {
      client.labTokens += 1;
      return 'lab-token';
    },
  };
  return client;
}

function renderPage(client: AuthClient) {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <AuthProvider client={client} initialSession={SESSION}>
        <ToastProvider>
          <ProofLabPage />
        </ToastProvider>
      </AuthProvider>
    </QueryClientProvider>,
  );
}

const fireButton = () => screen.getByRole('button', { name: /fire 20 simultaneous claims/i });

describe('Proof Lab burst path (Phase 9)', () => {
  it('on AWS (Cognito) fires ONE server-side burst: no per-claim requests, no lab token', async () => {
    const client = fakeClient('cognito');
    renderPage(client);

    expect(
      screen.getByText(/20 simultaneous claims, executed inside one Lambda against real DynamoDB/i),
    ).toBeInTheDocument();

    fireEvent.click(fireButton());
    await screen.findByRole('heading', { name: /what the server did|result/i });

    const bursts = calls.filter((c) => c.method === 'POST' && c.path === '/admin/lab/burst');
    expect(bursts).toHaveLength(1);
    // As the signed-in person, not the lab-runner: the server picks the lab volunteer.
    expect(bursts[0]!.auth).toBe('Bearer volunteer-token');
    expect(calls.filter((c) => c.path === '/claims')).toHaveLength(0);
    expect(client.labTokens).toBe(0);

    // Honest per-row status: the domain code, never an invented HTTP 409.
    expect(screen.getAllByText('INSUFFICIENT_STOCK')).toHaveLength(19);
    expect(screen.queryByText('409')).not.toBeInTheDocument();
    expect(screen.getByText(/executed inside one Lambda against real DynamoDB, in 1210 ms/i)).toBeInTheDocument();
  });

  it('locally keeps the browser-parallel path: 20 POST /claims as the lab volunteer', async () => {
    const client = fakeClient('demo');
    renderPage(client);

    fireEvent.click(fireButton());
    await waitFor(() => expect(calls.filter((c) => c.path === '/lab/state')).toHaveLength(1));

    const claims = calls.filter((c) => c.method === 'POST' && c.path === '/claims');
    expect(claims).toHaveLength(20);
    expect(claims.every((c) => c.auth === 'Bearer lab-token')).toBe(true);
    expect(calls.filter((c) => c.path === '/admin/lab/burst')).toHaveLength(0);
    expect(client.labTokens).toBe(1);
  });

  it('lets the browser path be chosen on AWS too, and says what it risks', async () => {
    renderPage(fakeClient('cognito'));

    fireEvent.click(screen.getByRole('button', { name: /run from this browser instead/i }));
    expect(screen.getByText(/20 separate HTTP requests from this browser/i)).toBeInTheDocument();
    expect(screen.getByText(/503/)).toBeInTheDocument();

    fireEvent.click(fireButton());
    await waitFor(() => expect(calls.filter((c) => c.path === '/lab/state')).toHaveLength(1));
    expect(calls.filter((c) => c.method === 'POST' && c.path === '/claims')).toHaveLength(20);
    expect(calls.filter((c) => c.path === '/admin/lab/burst')).toHaveLength(0);
  });
});
