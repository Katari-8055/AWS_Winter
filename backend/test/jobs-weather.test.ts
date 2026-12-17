/**
 * Phase 4 job 2: updateWeather.
 *
 * Two halves: the pure band mapping (no database needed), and the job against a
 * real table — including the one behaviour that matters most on demo day, which
 * is that a weather service falling over does not take the job with it.
 */

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { DynamoDb } from '../src/adapters/local/db.js';
import { FakeClock } from '../src/adapters/local/fake-clock.js';
import { resetDemoData } from '../src/core/seed.js';
import * as k from '../src/core/keys.js';
import { rowToAreaWeather } from '../src/core/rows.js';
import { coldBoostFor, reasonFor, updateWeather } from '../src/core/jobs/index.js';
import { MOCK_AREA_TEMPS, MockWeather } from '../src/adapters/local/mock-weather.js';
import { readTemperature } from '../src/adapters/local/open-meteo-weather.js';
import { MAX_COLD } from '../src/core/scoring.js';
import type { WeatherSource } from '../src/ports/weather.js';
import { makeTestApp, makeTestDb, RecordingMetrics, type TestApp } from './helpers.js';

const NOW = '2026-12-16T12:00:00.000Z';

describe('coldBoostFor: the band mapping', () => {
  it('maps the thresholds exactly as AGENTS.md rule 5 requires', () => {
    expect(coldBoostFor(-10)).toBe(20);
    expect(coldBoostFor(5)).toBe(20); // boundary is inclusive
    expect(coldBoostFor(5.1)).toBe(12);
    expect(coldBoostFor(10)).toBe(12);
    expect(coldBoostFor(10.1)).toBe(5);
    expect(coldBoostFor(15)).toBe(5);
    expect(coldBoostFor(15.1)).toBe(0);
    expect(coldBoostFor(30)).toBe(0);
  });

  it('never exceeds the cap the score allows', () => {
    for (let t = -40; t <= 50; t += 0.5) {
      const boost = coldBoostFor(t);
      expect(boost).toBeGreaterThanOrEqual(0);
      expect(boost).toBeLessThanOrEqual(MAX_COLD);
      expect(Number.isInteger(boost)).toBe(true);
    }
  });

  it('writes a reason a human can read', () => {
    expect(reasonFor(4, 20)).toBe('Cold area 4C');
    expect(reasonFor(4.4, 20)).toBe('Cold area 4C');
    expect(reasonFor(18.5, 0)).toBe('No cold alert, 19C');
  });
});

describe('readTemperature: Open-Meteo response shapes', () => {
  it('reads the current documented shape', () => {
    // Verified against the live service on 2026-12-16.
    expect(
      readTemperature({
        current: { time: '2026-12-16T08:30', interval: 900, temperature_2m: 18.5 },
        current_units: { temperature_2m: '°C' },
      }),
    ).toBe(18.5);
  });

  it('still reads the legacy current_weather shape', () => {
    expect(readTemperature({ current_weather: { temperature: 3.2 } })).toBe(3.2);
  });

  it('gives undefined for anything else rather than throwing', () => {
    for (const body of [
      null,
      undefined,
      'a string',
      {},
      { current: {} },
      { current: { temperature_2m: 'cold' } },
      { current: { temperature_2m: Number.NaN } },
      { error: true, reason: 'No data' },
    ]) {
      expect(readTemperature(body), JSON.stringify(body) ?? 'undefined').toBeUndefined();
    }
  });
});

