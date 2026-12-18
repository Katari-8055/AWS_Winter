/**
 * The task board is COMPUTED LIVE, never stored (AGENTS.md rule 5).
 *
 * For every active request (not cancelled, remaining > 0, not lab) and every
 * non-lab centre holding available stock of that item, emit one task with
 * suggestedQty = min(remaining, available), skipping zero.
 *
 * Proof Lab rows (lab = true) are excluded here, which is what keeps them off the
 * board, the map and the KPIs (AGENTS.md rule 13).
 */

import type { Clock } from '../ports/clock.js';
import type { Db } from '../ports/db.js';
import * as k from './keys.js';
import { rowToAreaWeather, rowToCatalogItem, rowToOrg, rowToRequest, rowToStock } from './rows.js';
import { scoreTask, type LatLng } from './scoring.js';
import type {
  AreaWeather,
  CatalogItem,
  Org,
  Request,
  ScoreFactor,
  Stock,
  Urgency,
} from './types.js';

export interface Task {
  requestId: string;
  centreId: string;
  shelterId: string;
  shelterName: string;
  centreName: string;
  itemId: string;
  itemNameEn: string;
  itemNameHi: string;
  /** The catalogue's names in further languages (bn, mr, te, ta, gu), when it has them. */
  itemNames?: Record<string, string>;
  urgency: Urgency;
  peopleCount: number;
  suggestedQty: number;
  availableAtCentre: number;
  remaining: number;
  /** Undefined when the volunteer has no location. */
  distanceKm?: number;
  score: number;
  breakdown: ScoreFactor[];
  requestCreatedAt: string;
  shelterArea: string;
}

export interface TaskBoardOptions {
  /** Overrides the volunteer's stored location (lat/lng query params). */
  volunteerLocation?: LatLng;
  /** Excludes one request+centre pairing. Used to compute `nextBest` after a conflict. */
  exclude?: { requestId: string; centreId: string };
  limit?: number;
}

export interface TaskBoardDeps {
  db: Db;
  clock: Clock;
}

function isActiveRequest(request: Request): boolean {
  return !request.cancelledAt && request.remaining > 0 && request.lab !== true;
}

/**
 * Reads everything the board needs. Four query shapes, no scans:
 * all requests (GSI2), stock by item (GSI1, once per distinct item),
 * orgs by key (batchGet), area weather by key (batchGet).
 */
async function loadBoardData(
  db: Db,
  requests: Request[],
): Promise<{
  stockByItem: Map<string, Stock[]>;
  orgs: Map<string, Org>;
  areas: Map<string, AreaWeather>;
  items: Map<string, CatalogItem>;
}> {
  const itemIds = [...new Set(requests.map((r) => r.itemId))];

  const stockLists = await Promise.all(
    itemIds.map(async (itemId) => {
      const rows = await db.queryAll({ index: 'GSI1', pk: k.itemHoldersPartition(itemId) });
      return [itemId, rows.map(rowToStock)] as const;
    }),
  );
  const stockByItem = new Map(stockLists);

  const centreIds = new Set<string>();
  for (const list of stockByItem.values()) {
    for (const stock of list) centreIds.add(stock.centreId);
  }
  const shelterIds = new Set(requests.map((r) => r.shelterId));

  const orgKeys = [...new Set([...centreIds, ...shelterIds])].map((id) => k.orgKey(id));
  const orgRows = orgKeys.length > 0 ? await db.batchGet(orgKeys) : [];
  const orgs = new Map(orgRows.map((row) => [rowToOrg(row).orgId, rowToOrg(row)]));

  const areaNames = [...new Set([...orgs.values()].map((o) => o.area))];
  const areaRows =
    areaNames.length > 0 ? await db.batchGet(areaNames.map((a) => k.areaKey(a))) : [];
  const areas = new Map(areaRows.map((row) => [rowToAreaWeather(row).area, rowToAreaWeather(row)]));

  const itemRows =
    itemIds.length > 0 ? await db.batchGet(itemIds.map((id) => k.catalogItemKey(id))) : [];
  const items = new Map(
    itemRows.map((row) => [rowToCatalogItem(row).itemId, rowToCatalogItem(row)]),
  );

  return { stockByItem, orgs, areas, items };
}

export async function computeTaskBoard(
  deps: TaskBoardDeps,
  options: TaskBoardOptions = {},
): Promise<Task[]> {
  const { db, clock } = deps;

  const requestRows = await db.queryAll({ index: 'GSI2', pk: k.PARTITION.allRequests });
  const requests = requestRows.map(rowToRequest).filter(isActiveRequest);
  if (requests.length === 0) return [];

  const { stockByItem, orgs, areas, items } = await loadBoardData(db, requests);
  const nowMs = clock.now();

  const tasks: Task[] = [];

  for (const request of requests) {
    const shelter = orgs.get(request.shelterId);
    // A request whose shelter is missing or is a lab fixture never reaches the board.
    if (!shelter || shelter.lab === true) continue;

    const item = items.get(request.itemId);
    const weather = areas.get(shelter.area);

    for (const stock of stockByItem.get(request.itemId) ?? []) {
      if (stock.lab === true || stock.available <= 0) continue;

      const centre = orgs.get(stock.centreId);
      if (!centre || centre.lab === true || centre.type !== 'centre') continue;

      if (
        options.exclude &&
        options.exclude.requestId === request.reqId &&
        options.exclude.centreId === stock.centreId
      ) {
        continue;
      }

      const suggestedQty = Math.min(request.remaining, stock.available);
      if (suggestedQty <= 0) continue;

      const { score, breakdown, distanceKm } = scoreTask({
        urgency: request.urgency,
        coldBoost: weather?.coldBoost ?? 0,
        ...(weather?.reason ? { coldReason: weather.reason } : {}),
        ...(options.volunteerLocation ? { volunteer: options.volunteerLocation } : {}),
        centre: { lat: centre.lat, lng: centre.lng },
        requestCreatedAt: request.createdAt,
        nowMs,
      });

      tasks.push({
        requestId: request.reqId,
        centreId: stock.centreId,
        shelterId: shelter.orgId,
        shelterName: shelter.name,
        centreName: centre.name,
        itemId: request.itemId,
        itemNameEn: item?.nameEn ?? request.itemId,
        itemNameHi: item?.nameHi ?? request.itemId,
        ...(item?.names ? { itemNames: item.names } : {}),
        urgency: request.urgency,
        peopleCount: request.peopleCount,
        suggestedQty,
        availableAtCentre: stock.available,
        remaining: request.remaining,
        ...(distanceKm === undefined ? {} : { distanceKm }),
        score,
        breakdown,
        requestCreatedAt: request.createdAt,
        shelterArea: shelter.area,
      });
    }
  }

  // Highest score first; ties broken deterministically so the board never jitters
  // between identical polls.
  tasks.sort(
    (a, b) =>
      b.score - a.score ||
      a.requestId.localeCompare(b.requestId) ||
      a.centreId.localeCompare(b.centreId),
  );

  return options.limit ? tasks.slice(0, options.limit) : tasks;
}

/** The single best remaining task, used for `nextBest` on a lost race. */
export async function findNextBestTask(
  deps: TaskBoardDeps,
  options: TaskBoardOptions,
): Promise<Task | null> {
  const tasks = await computeTaskBoard(deps, { ...options, limit: 1 });
  return tasks[0] ?? null;
}
