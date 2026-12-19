/**
 * Self-registration: sign up > emailed code > sign in > wait > admin decides.
 *
 * Run end to end through the HTTP API on DynamoDB Local, with the local email +
 * password accounts standing in for Cognito. The rules that matter:
 *
 *   - a role-less token reaches ONLY the two registration routes (403 elsewhere);
 *   - identity and email come from the token, never the body; admin can never
 *     be signed up for; unknown body keys are refused;
 *   - approval is one transaction (registration + USER + ORG), safe to retry,
 *     and only one of two racing decisions wins;
 *   - once approved, the new org works inside its own space and nobody else's;
 *   - a demo reset keeps the people who signed up.
 */

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { DynamoDb } from '../src/adapters/local/db.js';
import { FakeClock } from '../src/adapters/local/fake-clock.js';
import { LocalDirectory } from '../src/adapters/local/directory.js';
import { LocalNotifier } from '../src/adapters/local/notifier.js';
import { CognitoDirectory } from '../src/adapters/aws/cognito-directory.js';
import { approveRegistration, getRegistration } from '../src/core/registration.js';
import * as k from '../src/core/keys.js';
import { rowToOrg, rowToUser } from '../src/core/rows.js';
import { seedDemoData } from '../src/core/seed.js';
import type { Directory } from '../src/ports/directory.js';
import { DEMO, makeTestApp, makeTestDb, type TestApp } from './helpers.js';
import { makeCognitoTestKit } from './cognito-tokens.js';

const NOW = '2026-12-19T10:00:00.000Z';
const PASSWORD = 'Winter-Relief-2026';

const SHELTER_FORM = {
  role: 'shelter',
  name: 'Asha Verma',
  phone: '+91 98100 12345',
  area: 'Mayur Vihar',
  lat: 28.6077,
  lng: 77.2936,
  orgName: 'Mayur Vihar Night Shelter',
  address: 'Pocket 2, Mayur Vihar Phase 1, Delhi',
};

const VOLUNTEER_FORM = {
  role: 'volunteer',
  name: 'Ravi Kumar',
  phone: '9810012345',
  area: 'Okhla',
  lat: 28.535,
  lng: 77.27,
};

