/**
 * Phase 8: the Cognito AuthClient, against a fake CognitoAuth (no network).
 *
 * The client signs in to the seeded demo users with the throwaway demo
 * password (VITE_DEMO_PASSWORD), keeps the ID token fresh before it expires,
 * and asks the API (/auth/me) who the token says it is: the server is the
 * source of truth for role and org, never the browser's decoding of a JWT.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CognitoAuthClient, type CognitoAuthLike } from './CognitoAuthClient.js';

const NOW = Date.parse('2026-12-18T10:00:00.000Z');

function jwt(payload: Record<string, unknown>): string {
  const b64 = (o: object) => btoa(JSON.stringify(o)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
  return `${b64({ alg: 'RS256' })}.${b64(payload)}.sig`;
}

function tokens(sub: string, expSeconds: number, extra: Record<string, unknown> = {}) {
  const payload = { sub, exp: expSeconds, name: 'Demo Shelter Manager (sample)', ...extra };
  const id = jwt(payload);
  return { idToken: { payload, toString: () => id }, accessToken: { payload: {}, toString: () => 'access' } };
}

function fakeAuth(opts: { signedIn?: boolean } = {}) {
  let current: ReturnType<typeof tokens> | undefined;
  let n = 0;
  const auth = {
    signIn: vi.fn(async ({ username }: { username: string; password?: string }) => {
      if (opts.signedIn && !current) {
        const err = new Error('There is already a signed in user.');
        err.name = 'UserAlreadyAuthenticatedException';
        opts.signedIn = false;
        throw err;
      }
      current = tokens(`sub-${username}`, Math.floor(NOW / 1000) + 3600);
      return { isSignedIn: true, nextStep: { signInStep: 'DONE' } };
    }),
    fetchAuthSession: vi.fn(async (o?: { forceRefresh?: boolean }) => {
      if (current && o?.forceRefresh) {
        n += 1;
        current = tokens(String(current.idToken.payload.sub), Math.floor(Date.now() / 1000) + 3600, { n });
      }
      return current ? { tokens: current } : {};
    }),
    signOut: vi.fn(async () => {
      current = undefined;
    }),
    /** Test hook: make the next refresh find no session (refresh token revoked). */
    revoke: () => {
      current = undefined;
    },
  };
  return auth;
}

const me = vi.fn(async (token: string) => {
  const payload = JSON.parse(atob(token.split('.')[1]!.replace(/-/g, '+').replace(/_/g, '/')));
  return { userId: String(payload.sub), role: 'shelter', orgId: 'shelter-a' };
});

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  me.mockClear();
});
afterEach(() => {
  vi.useRealTimers();
});

function make(auth = fakeAuth(), lab = fakeAuth(), password: string | undefined = 'Throwaway-Demo-2026') {
  const client = new CognitoAuthClient({
    auth: auth as unknown as CognitoAuthLike,
    labAuth: () => lab as unknown as CognitoAuthLike,
    demoPassword: password,
    me,
  });
  return { client, auth, lab };
}

