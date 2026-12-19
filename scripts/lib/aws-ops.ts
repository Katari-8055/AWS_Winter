/**
 * Pure-ish helpers behind the AWS operator scripts, kept apart from the
 * scripts' main() so backend/test/scripts-aws.test.ts can test them without an
 * AWS account (the Cognito client is injected; the Db is DynamoDB Local).
 *
 * Nothing here prints a password, and nothing here reads process.env.
 */

import {
  AdminAddUserToGroupCommand,
  AdminCreateUserCommand,
  AdminGetUserCommand,
  AdminListGroupsForUserCommand,
  AdminRemoveUserFromGroupCommand,
  AdminSetUserPasswordCommand,
  AdminUpdateUserAttributesCommand,
  UserNotFoundException,
  type CognitoIdentityProviderClient,
} from '@aws-sdk/client-cognito-identity-provider';
import type { Db } from '../../backend/src/ports/db.js';
import type { Role } from '../../backend/src/core/types.js';
import * as k from '../../backend/src/core/keys.js';

/* --------------------------------------------------------------- S1 guard */

/**
 * Pre-flight S1: seeding over a table that holds claims resets stock and
 * request counters underneath live claims and breaks rule 8. Every claim
 * belongs to a request, so walking the request list (GSI2 REQ_ALL) and asking
 * each request's claim partition for one row finds any claim, lab ones included.
 */
export async function findAnyClaim(db: Db): Promise<string | undefined> {
  const requests = await db.queryAll<{ reqId?: string }>({
    index: 'GSI2',
    pk: k.PARTITION.allRequests,
  });
  for (const r of requests) {
    if (!r.reqId) continue;
    const page = await db.query<{ claimId?: string }>({
      index: 'GSI2',
      pk: k.requestClaimsPartition(r.reqId),
      limit: 1,
    });
    const claim = page.items[0];
    if (claim) return claim.claimId ?? r.reqId;
  }
  return undefined;
}

/* ---------------------------------------------------------- demo accounts */

export type DemoAccountKey = 'volunteer' | 'shelter' | 'centre' | 'admin' | 'lab';

export interface DemoAccount {
  key: DemoAccountKey;
  /** The Cognito username the "Try as ..." buttons sign in with. */
  username: string;
  role: Role;
  /** custom:orgId, as seeded in backend/src/core/seed.ts. */
  orgId?: string;
  name: string;
}

/** Labelled demo accounts (AGENTS.md rule 13). Orgs match the seed. */
export const DEMO_ACCOUNTS: readonly DemoAccount[] = [
  { key: 'volunteer', username: 'demo-volunteer', role: 'volunteer', name: 'Demo Volunteer (sample)' },
  { key: 'shelter', username: 'demo-shelter', role: 'shelter', orgId: 'shelter-a', name: 'Demo Shelter Manager (sample)' },
  { key: 'centre', username: 'demo-centre', role: 'centre', orgId: 'centre-north', name: 'Demo Centre Staff (sample)' },
  { key: 'admin', username: 'demo-admin', role: 'admin', name: 'Demo Admin (sample)' },
  { key: 'lab', username: 'lab-runner', role: 'volunteer', name: 'Proof Lab Runner (sample)' },
];

const ROLE_GROUPS: readonly Role[] = ['volunteer', 'shelter', 'centre', 'admin'];

type CognitoLike = Pick<CognitoIdentityProviderClient, 'send'>;

function subOf(attrs: { Name?: string; Value?: string }[] | undefined): string | undefined {
  return attrs?.find((a) => a.Name === 'sub')?.Value;
}

/**
 * Makes one demo user exist exactly as specified, and returns its `sub`.
 * Idempotent: an existing user is updated, never recreated (its sub, which
 * the table's rows reference, stays the same).
 */
