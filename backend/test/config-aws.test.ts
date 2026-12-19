/**
 * Phase 8: configuration for APP_ENV=aws.
 *
 * S5 (docs/BUGS.md): CORS_ORIGIN silently defaulted to localhost on AWS, so a
 * deploy that forgot it would answer the real frontend with the wrong origin.
 * On AWS it is now REQUIRED; locally it keeps its default.
 *
 * Also pins the AWS-only resources the adapters need, and the decision that
 * DEMO_JWT_SECRET is not needed on AWS (the demo verifier is refused there).
 */

import { describe, expect, it } from 'vitest';
import { corsOrigins, DEFAULT_DEMO_JWT_SECRET, loadConfig } from '../src/config.js';
import { AWS_ENV } from './aws-env.js';


function without(key: string): NodeJS.ProcessEnv {
  const { [key]: _omit, ...rest } = AWS_ENV;
  return rest as NodeJS.ProcessEnv;
}

describe('S5: CORS_ORIGIN on AWS', () => {
  it('refuses to start on AWS without CORS_ORIGIN', () => {
    expect(() => loadConfig(without('CORS_ORIGIN'))).toThrow(/CORS_ORIGIN/);
  });

  it('refuses an empty CORS_ORIGIN on AWS', () => {
    expect(() => loadConfig({ ...AWS_ENV, CORS_ORIGIN: ' , ' })).toThrow(/CORS_ORIGIN/);
  });

  it('refuses a CORS_ORIGIN that is not an http(s) origin', () => {
    expect(() => loadConfig({ ...AWS_ENV, CORS_ORIGIN: '*' })).toThrow(/CORS_ORIGIN/);
    expect(() => loadConfig({ ...AWS_ENV, CORS_ORIGIN: 'amplifyapp.com' })).toThrow(
      /CORS_ORIGIN/,
    );
  });

  it('uses exactly the origin it was given on AWS', () => {
    expect(corsOrigins(loadConfig(AWS_ENV))).toEqual(['https://main.d1abcdef.amplifyapp.com']);
  });

  it('accepts localhost on AWS when it is given explicitly (first deploy, before Amplify)', () => {
    const cfg = loadConfig({ ...AWS_ENV, CORS_ORIGIN: 'http://localhost:5173' });
    expect(corsOrigins(cfg)).toEqual(['http://localhost:5173']);
  });

  it('keeps the localhost default for a local run', () => {
    expect(corsOrigins(loadConfig({ APP_ENV: 'local' }))).toEqual(['http://localhost:5173']);
  });
});

describe('AWS resources the adapters need', () => {
  for (const key of ['COGNITO_USER_POOL_ID', 'COGNITO_CLIENT_ID', 'PROOF_BUCKET', 'ALERT_TOPIC_ARN']) {
    it(`refuses to start on AWS without ${key}`, () => {
      expect(() => loadConfig(without(key))).toThrow(new RegExp(key));
    });
  }

  it('does not need any of them locally', () => {
    const cfg = loadConfig({ APP_ENV: 'local' });
    expect(cfg.COGNITO_USER_POOL_ID).toBeUndefined();
    expect(cfg.PROOF_BUCKET).toBeUndefined();
  });

  it('refuses a user pool from another region than AWS_REGION', () => {
    expect(() =>
      loadConfig({ ...AWS_ENV, COGNITO_USER_POOL_ID: 'us-east-1_AbCdEf123' }),
    ).toThrow(/COGNITO_USER_POOL_ID/);
  });

  it('refuses something that is not a user pool id', () => {
    expect(() => loadConfig({ ...AWS_ENV, COGNITO_USER_POOL_ID: 'my-pool' })).toThrow(
      /COGNITO_USER_POOL_ID/,
    );
  });

  it('refuses a topic that is not an SNS ARN', () => {
    expect(() => loadConfig({ ...AWS_ENV, ALERT_TOPIC_ARN: 'alerts' })).toThrow(
      /ALERT_TOPIC_ARN/,
    );
  });

  it('defaults the metrics namespace', () => {
    expect(loadConfig(AWS_ENV).METRICS_NAMESPACE).toBe('WinterRelief');
  });
});

describe('DEMO_JWT_SECRET on AWS (Phase 8 decision 1)', () => {
  it('is not needed on AWS', () => {
    expect(loadConfig(AWS_ENV).APP_ENV).toBe('aws');
  });

  it('is still refused on AWS when it is set to the published default', () => {
    expect(() => loadConfig({ ...AWS_ENV, DEMO_JWT_SECRET: DEFAULT_DEMO_JWT_SECRET })).toThrow(
      /DEMO_JWT_SECRET/,
    );
  });
});

describe('S6: weather on AWS', () => {
  it('defaults WEATHER_MODE to live on AWS and to mock locally', () => {
    expect(loadConfig(AWS_ENV).WEATHER_MODE).toBe('live');
    expect(loadConfig({ APP_ENV: 'local' }).WEATHER_MODE).toBe('mock');
  });

  it('lets an explicit WEATHER_MODE win on AWS (template parameter)', () => {
    expect(loadConfig({ ...AWS_ENV, WEATHER_MODE: 'mock' }).WEATHER_MODE).toBe('mock');
  });

  it('holds an admin override for a bounded time', () => {
    expect(loadConfig(AWS_ENV).WEATHER_OVERRIDE_MINUTES).toBe(120);
    expect(() => loadConfig({ ...AWS_ENV, WEATHER_OVERRIDE_MINUTES: '0' })).toThrow(
      /WEATHER_OVERRIDE_MINUTES/,
    );
  });
});

describe('Phase 9: AWS_REGION on AWS', () => {
  it('refuses to start on AWS without AWS_REGION (no hardcoded region)', () => {
    expect(() => loadConfig(without('AWS_REGION'))).toThrow(/AWS_REGION/);
  });

  it('uses the AWS_REGION it is given', () => {
    const cfg = loadConfig({
      ...AWS_ENV,
      AWS_REGION: 'ap-southeast-2',
      COGNITO_USER_POOL_ID: 'ap-southeast-2_AbCdEf123',
    });
    expect(cfg.AWS_REGION).toBe('ap-southeast-2');
  });

  it('still has a region locally with no env at all (DynamoDB Local ignores it)', () => {
    expect(loadConfig({ APP_ENV: 'local' }).AWS_REGION).toMatch(/^[a-z]{2}-/);
  });
});
