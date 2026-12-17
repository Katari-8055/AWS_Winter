/**
 * Fixed temperatures, plus a per-area override an admin can set live.
 *
 * This is the DEFAULT, not a fallback. Delhi in December reads about 18 C in the
 * afternoon, which scores a cold boost of zero, so a live demo of the cold factor
 * would show nothing at all. Mock mode gives a cold Okhla to talk about, and
 * POST /admin/weather/override lets a judge watch the board reorder on demand.
 */

import type { WeatherSource } from '../../ports/weather.js';

/** Deliberately spread across the bands so the demo shows each one. */
export const MOCK_AREA_TEMPS: Readonly<Record<string, number>> = {
  Okhla: 4, // <= 5  -> boost 20
  Seelampur: 8, // <= 10 -> boost 12
  Rohini: 13, // <= 15 -> boost 5
  Dwarka: 19, // > 15  -> boost 0
};

export const MOCK_DEFAULT_TEMP_C = 12;

export interface MockWeatherOptions {
  /** Area name -> temperature. Defaults to MOCK_AREA_TEMPS. */
  temps?: Record<string, number>;
  /** Anywhere not in the table. */
  defaultTempC?: number;
}

export class MockWeather implements WeatherSource {
  readonly mode = 'mock' as const;
  private readonly temps: Record<string, number>;
  private readonly overrides = new Map<string, number>();
  private readonly defaultTempC: number;

  constructor(opts: MockWeatherOptions = {}) {
    this.temps = { ...(opts.temps ?? MOCK_AREA_TEMPS) };
    this.defaultTempC = opts.defaultTempC ?? MOCK_DEFAULT_TEMP_C;
  }

  /** Coordinates are ignored: a mock answers on the name. */
  async currentTempC(area: string): Promise<number | undefined> {
    return this.overrides.get(area) ?? this.temps[area] ?? this.defaultTempC;
  }

  /**
   * In memory on purpose: an override is a demo gesture, not a fact about the
   * world, and it should not survive a restart. The AREA row it produces does.
   */
  setOverride(area: string, tempC: number): void {
    this.overrides.set(area, tempC);
  }

  clearOverride(area: string): void {
    this.overrides.delete(area);
  }

  listOverrides(): Record<string, number> {
    return Object.fromEntries(this.overrides);
  }
}

export function makeMockWeather(opts: MockWeatherOptions = {}): MockWeather {
  return new MockWeather(opts);
}
