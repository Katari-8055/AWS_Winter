/**
 * An admin's weather override, stored in DynamoDB (pre-flight S6).
 *
 * It used to live in the mock source's memory. On Lambda that reached one warm
 * instance of the API and never the weather job, which runs in a different
 * function; and in live mode the next scheduled run wrote the real temperature
 * straight over it. Now the override is a row every instance reads:
 *
 *   PK = WXOVR#<area>   SK = META   tempC, setAt, expiresAt, ttl
 *
 * It wraps whatever source is configured (live or mock), so `mode` is still the
 * honest answer to "where do readings come from". Overrides are bounded: after
 * `holdMinutes` live readings take over again. DynamoDB TTL deletes the row
 * eventually (and lazily), so the expiry is ALSO checked in code.
 *
 * No GSI attributes: the row is invisible to every access pattern but this one.
 */

import type { Clock } from '../../ports/clock.js';
import type { Db, Key } from '../../ports/db.js';
import type { GeoPoint, WeatherSource } from '../../ports/weather.js';

export const WEATHER_OVERRIDE_PREFIX = 'WXOVR#';

export function weatherOverrideKey(area: string): Key {
  return { PK: `${WEATHER_OVERRIDE_PREFIX}${area}`, SK: 'META' };
}

interface OverrideRow {
  tempC: number;
  expiresAt: string;
}

export interface OverridableWeatherOptions {
  db: Db;
  clock: Clock;
  /** The configured source (Open-Meteo or the fixed mock). */
  inner: WeatherSource;
  /** How long an override holds. Config: WEATHER_OVERRIDE_MINUTES. */
  holdMinutes: number;
}

export interface OverridableWeather {
  weather: WeatherSource;
  /** Stores an override every instance will read until it expires. */
  setOverride: (area: string, tempC: number) => Promise<{ expiresAt: string }>;
}

export function makeOverridableWeather(opts: OverridableWeatherOptions): OverridableWeather {
  const { db, clock, inner, holdMinutes } = opts;

  const weather: WeatherSource = {
    mode: inner.mode,
    async currentTempC(area: string, point: GeoPoint): Promise<number | undefined> {
      try {
        // Eventually consistent is fine: an override a second late decides nothing.
        const row = await db.get<OverrideRow>(weatherOverrideKey(area), { consistent: false });
        if (row && typeof row.tempC === 'number' && Date.parse(row.expiresAt) > clock.now()) {
          return row.tempC;
        }
      } catch {
        // WeatherSource must not throw (ports/weather.ts). A failed override read
        // falls through to the real reading.
      }
      return inner.currentTempC(area, point);
    },
  };

  const setOverride = async (area: string, tempC: number): Promise<{ expiresAt: string }> => {
    const expiresMs = clock.now() + holdMinutes * 60_000;
    const expiresAt = new Date(expiresMs).toISOString();
    await db.put({
      ...weatherOverrideKey(area),
      area,
      tempC,
      setAt: clock.nowIso(),
      expiresAt,
      // DynamoDB TTL wants epoch SECONDS.
      ttl: Math.floor(expiresMs / 1000),
    });
    return { expiresAt };
  };

  return { weather, setOverride };
}
