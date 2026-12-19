/**
 * Phase 8: the AWS operator scripts' logic, without an AWS account.
 *
 *  - S1: seed-aws refuses a table that already holds claims (DynamoDB Local).
 *  - ensureDemoUser: idempotent Cognito user setup, exactly one role group,
 *    custom:orgId, permanent password (fake Cognito client).
 *  - outputsToEnvFiles: stack outputs -> .env.aws and frontend/.env.production.
 */

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  AdminAddUserToGroupCommand,
  AdminCreateUserCommand,
  AdminGetUserCommand,
  AdminListGroupsForUserCommand,
  AdminRemoveUserFromGroupCommand,
  AdminSetUserPasswordCommand,
  AdminUpdateUserAttributesCommand,
  UserNotFoundException,
} from '@aws-sdk/client-cognito-identity-provider';
import {
  DEMO_ACCOUNTS,
  ensureDemoUser,
  findAnyClaim,
  outputsToEnvFiles,
  parseEnvFile,
  regionFromSamconfig,
  resolveRegion,
} from '../../scripts/lib/aws-ops.js';
import { checksumParams, formatTally } from '../../scripts/lib/live-api.js';
import { createS3Client, makeS3Storage } from '../src/adapters/aws/storage.js';
import { FakeClock } from '../src/adapters/local/fake-clock.js';
import { resetDemoData } from '../src/core/seed.js';
import type { DynamoDb } from '../src/adapters/local/db.js';
import { makeTestApp, makeTestDb, type TestApp } from './helpers.js';

describe('S1: refuse to seed over claims', () => {
  let h: { db: DynamoDb; cleanup: () => Promise<void> };
  let t: TestApp;

  beforeAll(async () => {
    h = await makeTestDb('scripts-aws');
    t = await makeTestApp({ db: h.db, tag: 'scripts-aws' });
  });
  afterAll(async () => {
    await t.close();
    await h.cleanup();
  });
  beforeEach(async () => {
    await resetDemoData(h.db);
  });

  it('finds nothing on a freshly seeded table', async () => {
    expect(await findAnyClaim(h.db)).toBeUndefined();
  });

  it('finds a claim once one exists', async () => {
    const res = await t.app.inject({
      method: 'POST',
      url: '/claims',
      headers: await t.authHeader('vol-demo', 'volunteer'),
      payload: { claimId: 'c-s1', requestId: 'req-b-blanket', centreId: 'centre-north', qty: 1 },
    });
    expect(res.statusCode, res.body).toBe(201);
    expect(await findAnyClaim(h.db)).toBe('c-s1');
  });

  it('finds a Proof Lab claim too', async () => {
    const res = await t.app.inject({
      method: 'POST',
      url: '/admin/lab/burst',
      headers: await t.authHeader('admin-demo', 'admin'),
    });
    expect(res.statusCode).toBe(200);
    expect(await findAnyClaim(h.db)).toBeDefined();
  });
});

/* ---------------------------------------------------------------- Cognito */

class FakeCognito {
  users = new Map<
    string,
    { sub: string; attrs: Record<string, string>; groups: Set<string>; password?: string; permanent?: boolean }
  >();
  calls: string[] = [];
  private n = 0;

  async send(cmd: { input: Record<string, unknown> }): Promise<unknown> {
    const name = cmd.constructor.name;
    this.calls.push(name);
    const input = cmd.input as { Username: string; GroupName?: string };
    const user = this.users.get(input.Username);
    if (cmd instanceof AdminGetUserCommand) {
      if (!user) throw new UserNotFoundException({ message: 'User does not exist.', $metadata: {} });
      return {
        UserAttributes: [
          { Name: 'sub', Value: user.sub },
          ...Object.entries(user.attrs).map(([Name, Value]) => ({ Name, Value })),
        ],
      };
    }
    if (cmd instanceof AdminCreateUserCommand) {
      this.users.set(input.Username, {
        sub: `00000000-0000-4000-8000-00000000000${++this.n}`,
        attrs: {},
        groups: new Set(),
      });
      return {};
    }
    if (!user) throw new Error(`${name} on missing user`);
    if (cmd instanceof AdminUpdateUserAttributesCommand) {
      for (const a of (cmd.input.UserAttributes ?? []) as { Name: string; Value: string }[]) {
        if (a.Value === '') delete user.attrs[a.Name];
        else user.attrs[a.Name] = a.Value;
      }
      return {};
    }
    if (cmd instanceof AdminSetUserPasswordCommand) {
      user.password = cmd.input.Password as string;
      user.permanent = cmd.input.Permanent as boolean;
      return {};
    }
    if (cmd instanceof AdminListGroupsForUserCommand) {
      return { Groups: [...user.groups].map((GroupName) => ({ GroupName })) };
    }
    if (cmd instanceof AdminRemoveUserFromGroupCommand) {
      user.groups.delete(input.GroupName!);
      return {};
    }
    if (cmd instanceof AdminAddUserToGroupCommand) {
      user.groups.add(input.GroupName!);
      return {};
    }
    throw new Error(`unexpected ${name}`);
  }
}

