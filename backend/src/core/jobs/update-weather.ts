/**
 * Refresh the cold boost per area (AGENTS.md rule 5, the `cold` factor).
 *
 *   <= 5 C  -> 20     <= 10 C -> 12     <= 15 C -> 5     else 0
 *
 * One AREA row per distinct SHELTER area: the cold factor scores where the
 * people are, not where the blankets are, so a centre's area is not fetched.
 *
 * THIS JOB MUST NOT THROW. A weather service is a third party on the far side of
 * the internet, and the correct response to it being down is to keep yesterday's
 * number and say so in the log — not to take down a sweep that other areas still
 * need. `WeatherSource` returns undefined rather than throwing for the same
 * reason, and this function defends against a badly behaved implementation too.
 */

import { writeActivity } from '../activity.js';
import * as k from '../keys.js';
import { areaWeatherToRow, rowToAreaWeather, rowToOrg } from '../rows.js';
import type { AreaWeather, Org } from '../types.js';
import type { JobDeps, JobSummary } from './types.js';

export const UPDATE_WEATHER = 'updateWeather';
/** Every 30 minutes. Weather does not change faster than a demo can notice. */
export const UPDATE_WEATHER_CRON = '*/30 * * * *';

/** The thresholds, as data, so the test and the reason string cannot drift apart. */
export const COLD_BANDS: readonly { atOrBelowC: number; boost: number }[] = [
  { atOrBelowC: 5, boost: 20 },
  { atOrBelowC: 10, boost: 12 },
  { atOrBelowC: 15, boost: 5 },
];

/** Capped at 20 by rule 5, and an integer because the score is a sum of integers. */
export function coldBoostFor(tempC: number): number {
  for (const band of COLD_BANDS) {
    if (tempC <= band.atOrBelowC) return band.boost;
  }
  return 0;
}

/** "Cold area 4C" when it matters, and something honest when it does not. */
export function reasonFor(tempC: number, boost: number): string {
  const rounded = Math.round(tempC);
  return boost > 0 ? `Cold area ${rounded}C` : `No cold alert, ${rounded}C`;
}

export async function updateWeather(deps: JobDeps): Promise<JobSummary> {
  const shelters = await loadShelters(deps);
  const areas = groupByArea(shelters);

  const skipped: string[] = [];
  let changed = 0;

  for (const [area, point] of areas) {
    let tempC: number | undefined;
    try {
      tempC = await deps.weather.currentTempC(area, point);
    } catch (err) {
      // A WeatherSource is contractually not allowed to throw. If one does, that
      // is its bug, and it still must not become an outage here.
      tempC = undefined;
      deps.log?.(`${UPDATE_WEATHER}: ${area} weather source threw`, err);
    }

    if (tempC === undefined || !Number.isFinite(tempC)) {
      // Keep the old value. An area with no reading scores whatever it scored
      // before, which is better than silently dropping to 0 and demoting a
      // genuinely cold shelter down the board.
      skipped.push(`${area}:no-reading`);
      deps.metrics.count('WeatherFetchFailed', 1, { area });
      deps.log?.(`${UPDATE_WEATHER}: ${area} had no reading, keeping the previous cold boost`);
      continue;
    }

    const boost = coldBoostFor(tempC);
    const next: AreaWeather = {
      area,
      coldBoost: boost,
      reason: reasonFor(tempC, boost),
      tempC,
      updatedAt: deps.clock.nowIso(),
    };

    const previous = await readArea(deps, area);
    await deps.db.put(areaWeatherToRow(next));
    changed += 1;

    // Only shout when the banding actually moves. A quiet refresh every half
    // hour must not fill the activity feed with "still 18C".
    if (previous && previous.coldBoost !== boost && boost > 0) {
      await writeActivity(
        deps,
        `Cold alert for ${area}: ${Math.round(tempC)}C, pushing its shelters up the board.`,
        'WEATHER',
        false,
      );
    }
  }

  deps.metrics.count('AreasWeatherUpdated', changed);

  return {
    job: UPDATE_WEATHER,
    examined: areas.size,
    changed,
    ...(skipped.length > 0 ? { skipped } : {}),
    details: { mode: deps.weather.mode },
  };
}

async function loadShelters(deps: JobDeps): Promise<Org[]> {
  const rows = await deps.db.queryAll({
    index: 'GSI2',
    pk: k.orgsOfTypePartition('shelter'),
  });
  // Proof Lab shelters are hidden from the board and KPIs (rule 13), so they get
  // no say in which areas are worth a network call.
  return rows.map(rowToOrg).filter((o) => o.lab !== true);
}

/**
 * One reading per area, taken at the first shelter in it by id. Deterministic,
 * so two runs fetch the same point and a test can rely on which one.
 */
function groupByArea(shelters: readonly Org[]): Map<string, { lat: number; lng: number }> {
  const byArea = new Map<string, { lat: number; lng: number }>();
  for (const shelter of [...shelters].sort((a, b) => (a.orgId < b.orgId ? -1 : 1))) {
    if (!byArea.has(shelter.area)) {
      byArea.set(shelter.area, { lat: shelter.lat, lng: shelter.lng });
    }
  }
  return byArea;
}

async function readArea(deps: JobDeps, area: string): Promise<AreaWeather | undefined> {
  const row = await deps.db.get(k.areaKey(area));
  return row ? rowToAreaWeather(row) : undefined;
}
