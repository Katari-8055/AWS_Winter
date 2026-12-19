/**
 * The ONLY place that reads process.env (AGENTS.md rule 4).
 * Validated with zod at startup so a misconfigured deploy fails fast and loudly.
 */

import { z } from 'zod';

export const LOCAL_DDB_ENDPOINT = 'http://localhost:8000';

/** Published, deliberately useless. Rejected when APP_ENV=aws. */
export const DEFAULT_SIGNING_SECRET = 'local-dev-only-not-a-secret';

/**
 * The demo-token default. Published in this repo, so anyone can sign a token
 * with it: allowed locally (with a warning at startup), refused everywhere else.
 */
export const DEFAULT_DEMO_JWT_SECRET = 'local-dev-only-not-a-secret';

/** The Vite dev server. The default only when APP_ENV=local (pre-flight S5). */
export const LOCAL_CORS_ORIGIN = 'http://localhost:5173';

function splitOrigins(value: string): string[] {
  return value
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

function isHttpOrigin(value: string): boolean {
  try {
    const url = new URL(value);
    return (url.protocol === 'https:' || url.protocol === 'http:') && url.origin === value;
  } catch {
    return false;
  }
}

/** Locally only; DynamoDB Local accepts any region. The deployed stack's region. */
const LOCAL_AWS_REGION = 'ap-southeast-2';

const schema = z
  .object({
    APP_ENV: z.enum(['local', 'aws']).default('local'),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
    PORT: z.coerce.number().int().positive().default(3000),
    TABLE_NAME: z.string().min(1).default('WinterRelief'),
    /**
     * REQUIRED when APP_ENV=aws (Phase 9): no hardcoded region, the project
     * account's SCP allows only its home region. Lambda always sets it.
     * Locally DynamoDB Local ignores it, so it defaults (see transform).
     */
    AWS_REGION: z.string().min(1).optional(),
    DDB_ENDPOINT: z.url().optional(),
    /**
     * Comma-separated browser origins allowed to call the API. Optional in the
     * schema so a missing value can be told apart from the local default:
     * REQUIRED when APP_ENV=aws (pre-flight S5), where it is the Amplify URL.
     */
    CORS_ORIGIN: z.string().optional(),
    /** Optional in the schema so a missing value can be told apart from the default. */
    DEMO_JWT_SECRET: z.string().min(8).optional(),
    /** How long a CLAIMED claim is held before the expiry job can reclaim it. Demo: 120. */
    CLAIM_TTL_SECONDS: z.coerce.number().int().positive().max(86_400).default(900),
    /**
     * Where this API is reachable. Signed upload/download URLs are absolute, so
     * they cannot be built from a hardcoded host (AGENTS.md rule 4).
     */
    PUBLIC_API_URL: z.url().default('http://localhost:3000'),
    /** Proof photos on disk. Gitignored; the S3 adapter ignores it. */
    UPLOAD_DIR: z.string().min(1).default('uploads'),
    /** HMAC key for local signed URLs. Must be set explicitly on AWS. */
    STORAGE_SIGNING_SECRET: z.string().min(8).default(DEFAULT_SIGNING_SECRET),
    /** Lifetime of an upload URL. The spec asks for 5 minutes. */
    UPLOAD_URL_TTL_SECONDS: z.coerce.number().int().positive().max(3_600).default(300),
    /** Lifetime of a proof download URL. */
    DOWNLOAD_URL_TTL_SECONDS: z.coerce.number().int().positive().max(86_400).default(900),

    /* ---- scheduled jobs (Phase 4) ---- */
    /** Master switch. Off in tests; no test should ever start a timer. */
    JOBS_ENABLED: z.stringbool().default(true),
    /**
     * mock: fixed per-area temperatures plus the admin override, so a demo can
     * show a cold snap on command. live: Open-Meteo.
     */
    // Default depends on APP_ENV (see transform): mock locally, live on AWS (S6).
    WEATHER_MODE: z.enum(['live', 'mock']).optional(),
    /**
     * How long an admin weather override holds before live readings take over
     * again. Stored in DynamoDB (S6), so every Lambda instance sees it.
     */
    WEATHER_OVERRIDE_MINUTES: z.coerce.number().int().positive().max(10_080).default(120),
    /** Verified against the live service on 2026-12-16; `current=temperature_2m`. */
    OPEN_METEO_URL: z.url().default('https://api.open-meteo.com/v1/forecast'),
    /** A slow weather service must never hold up a job. */
    WEATHER_TIMEOUT_MS: z.coerce.number().int().positive().max(60_000).default(5_000),
    /** How long a CRITICAL/HIGH request may sit uncovered before admins are told. Demo: 2. */
    SHORTAGE_WAIT_MINUTES: z.coerce.number().int().positive().max(10_080).default(2),
    /** POST /admin/reset-demo is 404 unless this is explicitly on. */
    // Default depends on APP_ENV (see transform): on locally, off on AWS.
    ALLOW_DEMO_RESET: z.stringbool().optional(),

    /* ---- AWS adapters (Phase 8). Required when APP_ENV=aws, unused locally. ---- */
    /** Cognito user pool whose ID tokens the API accepts, e.g. ap-south-1_AbC123. */
    COGNITO_USER_POOL_ID: z
      .string()
      .regex(/^[a-z]{2}(-[a-z]+)+-\d_[0-9A-Za-z]+$/, 'must look like <region>_<id>')
      .optional(),
    /** The app client the tokens were issued to (the `aud` of an ID token). */
    COGNITO_CLIENT_ID: z.string().min(1).optional(),
    /** Private S3 bucket for proof photos. */
    PROOF_BUCKET: z.string().min(3).optional(),
    /** SNS topic for SHORTAGE and EXPIRY alerts. */
    ALERT_TOPIC_ARN: z
      .string()
      .regex(/^arn:aws[a-z-]*:sns:[a-z0-9-]+:\d{12}:[A-Za-z0-9_-]+$/, 'must be an SNS topic ARN')
      .optional(),
    /** CloudWatch namespace for the EMF metrics. */
    METRICS_NAMESPACE: z.string().min(1).default('WinterRelief'),
  })
  .superRefine((cfg, ctx) => {
    // A deploy must never be able to point at someone's laptop.
    if (cfg.APP_ENV === 'aws' && cfg.DDB_ENDPOINT) {
      ctx.addIssue({
        code: 'custom',
        path: ['DDB_ENDPOINT'],
        message: 'DDB_ENDPOINT must not be set when APP_ENV=aws',
      });
    }
    // Pre-flight BLOCKER 1: a token signed with the published default was
    // accepted as admin. Phase 8 (owner's decision 1): on AWS the demo verifier is
    // refused whatever the secret, so the secret is not needed there; but the
    // published default is still refused if anyone sets it.
    if (cfg.APP_ENV !== 'local' && cfg.DEMO_JWT_SECRET === DEFAULT_DEMO_JWT_SECRET) {
      ctx.addIssue({
        code: 'custom',
        path: ['DEMO_JWT_SECRET'],
        message:
          'DEMO_JWT_SECRET must not be the published default when APP_ENV is not local (it is not needed on AWS at all)',
      });
    }
    if (cfg.APP_ENV === 'aws' && cfg.STORAGE_SIGNING_SECRET === DEFAULT_SIGNING_SECRET) {
      ctx.addIssue({
        code: 'custom',
        path: ['STORAGE_SIGNING_SECRET'],
        message: 'STORAGE_SIGNING_SECRET must be set to a real secret when APP_ENV=aws',
      });
    }

    if (cfg.APP_ENV === 'aws') {
      // S5: no silent localhost default for the browser origin on AWS.
      const origins = splitOrigins(cfg.CORS_ORIGIN ?? '');
      if (origins.length === 0) {
        ctx.addIssue({
          code: 'custom',
          path: ['CORS_ORIGIN'],
          message: 'CORS_ORIGIN is required when APP_ENV=aws (the Amplify URL)',
        });
      }
      for (const origin of origins) {
        if (!isHttpOrigin(origin)) {
          ctx.addIssue({
            code: 'custom',
            path: ['CORS_ORIGIN'],
            message: `CORS_ORIGIN entry ${JSON.stringify(origin)} is not an http(s) origin`,
          });
        }
      }

      for (const key of [
        'AWS_REGION',
        'COGNITO_USER_POOL_ID',
        'COGNITO_CLIENT_ID',
        'PROOF_BUCKET',
        'ALERT_TOPIC_ARN',
      ] as const) {
        if (!cfg[key]) {
          ctx.addIssue({ code: 'custom', path: [key], message: `${key} is required when APP_ENV=aws` });
        }
      }
      // A pool in another region would fail every token, at request time. Fail now.
      if (
        cfg.AWS_REGION &&
        cfg.COGNITO_USER_POOL_ID &&
        !cfg.COGNITO_USER_POOL_ID.startsWith(`${cfg.AWS_REGION}_`)
      ) {
        ctx.addIssue({
          code: 'custom',
          path: ['COGNITO_USER_POOL_ID'],
          message: `COGNITO_USER_POOL_ID must be in AWS_REGION (${cfg.AWS_REGION})`,
        });
      }
    }
  })
  // Locally, default to DynamoDB Local so the repo runs with no .env at all.
  .transform((cfg) => ({
    ...cfg,
    DDB_ENDPOINT: cfg.APP_ENV === 'local' ? (cfg.DDB_ENDPOINT ?? LOCAL_DDB_ENDPOINT) : undefined,
    // Only reachable without a value when APP_ENV=local (refined above).
    AWS_REGION: cfg.AWS_REGION ?? LOCAL_AWS_REGION,
    // Only reachable with the default when APP_ENV=local (refined above).
    DEMO_JWT_SECRET: cfg.DEMO_JWT_SECRET ?? DEFAULT_DEMO_JWT_SECRET,
    // Locally `npm run dev` loads no .env, so the admin reset must work by default.
    // On AWS this endpoint deletes every row: opting in stays explicit.
    ALLOW_DEMO_RESET: cfg.ALLOW_DEMO_RESET ?? cfg.APP_ENV === 'local',
    // Only reachable without a value when APP_ENV=local (refined above).
    CORS_ORIGIN: cfg.CORS_ORIGIN ?? LOCAL_CORS_ORIGIN,
    // S6: mock locally (Delhi in December scores no cold boost), live on AWS.
    // The template's WeatherMode parameter sets it explicitly anyway.
    WEATHER_MODE: cfg.WEATHER_MODE ?? (cfg.APP_ENV === 'aws' ? 'live' : 'mock'),
  }));

export type Config = z.infer<typeof schema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const result = schema.safeParse(env);
  if (!result.success) {
    const details = result.error.issues
      .map((i) => `  ${i.path.join('.') || '(root)'}: ${i.message}`)
      .join('\n');
    throw new Error(`Invalid configuration:\n${details}`);
  }
  return result.data;
}