describe('ensureDemoUser', () => {
  const POOL = 'ap-south-1_AbCdEf123';
  const PASSWORD = 'Throwaway-Demo-2026';

  it('has the 4 role accounts plus the lab runner, all labelled sample', () => {
    expect(DEMO_ACCOUNTS.map((a) => a.username)).toEqual([
      'demo-volunteer',
      'demo-shelter',
      'demo-centre',
      'demo-admin',
      'lab-runner',
    ]);
    for (const a of DEMO_ACCOUNTS) expect(a.name).toMatch(/\(sample\)$/);
  });

  it('creates a user with its group, org and a permanent password, and returns its sub', async () => {
    const cognito = new FakeCognito();
    const shelter = DEMO_ACCOUNTS.find((a) => a.key === 'shelter')!;
    const { sub, created } = await ensureDemoUser(cognito as never, POOL, shelter, PASSWORD);

    expect(created).toBe(true);
    const user = cognito.users.get('demo-shelter')!;
    expect(sub).toBe(user.sub);
    expect([...user.groups]).toEqual(['shelter']);
    expect(user.attrs['custom:orgId']).toBe('shelter-a');
    expect(user.permanent).toBe(true);
    expect(user.password).toBe(PASSWORD);
  });

  it('is idempotent: a second run keeps the same sub and does not recreate', async () => {
    const cognito = new FakeCognito();
    const vol = DEMO_ACCOUNTS.find((a) => a.key === 'volunteer')!;
    const first = await ensureDemoUser(cognito as never, POOL, vol, PASSWORD);
    const second = await ensureDemoUser(cognito as never, POOL, vol, PASSWORD);
    expect(second).toEqual({ sub: first.sub, created: false });
    expect(cognito.calls.filter((c) => c === 'AdminCreateUserCommand')).toHaveLength(1);
  });

  it('leaves exactly one role group, removing a stray one', async () => {
    const cognito = new FakeCognito();
    const admin = DEMO_ACCOUNTS.find((a) => a.key === 'admin')!;
    await ensureDemoUser(cognito as never, POOL, admin, PASSWORD);
    cognito.users.get('demo-admin')!.groups.add('volunteer');
    cognito.users.get('demo-admin')!.groups.add('beta-testers');
    await ensureDemoUser(cognito as never, POOL, admin, PASSWORD);
    expect([...cognito.users.get('demo-admin')!.groups].sort()).toEqual(['admin', 'beta-testers']);
  });

  it('the lab runner is a volunteer with no org', async () => {
    const cognito = new FakeCognito();
    const lab = DEMO_ACCOUNTS.find((a) => a.key === 'lab')!;
    await ensureDemoUser(cognito as never, POOL, lab, PASSWORD);
    const user = cognito.users.get('lab-runner')!;
    expect([...user.groups]).toEqual(['volunteer']);
    expect(user.attrs['custom:orgId']).toBeUndefined();
  });
});

/* ------------------------------------------------------- outputs -> env */