describe('self-registration', () => {
  let db: DynamoDb;
  let cleanup: () => Promise<void>;
  let t: TestApp;
  let clock: FakeClock;
  let n = 0;

  beforeAll(async () => {
    ({ db, cleanup } = await makeTestDb('registration'));
    clock = new FakeClock(NOW);
    t = await makeTestApp({ db, clock, tag: 'registration', allowDemoReset: true });
  });

  afterAll(async () => {
    await t.close();
    await cleanup();
  });

  beforeEach(async () => {
    clock.set(NOW);
    // A clean table, sign-ups included (resetDemoData keeps those on
    // purpose), then the demo fixtures: one wipe per test, not two.
    await db.deleteAll();
    await seedDemoData(db, { now: NOW });
  });

  /* --------------------------------------------------------------- helpers */

  const post = (url: string, payload: unknown, token?: string) =>
    t.app.inject({
      method: 'POST',
      url,
      payload: payload as object,
      ...(token ? { headers: { authorization: `Bearer ${token}` } } : {}),
    });
  const get = (url: string, token?: string) =>
    t.app.inject({
      method: 'GET',
      url,
      ...(token ? { headers: { authorization: `Bearer ${token}` } } : {}),
    });
  const adminAuth = () => t.authHeader(DEMO.admin.userId, 'admin');

  /** Sign up + confirm + sign in. Returns the role-less token and the email. */
  async function signedUp(name = 'Test Person'): Promise<{ token: string; email: string }> {
    const email = `person-${++n}@example.test`;
    const signup = await post('/auth/local/signup', { email, password: PASSWORD, name });
    expect(signup.statusCode, signup.body).toBe(201);
    const confirm = await post('/auth/local/confirm', { email, code: signup.json().devCode });
    expect(confirm.statusCode, confirm.body).toBe(200);
    return { token: await login(email), email };
  }

  async function login(email: string): Promise<string> {
    const res = await post('/auth/local/login', { email, password: PASSWORD });
    expect(res.statusCode, res.body).toBe(200);
    return res.json().token as string;
  }

  async function submitted(form: object = SHELTER_FORM) {
    const who = await signedUp();
    const res = await post('/registrations', form, who.token);
    expect(res.statusCode, res.body).toBe(201);
    return { ...who, userId: res.json().registration.userId as string };
  }

  const approve = async (userId: string) =>
    t.app.inject({
      method: 'POST',
      url: `/admin/registrations/${userId}/approve`,
      headers: await adminAuth(),
      payload: {},
    });
  const reject = async (userId: string, reason?: string) =>
    t.app.inject({
      method: 'POST',
      url: `/admin/registrations/${userId}/reject`,
      headers: await adminAuth(),
      payload: reason ? { reason } : {},
    });

  /* ------------------------------------------------------- local accounts */

  describe('local email + password accounts (Cognito stand-in)', () => {
    it('emails a 6-digit code, and a wrong code does not confirm', async () => {
      const email = 'code@example.test';
      const res = await post('/auth/local/signup', { email, password: PASSWORD, name: 'Code Person' });
      expect(res.statusCode).toBe(201);
      const code = res.json().devCode as string;
      expect(code).toMatch(/^\d{6}$/);
      expect(t.mailLog.some((line) => line.includes(email) && line.includes(code))).toBe(true);

      const wrong = code === '000000' ? '111111' : '000000';
      const bad = await post('/auth/local/confirm', { email, code: wrong });
      expect(bad.statusCode).toBe(400);
      expect(bad.json().error).toBe('BAD_CODE');

      // Not confirmed yet: sign-in is refused with a reason, not a generic 401.
      const early = await post('/auth/local/login', { email, password: PASSWORD });
      expect(early.statusCode).toBe(403);
      expect(early.json().error).toBe('NOT_CONFIRMED');

      expect((await post('/auth/local/confirm', { email, code })).statusCode).toBe(200);
      expect((await post('/auth/local/login', { email, password: PASSWORD })).statusCode).toBe(200);
    });

    it('locks the code after 5 wrong tries; a resent code works', async () => {
      const email = 'locked@example.test';
      const res = await post('/auth/local/signup', { email, password: PASSWORD, name: 'Locked' });
      const code = res.json().devCode as string;
      const wrong = code === '000000' ? '111111' : '000000';
      for (let i = 0; i < 5; i++) await post('/auth/local/confirm', { email, code: wrong });
      const locked = await post('/auth/local/confirm', { email, code });
      expect(locked.statusCode).toBe(429);

      const resent = await post('/auth/local/resend', { email });
      expect(resent.statusCode).toBe(200);
      const fresh = await post('/auth/local/confirm', { email, code: resent.json().devCode });
      expect(fresh.statusCode).toBe(200);
    });

    it('an expired code is refused', async () => {
      const email = 'late@example.test';
      const res = await post('/auth/local/signup', { email, password: PASSWORD, name: 'Late' });
      clock.set('2026-12-19T10:11:00.000Z'); // 11 minutes later
      const late = await post('/auth/local/confirm', { email, code: res.json().devCode });
      expect(late.statusCode).toBe(400);
      expect(late.json().error).toBe('CODE_EXPIRED');
    });

    it('refuses a weak password, a taken email, and a wrong password', async () => {
      const weak = await post('/auth/local/signup', {
        email: 'weak@example.test',
        password: 'short',
        name: 'Weak',
      });
      expect(weak.statusCode).toBe(400);

      const { email } = await signedUp();
      const again = await post('/auth/local/signup', { email, password: PASSWORD, name: 'Again' });
      expect(again.statusCode).toBe(409);

      const wrongPw = await post('/auth/local/login', { email, password: 'Not-The-Password-1' });
      const noSuch = await post('/auth/local/login', {
        email: 'nobody@example.test',
        password: PASSWORD,
      });
      // The same answer for both: the API does not reveal which emails exist.
      expect(wrongPw.statusCode).toBe(401);
      expect(noSuch.statusCode).toBe(401);
      expect(wrongPw.json()).toEqual(noSuch.json());
    });

    it('stores a hash, never the password or the code', async () => {
      const res = await post('/auth/local/signup', {
        email: 'hash@example.test',
        password: PASSWORD,
        name: 'Hash',
      });
      const row = await db.get(k.localAccountKey('hash@example.test'));
      const text = JSON.stringify(row);
      expect(text).not.toContain(PASSWORD);
      expect(text).not.toContain(`"${res.json().devCode as string}"`);
    });
  });

  /* ------------------------------------------------------ waiting for admin */

  describe('before approval', () => {
    it('a role-less token reaches only the registration routes', async () => {
      const { token } = await signedUp();

      const me = await get('/auth/me', token);
      expect(me.statusCode).toBe(403);
      expect(me.json().error).toBe('NO_ROLE');
      for (const url of ['/tasks', '/claims', '/requests', '/notifications', '/orgs', '/admin/registrations']) {
        expect((await get(url, token)).statusCode, url).toBe(403);
      }

      const mine = await get('/registrations/me', token);
      expect(mine.statusCode).toBe(200);
      expect(mine.json()).toMatchObject({ registration: null, role: null });
    });

    it('validates the form: required fields per role, no admin, no unknown keys', async () => {
      const { token } = await signedUp();
      const { orgName: _o, ...noOrgName } = SHELTER_FORM;

      const cases: [string, object][] = [
        ['shelter without orgName', noOrgName],
        ['admin', { ...VOLUNTEER_FORM, role: 'admin' }],
        ['a userId in the body', { ...VOLUNTEER_FORM, userId: 'admin-demo' }],
        ['an orgId in the body', { ...SHELTER_FORM, orgId: 'shelter-a' }],
        ['an email in the body', { ...VOLUNTEER_FORM, email: 'x@example.test' }],
        ['latitude off the map', { ...VOLUNTEER_FORM, lat: 120 }],
        ['a bad phone', { ...VOLUNTEER_FORM, phone: 'call me' }],
        ['an area with #', { ...VOLUNTEER_FORM, area: 'Okhla#1' }],
      ];
      for (const [label, body] of cases) {
        const res = await post('/registrations', body, token);
        expect(res.statusCode, label).toBe(400);
      }
      // Nothing was written by any of them.
      expect((await get('/registrations/me', token)).json().registration).toBeNull();
    });

    it('records PENDING with identity from the token, and tells every admin', async () => {
      const who = await signedUp();
      const res = await post('/registrations', SHELTER_FORM, who.token);
      expect(res.statusCode).toBe(201);
      const reg = res.json().registration;
      expect(reg).toMatchObject({ status: 'PENDING', email: who.email, role: 'shelter' });

      const alerts = t.notifier.forUser(DEMO.admin.userId).filter((a) => a.kind === 'REGISTRATION');
      expect(alerts).toHaveLength(1);
      expect(alerts[0]!.message).toContain('Mayur Vihar Night Shelter');

      const queue = await t.app.inject({
        method: 'GET',
        url: '/admin/registrations',
        headers: await adminAuth(),
      });
      expect(queue.json().registrations.map((r: { userId: string }) => r.userId)).toContain(
        reg.userId,
      );
    });

    it('a second submission while pending is a 409, not a second row', async () => {
      const who = await submitted(VOLUNTEER_FORM);
      const again = await post('/registrations', SHELTER_FORM, who.token);
      expect(again.statusCode).toBe(409);
      expect(again.json().error).toBe('REGISTRATION_EXISTS');
      expect((await getRegistration(db, who.userId))!.role).toBe('volunteer');
    });

    it('an existing role holder cannot sign up again', async () => {
      const res = await post(
        '/registrations',
        VOLUNTEER_FORM,
        await t.tokenFor({ userId: DEMO.shelter.userId, role: 'shelter', orgId: 'shelter-a' }),
      );
      expect(res.statusCode).toBe(409);
      expect(res.json().error).toBe('ALREADY_HAS_ROLE');
    });
  });

  /* ------------------------------------------------------------- approval */

  describe('approval', () => {
    it('creates the USER and a verified ORG, grants the role, and the org works in its own space', async () => {
      const who = await submitted(SHELTER_FORM);
      const res = await approve(who.userId);
      expect(res.statusCode, res.body).toBe(200);
      const reg = res.json().registration;
      expect(reg.status).toBe('APPROVED');
      expect(reg.orgId).toMatch(/^org-/);

      const user = rowToUser(await db.get(k.userKey(who.userId)));
      expect(user).toMatchObject({ role: 'shelter', orgId: reg.orgId, name: 'Asha Verma' });
      const org = rowToOrg(await db.get(k.orgKey(reg.orgId)));
      expect(org).toMatchObject({
        type: 'shelter',
        name: 'Mayur Vihar Night Shelter',
        area: 'Mayur Vihar',
        verified: true,
      });
      expect(org.sample).toBeUndefined();

      expect((t.directory as LocalDirectory).grants.at(-1)).toEqual({
        userId: who.userId,
        loginName: who.email,
        role: 'shelter',
        orgId: reg.orgId,
      });
      // A welcome waiting in the new inbox.
      expect(t.notifier.forUser(who.userId).map((x) => x.kind)).toEqual(['SYSTEM']);

      // Signing in again now gives a token WITH the role and org.
      const token = await login(who.email);
      const me = await get('/auth/me', token);
      expect(me.statusCode).toBe(200);
      expect(me.json()).toMatchObject({ role: 'shelter', orgId: reg.orgId });

      // Its own space: it can raise a request for its own shelter...
      const raised = await post(
        '/requests',
        { itemId: 'BLANKET', qtyNeeded: 10, urgency: 'HIGH', peopleCount: 10 },
        token,
      );
      expect(raised.statusCode, raised.body).toBe(201);
      expect(raised.json().request.shelterId).toBe(reg.orgId);
      // ...sees only its own requests...
      const list = await get('/requests', token);
      const shelters = new Set(
        list.json().requests.map((r: { shelterId: string }) => r.shelterId),
      );
      expect([...shelters]).toEqual([reg.orgId]);
      // ...and cannot touch another shelter's.
      const other = await t.app.inject({
        method: 'PATCH',
        url: '/requests/req-a-blanket',
        headers: { authorization: `Bearer ${token}` },
        payload: { urgency: 'LOW' },
      });
      expect(other.statusCode).toBe(404);
    });

    it('a waiting user picks up the role by refreshing, without signing in again', async () => {
      const who = await submitted(VOLUNTEER_FORM);
      const before = await post('/auth/local/refresh', {}, who.token);
      expect(before.statusCode).toBe(200);
      expect(before.json()).toMatchObject({ approved: false, user: { role: null } });

      await approve(who.userId);
      const after = await post('/auth/local/refresh', {}, who.token);
      expect(after.json()).toMatchObject({ approved: true, user: { role: 'volunteer' } });
      expect((await get('/tasks', after.json().token)).statusCode).toBe(200);
      // No token, no refresh.
      expect((await post('/auth/local/refresh', {})).statusCode).toBe(401);
    });

    it('an approved volunteer gets the task board, from their own location', async () => {
      const who = await submitted(VOLUNTEER_FORM);
      expect((await approve(who.userId)).statusCode).toBe(200);
      const token = await login(who.email);
      const tasks = await get('/tasks', token);
      expect(tasks.statusCode, tasks.body).toBe(200);
      expect(rowToUser(await db.get(k.userKey(who.userId)))).toMatchObject({
        role: 'volunteer',
        lat: VOLUNTEER_FORM.lat,
        lng: VOLUNTEER_FORM.lng,
      });
    });

    it('an approved centre can stock itself from zero', async () => {
      const who = await submitted({ ...SHELTER_FORM, role: 'centre', orgName: 'East Delhi Centre' });
      const orgId = (await approve(who.userId)).json().registration.orgId as string;
      const token = await login(who.email);
      const added = await post('/centre/stock', { itemId: 'JACKET-L', delta: 12 }, token);
      expect(added.statusCode, added.body).toBe(200);
      const stock = await get('/centre/stock', token);
      expect(stock.json()).toMatchObject({ centreId: orgId });
      expect(stock.json().stock).toEqual([
        expect.objectContaining({ itemId: 'JACKET-L', available: 12, reserved: 0 }),
      ]);
    });

    it('approving twice repeats only the grant (the retry path)', async () => {
      const who = await submitted(VOLUNTEER_FORM);
      const grants = (t.directory as LocalDirectory).grants;
      const before = grants.length;
      expect((await approve(who.userId)).statusCode).toBe(200);
      expect((await approve(who.userId)).statusCode).toBe(200);
      expect(grants.length - before).toBe(2);
      // One welcome, not two.
      expect(t.notifier.forUser(who.userId)).toHaveLength(1);
    });

    it('a failed grant leaves it APPROVED with a 502-class error; approving again finishes it', async () => {
      const who = await submitted(VOLUNTEER_FORM);
      const failing: Directory = {
        grantRole: () => Promise.reject(new Error('cognito down')),
      };
      const deps = { db, clock, idGen: { next: () => `x${++n}` }, notifier: new LocalNotifier({ db, clock, idGen: { next: () => `w${++n}` }, log: false }) };

      await expect(
        approveRegistration({ ...deps, directory: failing }, 'admin-demo', who.userId),
      ).rejects.toMatchObject({ code: 'DIRECTORY_FAILED' });
      expect((await getRegistration(db, who.userId))!.status).toBe('APPROVED');

      const working = new LocalDirectory();
      await approveRegistration({ ...deps, directory: working }, 'admin-demo', who.userId);
      expect(working.grants).toHaveLength(1);
    });

    it('approve and reject racing: exactly one wins', async () => {
      const who = await submitted(SHELTER_FORM);
      const [a, r] = await Promise.all([approve(who.userId), reject(who.userId)]);
      const codes = [a.statusCode, r.statusCode].sort();
      expect(codes).toEqual([200, 409]);
      const final = (await getRegistration(db, who.userId))!.status;
      const userRow = await db.get(k.userKey(who.userId));
      // The USER row exists if and only if approval won.
      expect(Boolean(userRow)).toBe(final === 'APPROVED');
    });

    it('only an admin decides, and an unknown id is 404', async () => {
      const who = await submitted(VOLUNTEER_FORM);
      const asShelter = await t.app.inject({
        method: 'POST',
        url: `/admin/registrations/${who.userId}/approve`,
        headers: await t.authHeader(DEMO.shelter.userId, 'shelter', 'shelter-a'),
        payload: {},
      });
      expect(asShelter.statusCode).toBe(403);
      // The applicant's own role-less token cannot approve itself.
      const self = await post(`/admin/registrations/${who.userId}/approve`, {}, who.token);
      expect(self.statusCode).toBe(403);

      expect((await approve('no-such-user')).statusCode).toBe(404);
      expect((await getRegistration(db, who.userId))!.status).toBe('PENDING');
    });
  });

  /* ------------------------------------------------------------ rejection */

  describe('rejection', () => {
    it('shows the reason, lets the person apply again, and cannot then be approved without re-review', async () => {
      const who = await submitted(VOLUNTEER_FORM);
      const res = await reject(who.userId, 'Phone number did not answer');
      expect(res.statusCode).toBe(200);

      const mine = (await get('/registrations/me', who.token)).json().registration;
      expect(mine).toMatchObject({ status: 'REJECTED', rejectReason: 'Phone number did not answer' });
      // Still no role.
      expect((await get('/auth/me', await login(who.email))).statusCode).toBe(403);
      // A rejected sign-up cannot be approved.
      expect((await approve(who.userId)).statusCode).toBe(409);

      // Apply again with corrected details: back in the queue, old decision gone.
      const again = await post('/registrations', { ...VOLUNTEER_FORM, phone: '+91 98111 22222' }, who.token);
      expect(again.statusCode).toBe(201);
      const fresh = (await getRegistration(db, who.userId))!;
      expect(fresh).toMatchObject({ status: 'PENDING', phone: '+91 98111 22222' });
      expect(fresh.rejectReason).toBeUndefined();
      expect((await approve(who.userId)).statusCode).toBe(200);
    });

    it('a decided sign-up cannot be rejected', async () => {
      const who = await submitted(VOLUNTEER_FORM);
      await approve(who.userId);
      const res = await reject(who.userId);
      expect(res.statusCode).toBe(409);
      expect(res.json().error).toBe('REGISTRATION_DECIDED');
    });
  });

  /* ------------------------------------------------------------ demo reset */

  it('a demo reset keeps everyone who signed up, and the sample data comes back', async () => {
    const approved = await submitted(SHELTER_FORM);
    const orgId = (await approve(approved.userId)).json().registration.orgId as string;
    const pending = await submitted(VOLUNTEER_FORM);

    const res = await t.app.inject({
      method: 'POST',
      url: '/admin/reset-demo',
      headers: await adminAuth(),
      payload: {},
    });
    expect(res.statusCode, res.body).toBe(200);

    expect((await getRegistration(db, approved.userId))!.status).toBe('APPROVED');
    expect((await getRegistration(db, pending.userId))!.status).toBe('PENDING');
    expect(await db.get(k.userKey(approved.userId))).toBeDefined();
    expect(await db.get(k.orgKey(orgId))).toBeDefined();
    // Both can still sign in with their passwords.
    expect((await get('/auth/me', await login(approved.email))).statusCode).toBe(200);
    expect((await get('/registrations/me', await login(pending.email))).statusCode).toBe(200);
    // And the demo is back.
    expect(await db.get(k.userKey(DEMO.admin.userId))).toBeDefined();
  });
});

