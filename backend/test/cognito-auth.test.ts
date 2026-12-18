/**
 * Phase 8 (S11): the Cognito token verifier.
 *
 *   userId = sub (opaque, AGENTS.md rule 8)
 *   role   = the ONE role group in cognito:groups (none, or two, -> 403)
 *   orgId  = custom:orgId
 *
 * It verifies ID tokens, because custom attributes are only in the ID token.
 */

import { beforeAll, describe, expect, it, vi } from 'vitest';
import { SignJWT } from 'jose';
import { NoRoleError, type Auth } from '../src/ports/auth.js';
import { composeAuth } from '../src/http/compose-auth.js';
import { loadConfig } from '../src/config.js';
import { buildApp } from '../src/http/app.js';
import type { AppDeps } from '../src/http/deps.js';
import { makeCognitoTestKit, TEST_ISSUER, type CognitoTestKit } from './cognito-tokens.js';
import { AWS_ENV } from './aws-env.js';

const SUB = '7d1e4c2a-90b1-4c5e-a1f0-3b2c4d5e6f70';

let kit: CognitoTestKit;

beforeAll(async () => {
  kit = await makeCognitoTestKit();
});

describe('CognitoAuth.verify', () => {
  it('is an external verifier and cannot issue demo tokens', () => {
    expect(kit.auth.kind).toBe('external');
    expect((kit.auth as Auth).issueDemoToken).toBeUndefined();
  });

  it('maps sub, the role group and custom:orgId', async () => {
    const token = await kit.mint({ sub: SUB, groups: ['shelter'], orgId: 'shelter-a' });
    expect(await kit.auth.verify(token)).toEqual({
      userId: SUB,
      role: 'shelter',
      orgId: 'shelter-a',
    });
  });

  it('leaves orgId out when the user has none (volunteer, admin)', async () => {
    const token = await kit.mint({ sub: SUB, groups: ['volunteer'] });
    expect(await kit.auth.verify(token)).toEqual({ userId: SUB, role: 'volunteer' });
  });

  it('ignores groups that are not roles', async () => {
    const token = await kit.mint({ sub: SUB, groups: ['beta-testers', 'centre'], orgId: 'c-1' });
    expect((await kit.auth.verify(token)).role).toBe('centre');
  });

  it('refuses a user with no group as NoRoleError (403, not 401)', async () => {
    const token = await kit.mint({ sub: SUB });
    await expect(kit.auth.verify(token)).rejects.toBeInstanceOf(NoRoleError);
  });

  it('refuses a user whose only groups are not roles', async () => {
    const token = await kit.mint({ sub: SUB, groups: ['Admins'] });
    await expect(kit.auth.verify(token)).rejects.toBeInstanceOf(NoRoleError);
  });

  it('refuses a user in two role groups rather than guessing', async () => {
    const token = await kit.mint({ sub: SUB, groups: ['volunteer', 'admin'] });
    await expect(kit.auth.verify(token)).rejects.toBeInstanceOf(NoRoleError);
  });

  it('refuses a token for another app client', async () => {
    const token = await kit.mint({ sub: SUB, groups: ['admin'], audience: 'some-other-client' });
    await expect(kit.auth.verify(token)).rejects.toThrow();
    await expect(kit.auth.verify(token)).rejects.not.toBeInstanceOf(NoRoleError);
  });

  it('refuses a token from another user pool', async () => {
    const token = await kit.mint({
      sub: SUB,
      groups: ['admin'],
      issuer: TEST_ISSUER.replace('AbCdEf123', 'Zz9Zz9Zz9'),
    });
    await expect(kit.auth.verify(token)).rejects.toThrow();
  });

  it('refuses an expired token', async () => {
    const token = await kit.mint({ sub: SUB, groups: ['admin'], expiresInSeconds: -60 });
    await expect(kit.auth.verify(token)).rejects.toThrow();
  });

  it('refuses an access token (no custom:orgId in it)', async () => {
    const token = await kit.mint({ sub: SUB, groups: ['admin'], tokenUse: 'access' });
    await expect(kit.auth.verify(token)).rejects.toThrow();
  });

  it('refuses an HS256 token signed with the published demo secret', async () => {
    const forged = await new SignJWT({ token_use: 'id', 'cognito:groups': ['admin'] })
      .setProtectedHeader({ alg: 'HS256', kid: 'test-key-1' })
      .setSubject(SUB)
      .setIssuer(TEST_ISSUER)
      .setAudience('1example23456789abcdefghij')
      .setIssuedAt()
      .setExpirationTime('1h')
      .sign(new TextEncoder().encode('local-dev-only-not-a-secret'));
    await expect(kit.auth.verify(forged)).rejects.toThrow();
  });

  it('refuses garbage', async () => {
    await expect(kit.auth.verify('not.a.jwt')).rejects.toThrow();
    await expect(kit.auth.verify('')).rejects.toThrow();
  });
});

describe('Cognito through composeAuth and the app', () => {
  it('composeAuth hands back the Cognito verifier on AWS', () => {
    const auth = composeAuth(loadConfig(AWS_ENV), { warn: vi.fn(), aws: kit.auth });
    expect(auth).toBe(kit.auth);
  });

  async function awsApp() {
    const deps = {
      env: 'aws',
      auth: kit.auth,
      claimTtlSeconds: 900,
      uploadUrlTtlSeconds: 300,
      downloadUrlTtlSeconds: 900,
      shortageWaitMinutes: 2,
      jobsEnabled: false,
      allowDemoReset: false,
    } as unknown as AppDeps;
    return buildApp({ deps, logLevel: 'silent' });
  }

  it('GET /auth/me answers 200 with the token identity', async () => {
    const app = await awsApp();
    const token = await kit.mint({ sub: SUB, groups: ['centre'], orgId: 'centre-north' });
    const res = await app.inject({
      method: 'GET',
      url: '/auth/me',
      headers: { authorization: `Bearer ${token}` },
    });
    await app.close();
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ userId: SUB, role: 'centre', orgId: 'centre-north' });
  });

  it('a signed-in user with no group gets 403 NO_ROLE, not 401', async () => {
    const app = await awsApp();
    const token = await kit.mint({ sub: SUB });
    const res = await app.inject({
      method: 'GET',
      url: '/auth/me',
      headers: { authorization: `Bearer ${token}` },
    });
    await app.close();
    expect(res.statusCode).toBe(403);
    expect(res.json().error).toBe('NO_ROLE');
  });

  it('a bad token is still 401', async () => {
    const app = await awsApp();
    const res = await app.inject({
      method: 'GET',
      url: '/auth/me',
      headers: { authorization: 'Bearer not.a.jwt' },
    });
    await app.close();
    expect(res.statusCode).toBe(401);
  });
});
