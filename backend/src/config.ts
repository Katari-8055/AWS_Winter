/**
 * The ONLY place that reads process.env (AGENTS.md rule 4).
 * Validated with zod at startup so a misconfigured deploy fails fast and loudly.
 */

import { z } from 'zod';

export const LOCAL_DDB_ENDPOINT = 'http://localhost:8000';

/** Published, deliberately useless. Rejected when APP_ENV=aws. */
export const DEFAULT_SIGNING_SECRET = 'local-dev-only-not-a-secret';

const schema = z
  .object({
    APP_ENV: z.enum(['local', 'aws']).default('local'),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
    PORT: z.coerce.number().int().positive().default(3000),
    TABLE_NAME: z.string().min(1).default('WinterRelief'),
    AWS_REGION: z.string().min(1).default('ap-south-1'),
    DDB_ENDPOINT: z.url().optional(),
    CORS_ORIGIN: z.string().default('http://localhost:5173'),
    DEMO_JWT_SECRET: z.string().min(8).default('local-dev-only-not-a-secret'),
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
    WEATHER_MODE: z.enum(['live', 'mock']).default('mock'),
    /** Verified against the live service on 2026-12-16; `current=temperature_2m`. */
    OPEN_METEO_URL: z.url().default('https://api.open-meteo.com/v1/forecast'),
    /** A slow weather service must never hold up a job. */
    WEATHER_TIMEOUT_MS: z.coerce.number().int().positive().max(60_000).default(5_000),
    /** How long a CRITICAL/HIGH request may sit uncovered before admins are told. Demo: 2. */
    SHORTAGE_WAIT_MINUTES: z.coerce.number().int().positive().max(10_080).default(2),
    /** POST /admin/reset-demo is 404 unless this is explicitly on. */
    ALLOW_DEMO_RESET: z.stringbool().default(false),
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
    // The local default is a published non-secret. Shipping it would let anyone
    // mint an upload URL for any key.
    if (cfg.APP_ENV === 'aws' && cfg.STORAGE_SIGNING_SECRET === DEFAULT_SIGNING_SECRET) {
      ctx.addIssue({
        code: 'custom',
        path: ['STORAGE_SIGNING_SECRET'],
        message: 'STORAGE_SIGNING_SECRET must be set to a real secret when APP_ENV=aws',
      });
    }
  })
  // Locally, default to DynamoDB Local so the repo runs with no .env at all.
  .transform((cfg) => ({
    ...cfg,
    DDB_ENDPOINT: cfg.APP_ENV === 'local' ? (cfg.DDB_ENDPOINT ?? LOCAL_DDB_ENDPOINT) : undefined,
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
  return cfg.CORS_ORIGIN.split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}