describe('CognitoAuthClient', () => {
  it('is the cognito kind', () => {
    expect(make().client.kind).toBe('cognito');
  });

  it('signs in a demo user with the demo password and takes role and org from the server', async () => {
    const { client, auth } = make();
    const session = await client.signIn('demo-shelter');

    expect(auth.signIn).toHaveBeenCalledWith({
      username: 'demo-shelter',
      password: 'Throwaway-Demo-2026',
    });
    expect(me).toHaveBeenCalledWith(session.token);
    expect(session).toMatchObject({
      userId: 'sub-demo-shelter',
      role: 'shelter',
      orgId: 'shelter-a',
      name: 'Demo Shelter Manager (sample)',
      lat: null,
      lng: null,
    });
  });

  it('refuses clearly when the build has no demo password', async () => {
    const { client } = make(fakeAuth(), fakeAuth(), '');
    await expect(client.signIn('demo-admin')).rejects.toThrow(/VITE_DEMO_PASSWORD/);
  });

  it('signs a stale user out first instead of failing with "already signed in"', async () => {
    const auth = fakeAuth({ signedIn: true });
    const { client } = make(auth);
    await expect(client.signIn('demo-centre')).resolves.toMatchObject({ userId: 'sub-demo-centre' });
    expect(auth.signOut).toHaveBeenCalled();
  });

  it('refuses a sign-in that needs another step (e.g. a new password)', async () => {
    const auth = fakeAuth();
    auth.signIn.mockResolvedValueOnce({
      isSignedIn: false,
      nextStep: { signInStep: 'CONFIRM_SIGN_IN_WITH_NEW_PASSWORD_REQUIRED' },
    });
    const { client } = make(auth);
    await expect(client.signIn('demo-admin')).rejects.toThrow(/CONFIRM_SIGN_IN_WITH_NEW_PASSWORD_REQUIRED/);
  });

  it('restores a stored session and re-checks it with the server', async () => {
    const auth = fakeAuth();
    const first = make(auth);
    await first.client.signIn('demo-shelter');
    me.mockClear();

    const again = make(auth);
    const restored = await again.client.restore();
    expect(restored?.userId).toBe('sub-demo-shelter');
    expect(me).toHaveBeenCalledTimes(1);
  });

  it('restores nothing when nothing is stored', async () => {
    expect(await make().client.restore()).toBeNull();
  });

  it('drops a stored session the server no longer accepts', async () => {
    const auth = fakeAuth();
    await make(auth).client.signIn('demo-shelter');
    me.mockRejectedValueOnce(Object.assign(new Error('401'), { status: 401 }));
    expect(await make(auth).client.restore()).toBeNull();
    expect(auth.signOut).toHaveBeenCalled();
  });

  it('refreshes the ID token before it expires and publishes the new session', async () => {
    const { client, auth } = make();
    const seen: (string | null)[] = [];
    client.subscribe((s) => seen.push(s ? s.token : null));
    const session = await client.signIn('demo-shelter');

    // Not yet: the token is good for an hour.
    await vi.advanceTimersByTimeAsync(50 * 60 * 1000);
    expect(seen).toEqual([]);

    // Five minutes before expiry it refreshes.
    await vi.advanceTimersByTimeAsync(6 * 60 * 1000);
    expect(auth.fetchAuthSession).toHaveBeenCalledWith({ forceRefresh: true });
    expect(seen).toHaveLength(1);
    expect(seen[0]).not.toBe(session.token);
  });

  it('publishes a sign-out when the refresh finds the session revoked', async () => {
    const { client, auth } = make();
    const seen: (string | null)[] = [];
    client.subscribe((s) => seen.push(s ? s.token : null));
    await client.signIn('demo-shelter');
    auth.revoke();

    await vi.advanceTimersByTimeAsync(56 * 60 * 1000);
    expect(seen).toEqual([null]);
  });

  it('signOut clears the Cognito session and stops refreshing', async () => {
    const { client, auth } = make();
    await client.signIn('demo-shelter');
    client.signOut();
    expect(auth.signOut).toHaveBeenCalled();

    auth.fetchAuthSession.mockClear();
    await vi.advanceTimersByTimeAsync(2 * 60 * 60 * 1000);
    expect(auth.fetchAuthSession).not.toHaveBeenCalled();
  });

  it('labToken signs in lab-runner on its own session, leaving the user signed in', async () => {
    const { client, auth, lab } = make();
    await client.signIn('demo-admin');
    const token = await client.labToken();

    expect(lab.signIn).toHaveBeenCalledWith({ username: 'lab-runner', password: 'Throwaway-Demo-2026' });
    expect(token).toContain('.');
    expect(auth.signOut).not.toHaveBeenCalled();
  });
});

/* ------------------------------------------------ self-registration (sign-up) */

