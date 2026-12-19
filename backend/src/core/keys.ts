/**
 * The ONLY place in the codebase that builds PK / SK / GSI key strings.
 *
 * Every builder has a matching parser so the shapes are round-trip tested
 * (backend/test/keys.test.ts). If you need a new access pattern, add the builder
 * here and a row to the table in docs/DATA_MODEL.md.
 */

import type { Key } from '../ports/db.js';
import type { OrgType } from './types.js';

export const DELIM = '#';

/** Fixed partition values used by the single-table design. */
export const PARTITION = {
  catalog: 'CATALOG',
  allRequests: 'REQ_ALL',
  openClaims: 'OPEN_CLAIM',
  activity: 'ACTIVITY',
  stats: 'STATS',
} as const;

/** Sort-key constants. */
export const SORT = {
  profile: 'PROFILE',
  meta: 'META',
  weather: 'WEATHER',
  global: 'GLOBAL',
} as const;

/** Prefixes, exported so tests and parsers never hardcode a literal twice. */
export const PREFIX = {
  org: 'ORG',
  user: 'USER',
  item: 'ITEM',
  stock: 'STOCK',
  req: 'REQ',
  claim: 'CLAIM',
  ledger: 'LEDGER',
  notif: 'NOTIF',
  area: 'AREA',
  shelter: 'SHELTER',
  vol: 'VOL',
  centre: 'CENTRE',
  ref: 'REF',
  orgType: 'ORG_',
  role: 'ROLE_',
  reg: 'REG',
  regStatus: 'REG_',
  localAccount: 'LOCALACCT',
} as const;

export class KeyFormatError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'KeyFormatError';
  }
}

/**
 * Ids are opaque (AGENTS.md rule 8) but they may not contain the delimiter,
 * or a composite key would become ambiguous. Cognito `sub` is a UUID, so this holds.
 */
function seg(value: string, label: string): string {
  if (value === '') throw new KeyFormatError(`${label} must not be empty`);
  if (value.includes(DELIM)) {
    throw new KeyFormatError(`${label} must not contain "${DELIM}": got ${JSON.stringify(value)}`);
  }
  return value;
}

function join(...parts: string[]): string {
  return parts.join(DELIM);
}

/** Splits into exactly `count` parts, erroring otherwise. */
function split(value: string, count: number, label: string): string[] {
  const parts = value.split(DELIM);
  if (parts.length !== count) {
    throw new KeyFormatError(`${label}: expected ${count} segments in ${JSON.stringify(value)}`);
  }
  return parts;
}

function expect(actual: string | undefined, wanted: string, label: string): void {
  if (actual !== wanted) {
    throw new KeyFormatError(`${label}: expected "${wanted}", got ${JSON.stringify(actual)}`);
  }
}

/* ------------------------------------------------------------------ ORG */

export function orgKey(orgId: string): Key {
  return { PK: join(PREFIX.org, seg(orgId, 'orgId')), SK: SORT.profile };
}

export function parseOrgKey(key: Key): { orgId: string } {
  const [prefix, orgId] = split(key.PK, 2, 'org PK');
  expect(prefix, PREFIX.org, 'org PK');
  expect(key.SK, SORT.profile, 'org SK');
  return { orgId: orgId as string };
}

/** GSI2 lets us list every centre or every shelter without a scan. */
export function orgGsi2(type: OrgType, area: string, orgId: string): Gsi2 {
  return {
    GSI2PK: orgsOfTypePartition(type),
    GSI2SK: join(seg(area, 'area'), seg(orgId, 'orgId')),
  };
}

export function orgsOfTypePartition(type: OrgType): string {
  return `${PREFIX.orgType}${type}`;
}

/* ----------------------------------------------------------------- USER */

export function userKey(userId: string): Key {
  return { PK: join(PREFIX.user, seg(userId, 'userId')), SK: SORT.profile };
}

export function parseUserKey(key: Key): { userId: string } {
  const [prefix, userId] = split(key.PK, 2, 'user PK');
  expect(prefix, PREFIX.user, 'user PK');
  expect(key.SK, SORT.profile, 'user SK');
  return { userId: userId as string };
}