describe('updateWeather', () => {
  let db: DynamoDb;
  let cleanup: () => Promise<void>;
  let t: TestApp;
  let clock: FakeClock;

  beforeAll(async () => {
    const h = await makeTestDb('jobs-weather');
    db = h.db;
    cleanup = h.cleanup;
    clock = new FakeClock(NOW);
    t = await makeTestApp({ db, clock, tag: 'weather' });
  });

  afterAll(async () => {
    await t.close();
    await cleanup();
  });

  beforeEach(async () => {
    clock.set(NOW);
    await resetDemoData(db, { now: NOW });
  });

  const areaOf = async (area: string) => rowToAreaWeather(await db.get(k.areaKey(area)));

  function depsWith(weather: WeatherSource) {
    return {
      db,
      clock,
      idGen: { next: () => `w-${Math.random().toString(36).slice(2, 10)}` },
      metrics: new RecordingMetrics(),
      notifier: t.notifier,
      weather,
      shortageWaitMinutes: 2,
    };
  }

  it('writes one row per distinct shelter area, with the mock temperatures', async () => {
    const summary = await updateWeather(depsWith(new MockWeather()));

    // shelter-a Okhla, shelter-b Seelampur, shelter-c Rohini, shelter-d Dwarka.
    expect(summary).toMatchObject({ job: 'updateWeather', examined: 4, changed: 4 });
    expect(summary.details).toMatchObject({ mode: 'mock' });

    expect(await areaOf('Okhla')).toMatchObject({
      coldBoost: 20,
      tempC: MOCK_AREA_TEMPS.Okhla,
      reason: 'Cold area 4C',
      updatedAt: NOW,
    });
    expect(await areaOf('Seelampur')).toMatchObject({ coldBoost: 12, reason: 'Cold area 8C' });
    expect(await areaOf('Rohini')).toMatchObject({ coldBoost: 5, reason: 'Cold area 13C' });
    expect(await areaOf('Dwarka')).toMatchObject({
      coldBoost: 0,
      reason: 'No cold alert, 19C',
    });
  });

  it('does not touch centre-only areas', async () => {
    await updateWeather(depsWith(new MockWeather()));

    // Pitampura and Saket have centres but no shelter: the cold factor scores
    // where the people are, so nothing should have fetched for them.
    expect(await areaOf('Pitampura')).toMatchObject({
      coldBoost: 0,
      reason: 'No cold alert (sample data)',
    });
    expect(await areaOf('Saket')).toMatchObject({ reason: 'No cold alert (sample data)' });
  });

  it('is idempotent: a second run at the same instant rewrites the same rows', async () => {
    await updateWeather(depsWith(new MockWeather()));
    const first = await Promise.all(
      ['Okhla', 'Seelampur', 'Rohini', 'Dwarka'].map((a) => areaOf(a)),
    );

    const second = await updateWeather(depsWith(new MockWeather()));
    expect(second).toMatchObject({ examined: 4, changed: 4 });

    const after = await Promise.all(
      ['Okhla', 'Seelampur', 'Rohini', 'Dwarka'].map((a) => areaOf(a)),
    );
    // Byte-identical with a clock that did not move. With a real clock only
    // updatedAt would differ, which is the job doing its job.
    expect(after).toEqual(first);
  });

  it('an admin override changes the band on the next run', async () => {
    const weather = new MockWeather();
    await updateWeather(depsWith(weather));
    expect((await areaOf('Dwarka')).coldBoost).toBe(0);

    weather.setOverride('Dwarka', -2);
    await updateWeather(depsWith(weather));

    expect(await areaOf('Dwarka')).toMatchObject({
      coldBoost: 20,
      tempC: -2,
      reason: 'Cold area -2C',
    });
  });

  it('writes an activity row only for an area whose band actually moved', async () => {
    const weatherRows = async () => {
      const activity = await db.queryAll<{ type?: string; text?: string }>({
        pk: k.PARTITION.activity,
        ascending: false,
        limit: 40,
      });
      return activity.filter((a) => a.type === 'WEATHER');
    };

    // The seed starts every area at coldBoost 0, so the first run moves the
    // three cold ones and leaves Dwarka (19C, band 0) where it was.
    await updateWeather(depsWith(new MockWeather()));
    const afterFirst = await weatherRows();
    expect(afterFirst.map((a) => a.text).join(' | ')).not.toContain('Dwarka');
    expect(afterFirst).toHaveLength(3);

    // A run that changes nothing must stay silent: the alert feed is the one
    // place a job can spam a judge every thirty minutes.
    await updateWeather(depsWith(new MockWeather()));
    expect(await weatherRows()).toHaveLength(3);

    const weather = new MockWeather();
    weather.setOverride('Dwarka', 1);
    await updateWeather(depsWith(weather));

    const afterSnap = await weatherRows();
    expect(afterSnap).toHaveLength(4);
    // Position would be meaningless: the clock is frozen, so all four rows
    // share a timestamp and only their ids break the tie.
    expect(afterSnap.filter((a) => a.text?.includes('Dwarka'))).toHaveLength(1);
  });

  /* ------------------------------------------- the part that must not break */

  it('keeps the old value and reports it when the source has no reading', async () => {
    // First a good run, so there is something worth keeping.
    const weather = new MockWeather();
    weather.setOverride('Okhla', 2);
    await updateWeather(depsWith(weather));
    const before = await areaOf('Okhla');
    expect(before.coldBoost).toBe(20);

    const dead: WeatherSource = { mode: 'live', currentTempC: async () => undefined };
    clock.advanceHours(1);
    const summary = await updateWeather(depsWith(dead));

    expect(summary.changed).toBe(0);
    expect(summary.examined).toBe(4);
    // Sorted here only so the assertion does not depend on scan order.
    expect([...(summary.skipped ?? [])].sort()).toEqual([
      'Dwarka:no-reading',
      'Okhla:no-reading',
      'Rohini:no-reading',
      'Seelampur:no-reading',
    ]);

    // Unchanged, not reset to 0: a genuinely cold shelter must not be demoted
    // down the board because a third party had a bad minute.
    expect(await areaOf('Okhla')).toEqual(before);
  });

  it('survives a source that throws, which the port forbids but reality permits', async () => {
    const broken: WeatherSource = {
      mode: 'live',
      currentTempC: async () => {
        throw new Error('ECONNRESET');
      },
    };

    const before = await areaOf('Okhla');
    const summary = await updateWeather(depsWith(broken));

    expect(summary.changed).toBe(0);
    expect(summary.skipped).toHaveLength(4);
    expect(await areaOf('Okhla')).toEqual(before);
  });

  it('ignores a nonsense reading rather than storing it', async () => {
    const nonsense: WeatherSource = { mode: 'live', currentTempC: async () => Number.NaN };
    const before = await areaOf('Okhla');

    const summary = await updateWeather(depsWith(nonsense));
    expect(summary.changed).toBe(0);
    expect(await areaOf('Okhla')).toEqual(before);
  });

  it('carries on with the other areas when only one source call fails', async () => {
    const flaky: WeatherSource = {
      mode: 'live',
      currentTempC: async (area) => (area === 'Okhla' ? undefined : 3),
    };

    const summary = await updateWeather(depsWith(flaky));
    expect(summary).toMatchObject({ examined: 4, changed: 3 });
    expect(summary.skipped).toEqual(['Okhla:no-reading']);
    expect((await areaOf('Seelampur')).coldBoost).toBe(20);
  });
});