describe('outputsToEnvFiles', () => {
  const OUTPUTS = {
    ApiUrl: 'https://abc123.execute-api.ap-south-1.amazonaws.com',
    UserPoolId: 'ap-south-1_AbCdEf123',
    UserPoolClientId: '1example23456789abcdefghij',
    BucketName: 'winterrelief-proofbucket-xyz',
    TableName: 'winterrelief-Table-ABC',
    AlertTopicArn: 'arn:aws:sns:ap-south-1:123456789012:winterrelief-AlertTopic-X',
    Region: 'ap-south-1',
    DashboardUrl: 'https://example',
  };

  it('writes the API env, keeping an existing password and secret', () => {
    const files = outputsToEnvFiles(
      OUTPUTS,
      { DEMO_PASSWORD: 'Kept-Password-123', STORAGE_SIGNING_SECRET: 'kept-secret-0123456789' },
      () => 'fresh-secret',
    );
    const env = parseEnvFile(files.envAws);
    expect(env).toMatchObject({
      APP_ENV: 'aws',
      AWS_REGION: 'ap-south-1',
      TABLE_NAME: 'winterrelief-Table-ABC',
      COGNITO_USER_POOL_ID: 'ap-south-1_AbCdEf123',
      COGNITO_CLIENT_ID: '1example23456789abcdefghij',
      PROOF_BUCKET: 'winterrelief-proofbucket-xyz',
      ALERT_TOPIC_ARN: OUTPUTS.AlertTopicArn,
      DEMO_PASSWORD: 'Kept-Password-123',
      STORAGE_SIGNING_SECRET: 'kept-secret-0123456789',
    });
  });

  it('writes the frontend env for Cognito mode', () => {
    const files = outputsToEnvFiles(OUTPUTS, { DEMO_PASSWORD: 'Kept-Password-123' }, () => 's');
    expect(parseEnvFile(files.envProduction)).toEqual({
      VITE_API_URL: OUTPUTS.ApiUrl,
      VITE_AUTH_MODE: 'cognito',
      VITE_AWS_REGION: 'ap-south-1',
      VITE_COGNITO_USER_POOL_ID: 'ap-south-1_AbCdEf123',
      VITE_COGNITO_CLIENT_ID: '1example23456789abcdefghij',
      VITE_DEMO_PASSWORD: 'Kept-Password-123',
    });
  });

  it('never prints the password in the Amplify list', () => {
    const files = outputsToEnvFiles(OUTPUTS, { DEMO_PASSWORD: 'Kept-Password-123' }, () => 's');
    expect(files.amplifyVars.join('\n')).not.toContain('Kept-Password-123');
  });

  it('refuses outputs from some other stack', () => {
    expect(() => outputsToEnvFiles({ ApiUrl: 'x' }, {}, () => 's')).toThrow(/UserPoolId/);
  });
});

/* -------------------------------------------- region (Phase 9: no ap-south-1) */

describe('resolveRegion', () => {
  const SAMCONFIG = [
    'version = 0.1',
    '[default.deploy.parameters]',
    'stack_name = "winterrelief"',
    'region = "ap-southeast-2"',
    '[default.global.parameters]',
    'region = "ap-southeast-2"',
  ].join('\n');

  it('reads the deploy region from samconfig.toml', () => {
    expect(regionFromSamconfig(SAMCONFIG)).toBe('ap-southeast-2');
    expect(regionFromSamconfig('version = 0.1')).toBeUndefined();
  });

  it('prefers --region, then samconfig.toml, then AWS_REGION', () => {
    expect(resolveRegion({ arg: 'eu-west-1', samconfig: SAMCONFIG, env: { AWS_REGION: 'us-west-2' } })).toBe(
      'eu-west-1',
    );
    expect(resolveRegion({ samconfig: SAMCONFIG, env: { AWS_REGION: 'us-west-2' } })).toBe('ap-southeast-2');
    expect(resolveRegion({ env: { AWS_REGION: 'us-west-2' } })).toBe('us-west-2');
    expect(resolveRegion({ env: { AWS_DEFAULT_REGION: 'ca-central-1' } })).toBe('ca-central-1');
  });

  it('refuses to guess a region (never falls back to a hardcoded one)', () => {
    expect(() => resolveRegion({ env: {} })).toThrow(/region/i);
  });

  it('refuses something that is not a region name', () => {
    expect(() => resolveRegion({ arg: 'sydney', env: {} })).toThrow(/region/i);
  });
});

/* -------------------------------------------- live-api helpers (Phase 9) */

describe('live-api helpers', () => {
  it('finds checksum params a presigned PUT must not carry (P8-6)', () => {
    expect(
      checksumParams(
        'https://b.s3.ap-southeast-2.amazonaws.com/k?X-Amz-Signature=x&x-amz-checksum-crc32=AAAA&x-amz-sdk-checksum-algorithm=CRC32',
      ),
    ).toEqual(['x-amz-checksum-crc32', 'x-amz-sdk-checksum-algorithm']);
    expect(checksumParams('https://b.s3.ap-southeast-2.amazonaws.com/k?X-Amz-Signature=x')).toEqual([]);
  });

  it('tallies statuses in order', () => {
    expect(formatTally([409, 201, 409, 429, 503])).toBe('201=1 409=2 429=1 503=1');
  });

  it('the production S3 client presigns on the regional host with no checksum params', async () => {
    const client = createS3Client({
      region: 'ap-southeast-2',
      credentials: { accessKeyId: 'AKIDEXAMPLE', secretAccessKey: 'secret' },
    });
    const storage = makeS3Storage({
      bucket: 'winterrelief-proofbucket-xyz',
      region: 'ap-southeast-2',
      clock: new FakeClock('2026-12-19T00:00:00.000Z'),
      client,
    });
    const target = await storage.createUploadUrl('proofs/c1/a.jpg', 'image/jpeg', 300);
    expect(new URL(target.url).hostname).toBe('winterrelief-proofbucket-xyz.s3.ap-southeast-2.amazonaws.com');
    expect(checksumParams(target.url)).toEqual([]);
  });
});