/**
 * GSI2 answers BOTH "who are the admins" and "who staffs this shelter" from one
 * index entry, which is why the org id leads the sort key.
 *
 *   every admin          GSI2PK = ROLE_admin
 *   this shelter's staff GSI2PK = ROLE_shelter, GSI2SK begins_with "<orgId>#"
 *
 * A row carries exactly one GSI2 key, so these two patterns had to share one.
 * Users with no org sort under NO_ORG rather than an empty segment, because an
 * empty segment would make the composite key ambiguous.
 */
export const NO_ORG = 'NO_ORG';

export function userGsi2(role: string, userId: string, orgId?: string): Gsi2 {
  return {
    GSI2PK: usersOfRolePartition(role),
    GSI2SK: join(seg(orgId ?? NO_ORG, 'orgId'), seg(userId, 'userId')),
  };
}

export function usersOfRolePartition(role: string): string {
  return `${PREFIX.role}${seg(role, 'role')}`;
}

/** Sort-key prefix for one org's users inside a role partition. */
export function orgUsersPrefix(orgId: string): string {
  return `${seg(orgId, 'orgId')}${DELIM}`;
}

/* -------------------------------------------------------------- CATALOG */

export function catalogItemKey(itemId: string): Key {
  return { PK: PARTITION.catalog, SK: join(PREFIX.item, seg(itemId, 'itemId')) };
}

export function parseCatalogItemKey(key: Key): { itemId: string } {
  expect(key.PK, PARTITION.catalog, 'catalog PK');
  const [prefix, itemId] = split(key.SK, 2, 'catalog SK');
  expect(prefix, PREFIX.item, 'catalog SK');
  return { itemId: itemId as string };
}

export const catalogItemPrefix = `${PREFIX.item}${DELIM}`;

/* ---------------------------------------------------------------- STOCK */

export function stockKey(centreId: string, itemId: string): Key {
  return {
    PK: join(PREFIX.org, seg(centreId, 'centreId')),
    SK: join(PREFIX.stock, seg(itemId, 'itemId')),
  };
}

export function parseStockKey(key: Key): { centreId: string; itemId: string } {
  const [orgPrefix, centreId] = split(key.PK, 2, 'stock PK');
  expect(orgPrefix, PREFIX.org, 'stock PK');
  const [stockPrefix, itemId] = split(key.SK, 2, 'stock SK');
  expect(stockPrefix, PREFIX.stock, 'stock SK');
  return { centreId: centreId as string, itemId: itemId as string };
}

export const stockPrefix = `${PREFIX.stock}${DELIM}`;

/** GSI1 answers "which centres hold item X" in one query. */
export function stockGsi1(itemId: string, centreId: string): Gsi1 {
  return {
    GSI1PK: join(PREFIX.item, seg(itemId, 'itemId')),
    GSI1SK: join(PREFIX.centre, seg(centreId, 'centreId')),
  };
}

export function itemHoldersPartition(itemId: string): string {
  return join(PREFIX.item, seg(itemId, 'itemId'));
}

/* -------------------------------------------------------------- REQUEST */

export function requestKey(reqId: string): Key {
  return { PK: join(PREFIX.req, seg(reqId, 'reqId')), SK: SORT.meta };
}

export function parseRequestKey(key: Key): { reqId: string } {
  const [prefix, reqId] = split(key.PK, 2, 'request PK');
  expect(prefix, PREFIX.req, 'request PK');
  expect(key.SK, SORT.meta, 'request SK');
  return { reqId: reqId as string };
}

export function requestGsi1(shelterId: string, createdAt: string, reqId: string): Gsi1 {
  return {
    GSI1PK: join(PREFIX.shelter, seg(shelterId, 'shelterId')),
    GSI1SK: join(seg(createdAt, 'createdAt'), seg(reqId, 'reqId')),
  };
}

export function requestGsi2(createdAt: string, reqId: string): Gsi2 {
  return {
    GSI2PK: PARTITION.allRequests,
    GSI2SK: join(seg(createdAt, 'createdAt'), seg(reqId, 'reqId')),
  };
}

export function shelterRequestsPartition(shelterId: string): string {
  return join(PREFIX.shelter, seg(shelterId, 'shelterId'));
}

/* ---------------------------------------------------------------- CLAIM */