/* -------------------------------------------------------- Cognito adapters */

describe('Cognito: identify and the directory', () => {
  it('identify accepts a confirmed user with no group; verify still refuses one', async () => {
    const kit = await makeCognitoTestKit();
    const token = await kit.mint({ sub: 'u-1', email: 'new@example.test', emailVerified: true });
    const identity = await kit.auth.identify(token);
    expect(identity).toEqual({
      userId: 'u-1',
      loginName: 'user-u-1',
      email: 'new@example.test',
    });
    await expect(kit.auth.verify(token)).rejects.toThrow(/waiting for an admin/);
  });

  it('identify drops an unverified email and carries the principal when there is a group', async () => {
    const kit = await makeCognitoTestKit();
    const token = await kit.mint({
      sub: 'u-2',
      groups: ['shelter'],
      orgId: 'org-x',
      email: 'x@example.test',
      emailVerified: false,
    });
    const identity = await kit.auth.identify(token);
    expect(identity.email).toBeUndefined();
    expect(identity.principal).toEqual({ userId: 'u-2', role: 'shelter', orgId: 'org-x' });
  });

  it('identify refuses a bad token exactly as verify does', async () => {
    const kit = await makeCognitoTestKit();
    const expired = await kit.mint({ sub: 'u-3', expiresInSeconds: -60 });
    await expect(kit.auth.identify(expired)).rejects.toBeDefined();
    await expect(kit.auth.identify('not-a-jwt')).rejects.toBeDefined();
  });

  it('the directory sets custom:orgId first, then the group, by username', async () => {
    const sent: { name: string; input: unknown }[] = [];
    const dir = new CognitoDirectory({
      userPoolId: 'ap-south-1_AbCdEf123',
      client: {
        send: async (cmd) => {
          sent.push({ name: cmd.constructor.name, input: cmd.input });
          return {};
        },
      },
    });
    await dir.grantRole({ userId: 'u-1', loginName: 'asha@example.test', role: 'shelter', orgId: 'org-1' });
    expect(sent).toEqual([
      {
        name: 'AdminUpdateUserAttributesCommand',
        input: {
          UserPoolId: 'ap-south-1_AbCdEf123',
          Username: 'asha@example.test',
          UserAttributes: [{ Name: 'custom:orgId', Value: 'org-1' }],
        },
      },
      {
        name: 'AdminAddUserToGroupCommand',
        input: { UserPoolId: 'ap-south-1_AbCdEf123', Username: 'asha@example.test', GroupName: 'shelter' },
      },
    ]);
  });

  it('a directory failure surfaces as an error, never a silent success', async () => {
    const dir = new CognitoDirectory({
      userPoolId: 'ap-south-1_AbCdEf123',
      client: { send: () => Promise.reject(new Error('AccessDenied')) },
    });
    await expect(
      dir.grantRole({ userId: 'u', loginName: 'u', role: 'volunteer' }),
    ).rejects.toThrow('AccessDenied');
  });
});