export async function ensureDemoUser(
  cognito: CognitoLike,
  userPoolId: string,
  account: DemoAccount,
  password: string,
): Promise<{ sub: string; created: boolean }> {
  const attributes = [
    { Name: 'name', Value: account.name },
    // Empty string clears it for roles without an org.
    { Name: 'custom:orgId', Value: account.orgId ?? '' },
  ];

  let created = false;
  try {
    await cognito.send(new AdminGetUserCommand({ UserPoolId: userPoolId, Username: account.username }));
  } catch (err) {
    if (!(err instanceof UserNotFoundException) && (err as { name?: string }).name !== 'UserNotFoundException') {
      throw err;
    }
    await cognito.send(
      new AdminCreateUserCommand({
        UserPoolId: userPoolId,
        Username: account.username,
        // No invitation email: these are demo accounts with a password set below.
        MessageAction: 'SUPPRESS',
        UserAttributes: attributes.filter((a) => a.Value !== ''),
      }),
    );
    created = true;
  }

  await cognito.send(
    new AdminUpdateUserAttributesCommand({
      UserPoolId: userPoolId,
      Username: account.username,
      UserAttributes: attributes,
    }),
  );
  // Permanent: no "change your password" challenge on first sign-in.
  await cognito.send(
    new AdminSetUserPasswordCommand({
      UserPoolId: userPoolId,
      Username: account.username,
      Password: password,
      Permanent: true,
    }),
  );

  // Exactly one role group, or the API answers 403 NO_ROLE.
  const groups = await cognito.send(
    new AdminListGroupsForUserCommand({ UserPoolId: userPoolId, Username: account.username }),
  );
  for (const g of groups.Groups ?? []) {
    if (g.GroupName && g.GroupName !== account.role && ROLE_GROUPS.includes(g.GroupName as Role)) {
      await cognito.send(
        new AdminRemoveUserFromGroupCommand({
          UserPoolId: userPoolId,
          Username: account.username,
          GroupName: g.GroupName,
        }),
      );
    }
  }
  await cognito.send(
    new AdminAddUserToGroupCommand({
      UserPoolId: userPoolId,
      Username: account.username,
      GroupName: account.role,
    }),
  );

  const user = await cognito.send(
    new AdminGetUserCommand({ UserPoolId: userPoolId, Username: account.username }),
  );
  const sub = subOf(user.UserAttributes);
  if (!sub) throw new Error(`Cognito returned no sub for ${account.username}`);
  return { sub, created };
}

/* ----------------------------------------------------- stack outputs -> env */

export type StackOutputs = Record<string, string>;

export const REQUIRED_OUTPUTS = [
  'ApiUrl',
  'UserPoolId',
  'UserPoolClientId',
  'BucketName',
  'TableName',
  'AlertTopicArn',
  'Region',
] as const;

/** Reads KEY=VALUE lines; ignores comments and blanks. */
export function parseEnvFile(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (m) out[m[1]!] = m[2]!;
  }
  return out;
}

export interface EnvFiles {
  /** .env.aws at the repo root (gitignored): what the scripts read. */
  envAws: string;
  /** frontend/.env.production (gitignored): what `vite build` reads. */
  envProduction: string;
  /** Variables to set in the Amplify console (values, password masked). */
  amplifyVars: string[];
}

/**
 * Builds both files from the stack outputs. Keeps an existing DEMO_PASSWORD and
 * STORAGE_SIGNING_SECRET from the old .env.aws, so re-running after a second
 * deploy never loses them. `randomSecret` is injected for testability.
 */