export function claimKey(claimId: string): Key {
  return { PK: join(PREFIX.claim, seg(claimId, 'claimId')), SK: SORT.meta };
}

export function parseClaimKey(key: Key): { claimId: string } {
  const [prefix, claimId] = split(key.PK, 2, 'claim PK');
  expect(prefix, PREFIX.claim, 'claim PK');
  expect(key.SK, SORT.meta, 'claim SK');
  return { claimId: claimId as string };
}

export function claimGsi1(volunteerId: string, createdAt: string, claimId: string): Gsi1 {
  return {
    GSI1PK: join(PREFIX.vol, seg(volunteerId, 'volunteerId')),
    GSI1SK: join(seg(createdAt, 'createdAt'), seg(claimId, 'claimId')),
  };
}

export function claimGsi2(requestId: string, createdAt: string, claimId: string): Gsi2 {
  return {
    GSI2PK: join(PREFIX.req, seg(requestId, 'requestId')),
    GSI2SK: join(seg(createdAt, 'createdAt'), seg(claimId, 'claimId')),
  };
}

export function claimGsi4(centreId: string, createdAt: string, claimId: string): Gsi4 {
  return {
    GSI4PK: join(PREFIX.centre, seg(centreId, 'centreId')),
    GSI4SK: join(seg(createdAt, 'createdAt'), seg(claimId, 'claimId')),
  };
}

/**
 * GSI3 is SPARSE: these attributes exist only while status === 'CLAIMED'.
 * The expiry job queries GSI3PK = OPEN_CLAIM with GSI3SK < now, so a claim that
 * has moved on must REMOVE both attributes in the same transaction.
 */
export function claimGsi3Open(expiresAt: string, claimId: string): Gsi3 {
  return {
    GSI3PK: PARTITION.openClaims,
    GSI3SK: join(seg(expiresAt, 'expiresAt'), seg(claimId, 'claimId')),
  };
}

export const CLAIM_GSI3_ATTRS = ['GSI3PK', 'GSI3SK'] as const;

export function volunteerClaimsPartition(volunteerId: string): string {
  return join(PREFIX.vol, seg(volunteerId, 'volunteerId'));
}

export function requestClaimsPartition(requestId: string): string {
  return join(PREFIX.req, seg(requestId, 'requestId'));
}

export function centreClaimsPartition(centreId: string): string {
  return join(PREFIX.centre, seg(centreId, 'centreId'));
}

/* --------------------------------------------------------------- LEDGER */

export function ledgerKey(centreId: string, ts: string, ledgerId: string): Key {
  return {
    PK: join(PREFIX.org, seg(centreId, 'centreId')),
    SK: join(PREFIX.ledger, seg(ts, 'ts'), seg(ledgerId, 'ledgerId')),
  };
}

export function parseLedgerKey(key: Key): { centreId: string; ts: string; ledgerId: string } {
  const [orgPrefix, centreId] = split(key.PK, 2, 'ledger PK');
  expect(orgPrefix, PREFIX.org, 'ledger PK');
  const [ledgerPrefix, ts, ledgerId] = split(key.SK, 3, 'ledger SK');
  expect(ledgerPrefix, PREFIX.ledger, 'ledger SK');
  return { centreId: centreId as string, ts: ts as string, ledgerId: ledgerId as string };
}

export const ledgerPrefix = `${PREFIX.ledger}${DELIM}`;

/** GSI4 gives one claim's whole proof trail in a single query. */
export function ledgerGsi4(refId: string, ts: string, ledgerId: string): Gsi4 {
  return {
    GSI4PK: join(PREFIX.ref, seg(refId, 'refId')),
    GSI4SK: join(seg(ts, 'ts'), seg(ledgerId, 'ledgerId')),
  };
}

export function ledgerRefPartition(refId: string): string {
  return join(PREFIX.ref, seg(refId, 'refId'));
}

/* ---------------------------------------------------------------- NOTIF */

export function notifKey(userId: string, ts: string, notifId: string): Key {
  return {
    PK: join(PREFIX.user, seg(userId, 'userId')),
    SK: join(PREFIX.notif, seg(ts, 'ts'), seg(notifId, 'notifId')),
  };
}

