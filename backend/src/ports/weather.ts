/**
 * Current temperature for a point on the map.
 *
 * This exists because core must not call `fetch` (AGENTS.md rule 3): the weather
 * job is business logic — "how cold is it, and how much should that push a
 * shelter up the board" — and the HTTP call is a side effect behind a port like
 * every other one.
 *
 * Locally: Open-Meteo (live) or fixed temperatures (mock). The mock is the
 * default, because a December afternoon in Delhi is 18 C and would score no cold
 * boost at all, which makes for a poor demo of the cold factor.
 */
/** Where to take the reading. */
export interface GeoPoint {
  lat: number;
  lng: number;
}

export interface WeatherSource {
  /**
   * Degrees Celsius for an area, or undefined when the reading could not be taken.
   *
   * The AREA NAME is part of the request, not just the coordinates: the domain
   * concept is "how cold is Okhla", a live source resolves that through the point
   * while a mock resolves it through the name, and only the caller knows both.
   *
   * Undefined rather than a thrown error: an unreachable weather service is an
   * ordinary Tuesday, and the job's answer to it is "keep yesterday's number",
   * not "fail". Implementations MUST NOT throw.
   */
  currentTempC(area: string, point: GeoPoint): Promise<number | undefined>;
  /** Named in logs and in GET /stats so a demo can tell live from mock. */
  readonly mode: 'live' | 'mock';
}