/** CORS origins as a list; supports a comma-separated CORS_ORIGIN. */
export function corsOrigins(cfg: Config): string[] {
  return splitOrigins(cfg.CORS_ORIGIN);
}

/**
 * Settings only the operator scripts need (scripts/seed-aws.ts). Kept out of the
 * API's schema so the Lambda never sees a password; still read here, because
 * this is the only file that reads process.env (AGENTS.md rule 4).
 */
const seedSchema = z.object({
  /** Permanent password for the seeded demo Cognito users. Never printed. */
  DEMO_PASSWORD: z
    .string()
    .min(12, 'DEMO_PASSWORD must be at least 12 characters (Cognito password policy)')
    .regex(/[a-z]/, 'DEMO_PASSWORD needs a lowercase letter')
    .regex(/[A-Z]/, 'DEMO_PASSWORD needs an uppercase letter')
    .regex(/\d/, 'DEMO_PASSWORD needs a digit'),
  /** The deployed API (stack output ApiUrl). Only scripts/proof-lab-aws.ts needs it. */
  API_URL: z.url().optional(),
});

export type SeedConfig = Config & z.infer<typeof seedSchema>;

export function loadSeedConfig(env: NodeJS.ProcessEnv = process.env): SeedConfig {
  const cfg = loadConfig(env);
  const result = seedSchema.safeParse(env);
  if (!result.success) {
    // Messages only: zod never echoes the value, so the password cannot leak here.
    const details = result.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Invalid seed configuration:\n${details}`);
  }
  return { ...cfg, ...result.data };
}