export function parseNotifKey(key: Key): { userId: string; ts: string; notifId: string } {
  const [userPrefix, userId] = split(key.PK, 2, 'notif PK');
  expect(userPrefix, PREFIX.user, 'notif PK');
  const [notifPrefix, ts, notifId] = split(key.SK, 3, 'notif SK');
  expect(notifPrefix, PREFIX.notif, 'notif SK');
  return { userId: userId as string, ts: ts as string, notifId: notifId as string };
}

export const notifPrefix = `${PREFIX.notif}${DELIM}`;

/* ------------------------------------------------------------- ACTIVITY */

export function activityKey(ts: string, activityId: string): Key {
  return {
    PK: PARTITION.activity,
    SK: join(seg(ts, 'ts'), seg(activityId, 'activityId')),
  };
}

export function parseActivityKey(key: Key): { ts: string; activityId: string } {
  expect(key.PK, PARTITION.activity, 'activity PK');
  const [ts, activityId] = split(key.SK, 2, 'activity SK');
  return { ts: ts as string, activityId: activityId as string };
}

/* ----------------------------------------------------------- AREA/STATS */

export function areaKey(area: string): Key {
  return { PK: join(PREFIX.area, seg(area, 'area')), SK: SORT.weather };
}

export function parseAreaKey(key: Key): { area: string } {
  const [prefix, area] = split(key.PK, 2, 'area PK');
  expect(prefix, PREFIX.area, 'area PK');
  expect(key.SK, SORT.weather, 'area SK');
  return { area: area as string };
}

export function statsKey(): Key {
  return { PK: PARTITION.stats, SK: SORT.global };
}

/* --------------------------------------------------------- REGISTRATION */

/**
 * One row per user who signed up: `REG#<userId>` / `META`.
 *
 * GSI2 lists them by status for the admin's queue, oldest first:
 *   GSI2PK = REG_<status>, GSI2SK = <createdAt>#<userId>
 * A decision moves the row to another status partition in the same write.
 */
export function registrationKey(userId: string): Key {
  return { PK: join(PREFIX.reg, seg(userId, 'userId')), SK: SORT.meta };
}

export function parseRegistrationKey(key: Key): { userId: string } {
  const [prefix, userId] = split(key.PK, 2, 'registration PK');
  expect(prefix, PREFIX.reg, 'registration PK');
  expect(key.SK, SORT.meta, 'registration SK');
  return { userId: userId as string };
}

export function registrationsPartition(status: string): string {
  return `${PREFIX.regStatus}${seg(status, 'status')}`;
}

export function registrationGsi2(status: string, createdAt: string, userId: string): Gsi2 {
  return {
    GSI2PK: registrationsPartition(status),
    GSI2SK: join(seg(createdAt, 'createdAt'), seg(userId, 'userId')),
  };
}

/* ---------------------------------------------- LOCAL ACCOUNTS (local only) */

/**
 * Email + password accounts for APP_ENV=local, standing in for Cognito so the
 * whole sign-up flow runs on a laptop. Keyed by the lower-cased email; GSI2
 * lists them all so a demo reset can keep them.
 */
export function localAccountKey(email: string): Key {
  return { PK: join(PREFIX.localAccount, seg(email, 'email')), SK: SORT.meta };
}

export function parseLocalAccountKey(key: Key): { email: string } {
  const [prefix, email] = split(key.PK, 2, 'local account PK');
  expect(prefix, PREFIX.localAccount, 'local account PK');
  expect(key.SK, SORT.meta, 'local account SK');
  return { email: email as string };
}

export const LOCAL_ACCOUNTS_PARTITION = 'LOCALACCT_ALL';

export function localAccountGsi2(email: string): Gsi2 {
  return { GSI2PK: LOCAL_ACCOUNTS_PARTITION, GSI2SK: seg(email, 'email') };
}

/* ------------------------------------------------------------ GSI types */

export interface Gsi1 {
  GSI1PK: string;
  GSI1SK: string;
}
export interface Gsi2 {
  GSI2PK: string;
  GSI2SK: string;
}
export interface Gsi3 {
  GSI3PK: string;
  GSI3SK: string;
}
export interface Gsi4 {
  GSI4PK: string;
  GSI4SK: string;
}