export function outputsToEnvFiles(
  outputs: StackOutputs,
  existingAws: Record<string, string>,
  randomSecret: () => string,
  corsOrigin?: string,
): EnvFiles {
  const missing = REQUIRED_OUTPUTS.filter((key) => !outputs[key]);
  if (missing.length > 0) {
    throw new Error(`Stack outputs missing: ${missing.join(', ')}. Is this the winterrelief stack?`);
  }
  const o = outputs as Record<(typeof REQUIRED_OUTPUTS)[number], string>;
  const password = existingAws.DEMO_PASSWORD ?? '';

  const envAws = [
    '# Generated by scripts/outputs-to-env.ts from the CloudFormation outputs. Gitignored.',
    '# Read by scripts/seed-aws.ts and scripts/proof-lab-aws.ts. Never commit this file.',
    'APP_ENV=aws',
    `AWS_REGION=${o.Region}`,
    `TABLE_NAME=${o.TableName}`,
    `CORS_ORIGIN=${corsOrigin ?? existingAws.CORS_ORIGIN ?? 'http://localhost:5173'}`,
    `COGNITO_USER_POOL_ID=${o.UserPoolId}`,
    `COGNITO_CLIENT_ID=${o.UserPoolClientId}`,
    `PROOF_BUCKET=${o.BucketName}`,
    `ALERT_TOPIC_ARN=${o.AlertTopicArn}`,
    `API_URL=${o.ApiUrl}`,
    '# Unused by the scripts; config.ts refuses the published default when APP_ENV=aws.',
    `STORAGE_SIGNING_SECRET=${existingAws.STORAGE_SIGNING_SECRET ?? randomSecret()}`,
    '# Throwaway demo password for the 5 demo Cognito users. 12+ chars, upper, lower, digit.',
    '# It ends up in the public frontend bundle (VITE_DEMO_PASSWORD): never reuse it anywhere.',
    `DEMO_PASSWORD=${password}`,
    '',
  ].join('\n');

  const envProduction = [
    '# Generated by scripts/outputs-to-env.ts. Gitignored. Amplify uses its console variables instead.',
    `VITE_API_URL=${o.ApiUrl}`,
    'VITE_AUTH_MODE=cognito',
    `VITE_AWS_REGION=${o.Region}`,
    `VITE_COGNITO_USER_POOL_ID=${o.UserPoolId}`,
    `VITE_COGNITO_CLIENT_ID=${o.UserPoolClientId}`,
    '# Throwaway demo password (public in the bundle). Same value as DEMO_PASSWORD in .env.aws.',
    `VITE_DEMO_PASSWORD=${password}`,
    '',
  ].join('\n');

  const amplifyVars = [
    `VITE_API_URL=${o.ApiUrl}`,
    'VITE_AUTH_MODE=cognito',
    `VITE_AWS_REGION=${o.Region}`,
    `VITE_COGNITO_USER_POOL_ID=${o.UserPoolId}`,
    `VITE_COGNITO_CLIENT_ID=${o.UserPoolClientId}`,
    'VITE_DEMO_PASSWORD=<the DEMO_PASSWORD from .env.aws>',
  ];

  return { envAws, envProduction, amplifyVars };
}

/* --------------------------------------------------- seed with Cognito subs */

export interface SeedWithCognitoResult {
  subs: Record<DemoAccountKey, string>;
  created: string[];
  rows: number;
}

/**
 * Makes the 5 demo users exist, then writes the sample data with their `sub`s
 * as user ids. `wipe` empties the table first (reset); without it the caller
 * must have checked findAnyClaim (S1).
 */
export async function seedWithCognito(
  db: Db,
  cognito: CognitoLike,
  userPoolId: string,
  password: string,
  seed: (
    db: Db,
    options: { userIds: Partial<Record<DemoAccountKey, string>> },
  ) => Promise<{ rows: number }>,
): Promise<SeedWithCognitoResult> {
  const subs = {} as Record<DemoAccountKey, string>;
  const created: string[] = [];
  for (const account of DEMO_ACCOUNTS) {
    const r = await ensureDemoUser(cognito, userPoolId, account, password);
    subs[account.key] = r.sub;
    if (r.created) created.push(account.username);
  }
  const summary = await seed(db, { userIds: subs });
  return { subs, created, rows: summary.rows };
}

/* ----------------------------------------------------------------- region */

const REGION_RE = /^[a-z]{2}(-[a-z]+)+-\d$/;

/** The deploy region in samconfig.toml (`region = "..."`), if any. */
export function regionFromSamconfig(text: string): string | undefined {
  const m = /^\s*region\s*=\s*"([^"]+)"\s*$/m.exec(text);
  return m?.[1];
}

/**
 * Phase 9: the operator scripts never fall back to a hardcoded region (the
 * project account's SCP allows only its home region). Order: --region, then
 * samconfig.toml (what `sam deploy` used), then AWS_REGION / AWS_DEFAULT_REGION.
 */
export function resolveRegion(src: {
  arg?: string;
  samconfig?: string;
  env: Record<string, string | undefined>;
}): string {
  const region =
    src.arg ??
    (src.samconfig ? regionFromSamconfig(src.samconfig) : undefined) ??
    src.env.AWS_REGION ??
    src.env.AWS_DEFAULT_REGION;
  if (!region) {
    throw new Error('No AWS region: pass --region, or set region in samconfig.toml, or AWS_REGION.');
  }
  if (!REGION_RE.test(region)) throw new Error(`"${region}" is not an AWS region name.`);
  return region;
}