describe('CognitoAuthClient accounts (sign-up)', () => {
  /** The API's answer for a user in no group: 403 NO_ROLE. */
  async function noRole(): Promise<never> {
    const { ApiError } = await import('../api/client.js');
    throw new ApiError('waiting', 403, 'NO_ROLE');
  }

  it('signs up with the email as username, and confirms with the code', async () => {
    const auth = {
      ...fakeAuth(),
      signUp: vi.fn(async () => ({})),
      confirmSignUp: vi.fn(async () => ({})),
      resendSignUpCode: vi.fn(async () => ({})),
    };
    const { client } = make(auth);
    await client.accounts.signUp({ email: 'asha@example.test', password: 'Winter-Relief-2026', name: 'Asha' });
    expect(auth.signUp).toHaveBeenCalledWith({
      username: 'asha@example.test',
      password: 'Winter-Relief-2026',
      options: { userAttributes: { email: 'asha@example.test', name: 'Asha' } },
    });
    await client.accounts.confirmSignUp('asha@example.test', '123456');
    expect(auth.confirmSignUp).toHaveBeenCalledWith({
      username: 'asha@example.test',
      confirmationCode: '123456',
    });
  });

  it('turns Cognito exceptions into codes the screens understand', async () => {
    const taken = Object.assign(new Error('User already exists'), { name: 'UsernameExistsException' });
    const badCode = Object.assign(new Error('Invalid code'), { name: 'CodeMismatchException' });
    const auth = {
      ...fakeAuth(),
      signUp: vi.fn(async () => {
        throw taken;
      }),
      confirmSignUp: vi.fn(async () => {
        throw badCode;
      }),
    };
    const { client } = make(auth);
    await expect(
      client.accounts.signUp({ email: 'a@example.test', password: 'x', name: 'A' }),
    ).rejects.toMatchObject({ code: 'EMAIL_TAKEN' });
    await expect(client.accounts.confirmSignUp('a@example.test', '000000')).rejects.toMatchObject({
      code: 'BAD_CODE',
    });
  });

  it('an unconfirmed sign-in is NOT_CONFIRMED, so the screen can ask for the code', async () => {
    const auth = {
      ...fakeAuth(),
      signIn: vi.fn(async () => ({ isSignedIn: false, nextStep: { signInStep: 'CONFIRM_SIGN_UP' } })),
    };
    const { client } = make(auth);
    await expect(
      client.accounts.signInWithPassword('a@example.test', 'Winter-Relief-2026'),
    ).rejects.toMatchObject({ code: 'NOT_CONFIRMED' });
  });

  it('a user in no group signs in as WAITING, and is not signed out on restore', async () => {
    const auth = fakeAuth();
    me.mockImplementationOnce(noRole).mockImplementationOnce(noRole).mockImplementationOnce(noRole);
    const { client } = make(auth);

    const result = await client.accounts.signInWithPassword('asha@example.test', 'Winter-Relief-2026');
    expect(result.kind).toBe('pending');
    if (result.kind === 'pending') expect(result.account.userId).toBe('sub-asha@example.test');

    // A reload: restore() finds no session, but must keep the Cognito tokens...
    expect(await client.restore()).toBeNull();
    expect(auth.signOut).not.toHaveBeenCalled();
    // ...so the waiting account comes back.
    expect(await client.accounts.restorePending()).toMatchObject({ userId: 'sub-asha@example.test' });
  });

  it('after approval, refresh forces a new token and comes back with the role', async () => {
    const auth = fakeAuth();
    me.mockImplementationOnce(noRole);
    const { client } = make(auth);
    expect((await client.accounts.signInWithPassword('asha@example.test', 'pw')).kind).toBe('pending');

    // The admin approved: /auth/me now answers with a role (the default mock).
    const after = await client.accounts.refresh();
    expect(auth.fetchAuthSession).toHaveBeenLastCalledWith({ forceRefresh: true });
    expect(after).toMatchObject({ kind: 'session', session: { role: 'shelter' } });
  });
});
