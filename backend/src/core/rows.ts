/**
 * Mapping between domain entities and persisted rows.
 *
 * A row = domain fields + the keys from keys.ts + an `entity` discriminator.
 * Reading goes through the zod schemas, which strip the key attributes back out,
 * so the domain never sees a PK.
 */

import type { DbItem } from '../ports/db.js';
import * as k from './keys.js';
import {
  activityEntrySchema,
  areaWeatherSchema,
  catalogItemSchema,
  claimSchema,
  ledgerRowSchema,
  notificationSchema,
  orgSchema,
  parseRow,
  registrationSchema,
  requestSchema,
  statsSchema,
  stockSchema,
  userSchema,
} from './schemas.js';
import type {
  ActivityEntry,
  AreaWeather,
  CatalogItem,
  Claim,
  LedgerRow,
  Notification,
  Org,
  Registration,
  Request,
  Stats,
  Stock,
  User,
} from './types.js';

export const ENTITY = {
  org: 'ORG',
  user: 'USER',
  item: 'ITEM',
  stock: 'STOCK',
  request: 'REQUEST',
  claim: 'CLAIM',
  ledger: 'LEDGER',
  notif: 'NOTIF',
  activity: 'ACTIVITY',
  area: 'AREA',
  stats: 'STATS',
  registration: 'REGISTRATION',
} as const;

/** DynamoDB rejects undefined attribute values; drop them rather than write nulls. */
function compact<T extends Record<string, unknown>>(obj: T): T {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(obj)) {
    if (value !== undefined) out[key] = value;
  }
  return out as T;
}

/* -------------------------------------------------------------- writers */

export function orgToRow(org: Org): DbItem {
  return compact({
    ...k.orgKey(org.orgId),
    ...k.orgGsi2(org.type, org.area, org.orgId),
    entity: ENTITY.org,
    ...org,
  });
}

export function userToRow(user: User): DbItem {
  return compact({
    ...k.userKey(user.userId),
    ...k.userGsi2(user.role, user.userId, user.orgId),
    entity: ENTITY.user,
    ...user,
  });
}

export function catalogItemToRow(item: CatalogItem): DbItem {
  return compact({ ...k.catalogItemKey(item.itemId), entity: ENTITY.item, ...item });
}

export function stockToRow(stock: Stock): DbItem {
  return compact({
    ...k.stockKey(stock.centreId, stock.itemId),
    ...k.stockGsi1(stock.itemId, stock.centreId),
    entity: ENTITY.stock,
    ...stock,
  });
}

export function requestToRow(req: Request): DbItem {
  return compact({
    ...k.requestKey(req.reqId),
    ...k.requestGsi1(req.shelterId, req.createdAt, req.reqId),
    ...k.requestGsi2(req.createdAt, req.reqId),
    entity: ENTITY.request,
    ...req,
  });
}

/**
 * Claims carry GSI3 only while CLAIMED, which is what makes the expiry sweep a
 * single cheap query. Any transition out of CLAIMED must REMOVE those attributes.
 */
export function claimToRow(claim: Claim): DbItem {
  const base = compact({
    ...k.claimKey(claim.claimId),
    ...k.claimGsi1(claim.volunteerId, claim.createdAt, claim.claimId),
    ...k.claimGsi2(claim.requestId, claim.createdAt, claim.claimId),
    ...k.claimGsi4(claim.centreId, claim.createdAt, claim.claimId),
    entity: ENTITY.claim,
    ...claim,
  });
  if (claim.status === 'CLAIMED') {
    return { ...base, ...k.claimGsi3Open(claim.expiresAt, claim.claimId) };
  }
  return base;
}

export function ledgerRowToRow(row: LedgerRow): DbItem {
  return compact({
    ...k.ledgerKey(row.centreId, row.ts, row.ledgerId),
    ...k.ledgerGsi4(row.refId, row.ts, row.ledgerId),
    entity: ENTITY.ledger,
    ...row,
  });
}

export function notificationToRow(n: Notification): DbItem {
  return compact({ ...k.notifKey(n.userId, n.ts, n.notifId), entity: ENTITY.notif, ...n });
}

export function activityToRow(a: ActivityEntry): DbItem {
  return compact({ ...k.activityKey(a.ts, a.activityId), entity: ENTITY.activity, ...a });
}

export function areaWeatherToRow(w: AreaWeather): DbItem {
  return compact({ ...k.areaKey(w.area), entity: ENTITY.area, ...w });
}

export function statsToRow(s: Stats): DbItem {
  return compact({ ...k.statsKey(), entity: ENTITY.stats, ...s });
}

/** The status partition of GSI2 follows the status, so the admin queue is one query. */
export function registrationToRow(r: Registration): DbItem {
  return compact({
    ...k.registrationKey(r.userId),
    ...k.registrationGsi2(r.status, r.createdAt, r.userId),
    entity: ENTITY.registration,
    ...r,
  });
}

/* -------------------------------------------------------------- readers */

export const rowToOrg = (row: unknown): Org => parseRow(orgSchema, row, 'org');
export const rowToUser = (row: unknown): User => parseRow(userSchema, row, 'user');
export const rowToCatalogItem = (row: unknown): CatalogItem =>
  parseRow(catalogItemSchema, row, 'catalogItem');
export const rowToStock = (row: unknown): Stock => parseRow(stockSchema, row, 'stock');
export const rowToRequest = (row: unknown): Request => parseRow(requestSchema, row, 'request');
export const rowToClaim = (row: unknown): Claim => parseRow(claimSchema, row, 'claim');
export const rowToLedgerRow = (row: unknown): LedgerRow =>
  parseRow(ledgerRowSchema, row, 'ledgerRow');
export const rowToNotification = (row: unknown): Notification =>
  parseRow(notificationSchema, row, 'notification');
export const rowToActivity = (row: unknown): ActivityEntry =>
  parseRow(activityEntrySchema, row, 'activity');
export const rowToAreaWeather = (row: unknown): AreaWeather =>
  parseRow(areaWeatherSchema, row, 'areaWeather');
export const rowToStats = (row: unknown): Stats => parseRow(statsSchema, row, 'stats');
export const rowToRegistration = (row: unknown): Registration =>
  parseRow(registrationSchema, row, 'registration');
