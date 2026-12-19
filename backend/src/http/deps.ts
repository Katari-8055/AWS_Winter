import type {
  Auth,
  Clock,
  Db,
  Directory,
  IdGen,
  Metrics,
  Notifier,
  Storage,
  WeatherSource,
} from '../ports/index.js';
import type { JobLogger } from '../core/jobs/index.js';
import type { SignedFileServer } from './routes/local-storage.js';
import type { LocalAccounts } from '../adapters/local/local-accounts.js';

/**
 * Everything the HTTP layer is allowed to touch. Routes stay thin:
 * zod validate > call core > respond (AGENTS.md rule 3).
 */
export interface AppDeps {
  env: 'local' | 'aws';
  db: Db;
  clock: Clock;
  idGen: IdGen;
  metrics: Metrics;
  auth: Auth;
  /** Where an approved sign-up's role is granted (Cognito groups on AWS). */
  directory: Directory;
  notifier: Notifier;
  storage: Storage;
  /**
   * Only the local adapter serves the bytes itself; with S3 the browser talks to
   * AWS directly and these routes are not mounted at all.
   */
  files?: SignedFileServer;
  /**
   * Local only: email + password accounts standing in for Cognito sign-up.
   * Absent on AWS, where the /auth/local/* routes are not registered at all.
   */
  localAccounts?: LocalAccounts;
  /** How long a CLAIMED claim is held before expiry can reclaim it. */
  claimTtlSeconds: number;
  /** Lifetime of a proof upload URL. Spec: 5 minutes. */
  uploadUrlTtlSeconds: number;
  /** Lifetime of a proof download URL. */
  downloadUrlTtlSeconds: number;

  /* ---- scheduled jobs (Phase 4) ---- */
  weather: WeatherSource;
  /** Minutes a CRITICAL/HIGH request may go uncovered before admins are told. */
  shortageWaitMinutes: number;
  /** Whether cron is running. Reported by GET /admin/jobs; the trigger works either way. */
  jobsEnabled: boolean;
  /** POST /admin/reset-demo is 404 without this. */
  allowDemoReset: boolean;
  /**
   * Stores an admin override. Phase 8 (S6): kept in DynamoDB with an expiry, so
   * it reaches every Lambda instance and the weather job. Returns when it ends.
   */
  setWeatherOverride?: (
    area: string,
    tempC: number,
  ) => void | Promise<{ expiresAt: string } | void>;
  /** Where a job's operator-facing lines go. */
  jobLog?: JobLogger;
}
