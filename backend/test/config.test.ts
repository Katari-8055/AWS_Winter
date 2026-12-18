import { describe, expect, it } from 'vitest';
import { corsOrigins, DEFAULT_SIGNING_SECRET, loadConfig } from '../src/config.js';

const localEnv = {
  APP_ENV: 'local',
  DDB_ENDPOINT: 'http://localhost:8000',
} as NodeJS.ProcessEnv;

describe('config', () => {
  it('applies defaults for a local run', () => {
    const cfg = loadConfig(localEnv);
    expect(cfg.APP_ENV).toBe('local');
    expect(cfg.PORT).toBe(3000);
    expect(cfg.TABLE_NAME).toBe('WinterRelief');
  });

  it('coerces PORT from a string', () => {
    expect(loadConfig({ ...localEnv, PORT: '8080' }).PORT).toBe(8080);
  });

  it('rejects an unknown APP_ENV', () => {
    expect(() => loadConfig({ ...localEnv, APP_ENV: 'staging' })).toThrow(/APP_ENV/);
  });

  it('defaults DDB_ENDPOINT locally so the repo runs with no .env at all', () => {
    expect(loadConfig({ APP_ENV: 'local' }).DDB_ENDPOINT).toBe('http://localhost:8000');
  });

  it('still honours an explicit local endpoint', () => {
    expect(
      loadConfig({ APP_ENV: 'local', DDB_ENDPOINT: 'http://127.0.0.1:9000' }).DDB_ENDPOINT,
    ).toBe('http://127.0.0.1:9000');
  });

  it('forbids DDB_ENDPOINT when running on AWS, so a deploy cannot point at a laptop', () => {
    expect(() => loadConfig({ APP_ENV: 'aws', DDB_ENDPOINT: 'http://localhost:8000' })).toThrow(
      /DDB_ENDPOINT/,
    );
  });

  it('accepts an AWS config without an endpoint', () => {
    const cfg = loadConfig({
      APP_ENV: 'aws',
      AWS_REGION: 'ap-south-1',
      // AWS also demands a real signing secret; see the test below.
      STORAGE_SIGNING_SECRET: 'a-real-secret-from-secrets-manager',
      DEMO_JWT_SECRET: 'a-real-demo-secret-not-the-default',
      // Phase 8: CORS_ORIGIN (S5) and the AWS adapters' resources are required on AWS.
      CORS_ORIGIN: 'https://winterrelief.example',
      COGNITO_USER_POOL_ID: 'ap-south-1_AbCdEf123',
      COGNITO_CLIENT_ID: '1example23456789abcdefghij',
      PROOF_BUCKET: 'winterrelief-proofs-123456789012',
      ALERT_TOPIC_ARN: 'arn:aws:sns:ap-south-1:123456789012:winterrelief-alerts',
    });
    expect(cfg.DDB_ENDPOINT).toBeUndefined();
  });

  it('defaults the proof-photo settings for a local run', () => {
    const cfg = loadConfig(localEnv);
    expect(cfg.PUBLIC_API_URL).toBe('http://localhost:3000');
    expect(cfg.UPLOAD_DIR).toBe('uploads');
    expect(cfg.UPLOAD_URL_TTL_SECONDS).toBe(300); // the spec's 5 minutes
    expect(cfg.DOWNLOAD_URL_TTL_SECONDS).toBe(900);
  });

  it('refuses to start on AWS with the published local signing secret', () => {
    expect(() => loadConfig({ APP_ENV: 'aws', AWS_REGION: 'ap-south-1' })).toThrow(
      /STORAGE_SIGNING_SECRET/,
    );
    expect(() =>
      loadConfig({
        APP_ENV: 'aws',
        AWS_REGION: 'ap-south-1',
        STORAGE_SIGNING_SECRET: DEFAULT_SIGNING_SECRET,
      }),
    ).toThrow(/STORAGE_SIGNING_SECRET/);
  });

  it('keeps the local default usable with no .env at all', () => {
    expect(loadConfig({}).STORAGE_SIGNING_SECRET).toBe(DEFAULT_SIGNING_SECRET);
  });

  it('rejects a PUBLIC_API_URL that is not a URL', () => {
    expect(() => loadConfig({ ...localEnv, PUBLIC_API_URL: 'not-a-url' })).toThrow(
      /PUBLIC_API_URL/,
    );
  });

  it('splits a comma-separated CORS origin list', () => {
    const cfg = loadConfig({ ...localEnv, CORS_ORIGIN: 'http://a.test, http://b.test' });
    expect(corsOrigins(cfg)).toEqual(['http://a.test', 'http://b.test']);
  });

  /* ----------------------------------------- Phase 4: jobs and weather */

  it('defaults the scheduled-job settings for a local run', () => {
    const cfg = loadConfig(localEnv);
    expect(cfg.JOBS_ENABLED).toBe(true);
    // Mock, because Delhi in December is often above every cold band and a
    // demo must not depend on the actual weather (see docs/PROGRESS.md).
    expect(cfg.WEATHER_MODE).toBe('mock');
    expect(cfg.OPEN_METEO_URL).toBe('https://api.open-meteo.com/v1/forecast');
    expect(cfg.WEATHER_TIMEOUT_MS).toBe(5000);
    expect(cfg.SHORTAGE_WAIT_MINUTES).toBe(2);
  });

  it('defaults ALLOW_DEMO_RESET to on locally and off on AWS (Phase 7.6, Q3)', () => {
    // This endpoint deletes every row. On AWS opting in stays deliberate. Locally
    // it is on by default, because nothing loads .env under `npm run dev` and the
    // admin "Reset demo data" button answered 404 there (pre-flight S4).
    const aws = {
      APP_ENV: 'aws',
      AWS_REGION: 'ap-south-1',
      STORAGE_SIGNING_SECRET: 'a-real-secret-from-secrets-manager',
      DEMO_JWT_SECRET: 'a-real-demo-secret-not-the-default',
      // Phase 8: CORS_ORIGIN (S5) and the AWS adapters' resources are required on AWS.
      CORS_ORIGIN: 'https://winterrelief.example',
      COGNITO_USER_POOL_ID: 'ap-south-1_AbCdEf123',
      COGNITO_CLIENT_ID: '1example23456789abcdefghij',
      PROOF_BUCKET: 'winterrelief-proofs-123456789012',
      ALERT_TOPIC_ARN: 'arn:aws:sns:ap-south-1:123456789012:winterrelief-alerts',
    };
    expect(loadConfig(localEnv).ALLOW_DEMO_RESET).toBe(true);
    expect(loadConfig({}).ALLOW_DEMO_RESET).toBe(true);
    expect(loadConfig(aws).ALLOW_DEMO_RESET).toBe(false);
    // An explicit value always wins, in both directions.
    expect(loadConfig({ ...localEnv, ALLOW_DEMO_RESET: 'false' }).ALLOW_DEMO_RESET).toBe(false);
    expect(loadConfig({ ...aws, ALLOW_DEMO_RESET: 'true' }).ALLOW_DEMO_RESET).toBe(true);
  });

  it('reads the boolean flags from the strings a .env file actually holds', () => {
    expect(loadConfig({ ...localEnv, ALLOW_DEMO_RESET: 'true' }).ALLOW_DEMO_RESET).toBe(true);
    expect(loadConfig({ ...localEnv, ALLOW_DEMO_RESET: 'false' }).ALLOW_DEMO_RESET).toBe(false);
    expect(loadConfig({ ...localEnv, JOBS_ENABLED: 'false' }).JOBS_ENABLED).toBe(false);
  });

  it('accepts the usual spellings of a boolean', () => {
    // zod's stringbool takes yes/no/on/off/1/0 as well, which is what someone
    // hand-editing a .env file is likely to write.
    for (const yes of ['true', 'yes', 'on', '1']) {
      expect(loadConfig({ ...localEnv, ALLOW_DEMO_RESET: yes }).ALLOW_DEMO_RESET, yes).toBe(true);
    }
    for (const no of ['false', 'no', 'off', '0']) {
      expect(loadConfig({ ...localEnv, JOBS_ENABLED: no }).JOBS_ENABLED, no).toBe(false);
    }
  });

  it('rejects a flag that is neither true nor false rather than guessing', () => {
    // The dangerous failure mode is a typo reading as the permissive value, so
    // anything unrecognised must stop the server instead of defaulting.
    for (const bad of ['maybe', 'TRUE!', '2', '']) {
      expect(() => loadConfig({ ...localEnv, ALLOW_DEMO_RESET: bad }), JSON.stringify(bad)).toThrow(
        /ALLOW_DEMO_RESET/,
      );
      expect(() => loadConfig({ ...localEnv, JOBS_ENABLED: bad }), JSON.stringify(bad)).toThrow(
        /JOBS_ENABLED/,
      );
    }
  });

  it('rejects an unknown WEATHER_MODE', () => {
    expect(() => loadConfig({ ...localEnv, WEATHER_MODE: 'guess' })).toThrow(/WEATHER_MODE/);
  });

  it('rejects an OPEN_METEO_URL that is not a URL', () => {
    expect(() => loadConfig({ ...localEnv, OPEN_METEO_URL: 'api.open-meteo.com' })).toThrow(
      /OPEN_METEO_URL/,
    );
  });

  it('rejects nonsense job timings', () => {
    for (const env of [
      { SHORTAGE_WAIT_MINUTES: '0' },
      { SHORTAGE_WAIT_MINUTES: '-5' },
      { SHORTAGE_WAIT_MINUTES: 'soon' },
      { WEATHER_TIMEOUT_MS: '0' },
      // A timeout longer than a minute would hold the job open past its own
      // schedule.
      { WEATHER_TIMEOUT_MS: '90000' },
    ]) {
      expect(() => loadConfig({ ...localEnv, ...env }), JSON.stringify(env)).toThrow();
    }
  });

  it('accepts a longer shortage window for a real deployment', () => {
    expect(loadConfig({ ...localEnv, SHORTAGE_WAIT_MINUTES: '120' }).SHORTAGE_WAIT_MINUTES).toBe(
      120,
    );
  });
});
