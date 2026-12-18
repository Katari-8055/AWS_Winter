/**
 * S6 (docs/BUGS.md): the admin weather override must live in DynamoDB.
 *
 * On Lambda every warm instance is its own process, and the weather job runs in
 * a different function from the API. An override held in one process's memory
 * reached only that instance, and in live mode the next scheduled run wrote the
 * real temperature straight over it.
 *
 * "Instance A" and "instance B" below are two separately built weather sources
 * sharing nothing but the table, exactly like the API Lambda and the weather Lambda.
 */

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { FakeClock } from '../src/adapters/local/fake-clock.js';
import {
  makeOverridableWeather,
  weatherOverrideKey,
} from '../src/adapters/shared/override-weather.js';
import { updateWeather } from '../src/core/jobs/update-weather.js';
import * as k from '../src/core/keys.js';
import { rowToAreaWeather } from '../src/core/rows.js';
import { seedDemoData } from '../src/core/seed.js';
import type { WeatherSource } from '../src/ports/weather.js';
import type { DynamoDb } from '../src/adapters/local/db.js';
import { makeTestApp, makeTestDb, RecordingMetrics, type TestApp, type TestDb } from './helpers.js';

const NOW = '2026-12-18T10:00:00.000Z';
const HOLD_MINUTES = 120;
const POINT = { lat: 28.54, lng: 77.28 };

/** A live source that says it is 18 C everywhere: no cold boost at all. */
function liveAt(tempC: number): WeatherSource {
  return { mode: 'live', currentTempC: async () => tempC };
}

let h: TestDb;
let db: DynamoDb;
let clock: FakeClock;

beforeAll(async () => {
  h = await makeTestDb('weather-override');
  db = h.db;
});

afterAll(async () => {
  await h.cleanup();
});

beforeEach(async () => {
  await db.deleteAll();
  clock = new FakeClock(NOW);
});

function instance() {
  return makeOverridableWeather({ db, clock, inner: liveAt(18), holdMinutes: HOLD_MINUTES });
}

describe('S6: DynamoDB-backed weather override', () => {
  it('an override set on one instance is read by another', async () => {
    const a = instance();
    await a.setOverride('Okhla', 2);

    const b = instance(); // a cold start: nothing shared but the table
    expect(await b.weather.currentTempC('Okhla', POINT)).toBe(2);
    expect(await b.weather.currentTempC('Dwarka', POINT)).toBe(18);
  });

  it('keeps the inner source mode', () => {
    expect(instance().weather.mode).toBe('live');
  });

  it('expires after the hold time, in code and through the table TTL attribute', async () => {
    const a = instance();
    const { expiresAt } = await a.setOverride('Okhla', 2);
    expect(expiresAt).toBe('2026-12-18T12:00:00.000Z');

    const row = await db.get<{ ttl: number; tempC: number }>(weatherOverrideKey('Okhla'));
    expect(row?.tempC).toBe(2);
    // DynamoDB TTL is epoch SECONDS and deletes lazily, so the code checks too.
    expect(row?.ttl).toBe(Date.parse('2026-12-18T12:00:00.000Z') / 1000);

    clock.advanceMs(HOLD_MINUTES * 60 * 1000 - 1);
    expect(await instance().weather.currentTempC('Okhla', POINT)).toBe(2);
    clock.advanceMs(1);
    expect(await instance().weather.currentTempC('Okhla', POINT)).toBe(18);
  });

  it('a second override replaces the first', async () => {
    await instance().setOverride('Okhla', 2);
    await instance().setOverride('Okhla', -4);
    expect(await instance().weather.currentTempC('Okhla', POINT)).toBe(-4);
  });

  it('the scheduled live run on ANOTHER instance does not overwrite the override', async () => {
    await seedDemoData(db, { now: NOW });
    await instance().setOverride('Dwarka', -3);

    const jobSide = instance();
    await updateWeather({
      db,
      clock,
      idGen: { next: () => `id-${Math.random().toString(36).slice(2)}` },
      metrics: new RecordingMetrics(),
      notifier: { send: async () => undefined, sendMany: async () => undefined },
      weather: jobSide.weather,
      shortageWaitMinutes: 60,
      claimTtlSeconds: 900,
    } as never);

    const dwarka = rowToAreaWeather(await db.get(k.areaKey('Dwarka')));
    expect(dwarka).toMatchObject({ tempC: -3, coldBoost: 20 });
    // Everyone else gets the live reading.
    const okhla = rowToAreaWeather(await db.get(k.areaKey('Okhla')));
    expect(okhla).toMatchObject({ tempC: 18, coldBoost: 0 });
  });

  it('a weather read never throws, even if the table read fails', async () => {
    const broken = makeOverridableWeather({
      db: { get: async () => Promise.reject(new Error('throttled')) } as never,
      clock,
      inner: liveAt(18),
      holdMinutes: HOLD_MINUTES,
    });
    expect(await broken.weather.currentTempC('Okhla', POINT)).toBe(18);
  });
});

describe('S6: POST /admin/weather/override stores the override', () => {
  let t: TestApp;

  beforeAll(async () => {
    await db.deleteAll();
  });

  afterAll(async () => {
    await t?.close();
  });

  it('writes the override row and the area row, and says how long it holds', async () => {
    const a = instance();
    t = await makeTestApp({
      db,
      clock,
      tag: 'weather-override',
      weather: a.weather,
      setWeatherOverride: a.setOverride,
    });
    const res = await t.app.inject({
      method: 'POST',
      url: '/admin/weather/override',
      headers: await t.authHeader('admin-demo', 'admin'),
      payload: { area: 'Rohini', tempC: 1 },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      applied: true,
      expiresAt: '2026-12-18T12:00:00.000Z',
      area: { area: 'Rohini', tempC: 1, coldBoost: 20 },
    });

    expect(await instance().weather.currentTempC('Rohini', POINT)).toBe(1);
  });
});
