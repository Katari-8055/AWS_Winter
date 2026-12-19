/**
 * Demo data (AGENTS.md rule 13: everything here is labelled sample data).
 *
 * IDEMPOTENCY
 * -----------
 * Seeding twice must leave the table byte-identical, so every key is deterministic.
 * That matters most for LEDGER, whose sort key embeds a timestamp and a ULID: seed
 * rows use a fixed SEED_TS and a derived id instead of a fresh ULID, otherwise a
 * second seed would append a duplicate ledger row rather than overwrite one.
 *
 * Request createdAt IS relative to `now` so the waiting factor of the match score
 * looks alive in a demo. That is safe: a request's key is REQ#<reqId>/META, so a
 * changed createdAt updates the row in place.
 */

import type { BatchOp, Db, DbItem } from '../ports/db.js';
import * as k from './keys.js';
import {
  activityToRow,
  areaWeatherToRow,
  catalogItemToRow,
  ledgerRowToRow,
  orgToRow,
  requestToRow,
  statsToRow,
  stockToRow,
  userToRow,
} from './rows.js';
import type { AreaWeather, CatalogItem, LedgerRow, Org, Request, Stock, User } from './types.js';

/** Fixed point in time for rows whose key embeds a timestamp. Never "now". */
export const SEED_TS = '2026-12-01T00:00:00.000Z';

export const DEFAULT_USER_IDS = {
  volunteer: 'vol-demo',
  shelter: 'shelter-demo',
  centre: 'centre-demo',
  admin: 'admin-demo',
} as const;

export type DemoUserRole = keyof typeof DEFAULT_USER_IDS;

export interface SeedOptions {
  /**
   * Overrides the demo user ids. On AWS these become Cognito `sub` UUIDs.
   * Ids stay opaque everywhere (AGENTS.md rule 8). `lab` is the Proof Lab's
   * own volunteer (Phase 8: the `lab-runner` Cognito user); default `vol-lab`.
   */
  userIds?: Partial<Record<DemoUserRole | 'lab', string>>;
  /** ISO timestamp used as "now" for request ages. Defaults to the real clock. */
  now?: string;
  /** Include the Proof Lab fixtures (lab=true). Default true. */
  includeLab?: boolean;
}

export interface SeedSummary {
  rows: number;
  byEntity: Record<string, number>;
  userIds: Record<DemoUserRole | 'lab', string>;
}

export const CATALOG: CatalogItem[] = [
  {
    itemId: 'BLANKET',
    nameEn: 'Blanket',
    nameHi: 'कंबल',
    names: { bn: 'কম্বল', mr: 'घोंगडी', te: 'దుప్పటి', ta: 'போர்வை', gu: 'ધાબળો' },
  },
  {
    itemId: 'JACKET-L',
    nameEn: 'Jacket (L)',
    nameHi: 'जैकेट',
    names: { bn: 'জ্যাকেট (L)', mr: 'जॅकेट (L)', te: 'జాకెట్ (L)', ta: 'ஜாக்கெட் (L)', gu: 'જેકેટ (L)' },
  },
  {
    itemId: 'SWEATER-M',
    nameEn: 'Sweater (M)',
    nameHi: 'स्वेटर',
    names: { bn: 'সোয়েটার (M)', mr: 'स्वेटर (M)', te: 'స్వెటర్ (M)', ta: 'ஸ்வெட்டர் (M)', gu: 'સ્વેટર (M)' },
  },
  {
    itemId: 'SOCKS',
    nameEn: 'Socks',
    nameHi: 'मोज़े',
    names: { bn: 'মোজা', mr: 'मोजे', te: 'సాక్స్', ta: 'காலுறைகள்', gu: 'મોજાં' },
  },
];

const CENTRES: Org[] = [
  {
    orgId: 'centre-north',
    type: 'centre',
    name: 'North Delhi Donation Centre (sample)',
    lat: 28.6942,
    lng: 77.1314,
    area: 'Pitampura',
    verified: true,
    sample: true,
  },
  {
    orgId: 'centre-south',
    type: 'centre',
    name: 'South Delhi Donation Centre (sample)',
    lat: 28.5245,
    lng: 77.2066,
    area: 'Saket',
    verified: true,
    sample: true,
  },
];

export const LAB_CENTRE: Org = {
  orgId: 'centre-lab',
  type: 'centre',
  name: 'Proof Lab Centre (sample)',
  lat: 28.5355,
  lng: 77.273,
  area: 'Okhla',
  verified: true,
  lab: true,
  sample: true,
};

/**
 * The Proof Lab fires claims as its own volunteer, never as the demo one.
 *
 * POST /claims is volunteer-only, so the lab needs a volunteer token; using
 * `vol-demo` would drop lab claims into the deliveries list a judge opens.
 */
export const LAB_VOLUNTEER: User = {
  userId: 'vol-lab',
  role: 'volunteer',
  name: 'Proof Lab Runner (sample)',
  lat: 28.5355,
  lng: 77.273,
  lab: true,
  sample: true,
};

/**
 * A SECOND ordinary volunteer.
 *
 * The end-to-end suite needs two different volunteers racing for one bundle -
 * the guarantee the whole product is pitched on - and `vol-lab` cannot stand in
 * for one: it is lab-flagged, so its claims are hidden from the board and the
 * KPIs. Not offered on the sign-in screen, which stays at one account per role;
 * it exists for the race test and for anyone who wants to watch a race by hand.
 */
export const SECOND_VOLUNTEER: User = {
  userId: 'vol-demo-2',
  role: 'volunteer',
  name: 'Second Demo Volunteer (sample)',
  lat: 28.6448,
  lng: 77.2167,
  sample: true,
};

const SHELTERS: Org[] = [
  {
    orgId: 'shelter-a',
    type: 'shelter',
    name: 'Okhla Night Shelter (sample)',
    lat: 28.5421,
    lng: 77.281,
    area: 'Okhla',
    verified: true,
    sample: true,
  },
  {
    orgId: 'shelter-b',
    type: 'shelter',
    name: 'Seelampur Relief Shelter (sample)',
    lat: 28.67,
    lng: 77.2673,
    area: 'Seelampur',
    verified: true,
    sample: true,
  },
  {
    orgId: 'shelter-c',
    type: 'shelter',
    name: 'Rohini Community Shelter (sample)',
    lat: 28.7495,
    lng: 77.0565,
    area: 'Rohini',
    verified: false,
    sample: true,
  },
  {
    orgId: 'shelter-d',
    type: 'shelter',
    name: 'Dwarka Winter Shelter (sample)',
    lat: 28.5921,
    lng: 77.046,
    area: 'Dwarka',
    verified: true,
    sample: true,
  },
];

export const LAB_SHELTER: Org = {
  orgId: 'shelter-lab',
  type: 'shelter',
  name: 'Proof Lab Shelter (sample)',
  lat: 28.539,
  lng: 77.2755,
  area: 'Okhla',
  verified: true,
  lab: true,
  sample: true,
};

/** centreId -> itemId -> starting available units. */
const STARTING_STOCK: Record<string, Record<string, number>> = {
  'centre-north': { BLANKET: 60, 'JACKET-L': 40, 'SWEATER-M': 30, SOCKS: 100 },
  'centre-south': { BLANKET: 45, 'JACKET-L': 35, 'SWEATER-M': 25, SOCKS: 80 },
};

/** The Proof Lab centre holds EXACTLY 10 blankets so a race is easy to force. */
export const LAB_STOCK: Record<string, Record<string, number>> = {
  'centre-lab': { BLANKET: 10 },
};

interface RequestSeed {
  reqId: string;
  shelterId: string;
  itemId: string;
  qtyNeeded: number;
  urgency: Request['urgency'];
  peopleCount: number;
  note: string;
  /** How long ago the request was raised, in hours, relative to `now`. */
  agedHours: number;
}

const REQUESTS: RequestSeed[] = [
  {
    reqId: 'req-a-blanket',
    shelterId: 'shelter-a',
    itemId: 'BLANKET',
    qtyNeeded: 50,
    urgency: 'CRITICAL',
    peopleCount: 40,
    note: 'Sample data. Temperature dropped sharply; 40 people sleeping in the hall.',
    agedHours: 9,
  },
  {
    reqId: 'req-b-blanket',
    shelterId: 'shelter-b',
    itemId: 'BLANKET',
    qtyNeeded: 40,
    urgency: 'HIGH',
    peopleCount: 30,
    note: 'Sample data. Intake rose after the riverbank clearance.',
    agedHours: 5,
  },
  {
    reqId: 'req-c-jacket',
    shelterId: 'shelter-c',
    itemId: 'JACKET-L',
    qtyNeeded: 30,
    urgency: 'NORMAL',
    peopleCount: 25,
    note: 'Sample data. Outdoor workers need jackets for the night shift.',
    agedHours: 20,
  },
  {
    reqId: 'req-d-socks',
    shelterId: 'shelter-d',
    itemId: 'SOCKS',
    qtyNeeded: 100,
    urgency: 'LOW',
    peopleCount: 60,
    note: 'Sample data. Restocking the general supply cupboard.',
    agedHours: 2,
  },
];

export const LAB_REQUEST: RequestSeed = {
  reqId: 'req-lab-blanket',
  shelterId: 'shelter-lab',
  itemId: 'BLANKET',
  qtyNeeded: 20,
  urgency: 'CRITICAL',
  peopleCount: 15,
  note: 'Proof Lab fixture. Hidden from the task board, map and KPIs.',
  agedHours: 1,
};

const DEMO_USER_TEMPLATES: Record<DemoUserRole, Omit<User, 'userId'>> = {
  volunteer: {
    role: 'volunteer',
    name: 'Demo Volunteer (sample)',
    lat: 28.6519,
    lng: 77.1909,
    sample: true,
  },
  shelter: {
    role: 'shelter',
    name: 'Demo Shelter Manager (sample)',
    orgId: 'shelter-a',
    sample: true,
  },
  centre: {
    role: 'centre',
    name: 'Demo Centre Staff (sample)',
    orgId: 'centre-north',
    sample: true,
  },
  admin: { role: 'admin', name: 'Demo Admin (sample)', sample: true },
};

function resolveUserIds(
  overrides?: SeedOptions['userIds'],
): Record<DemoUserRole | 'lab', string> {
  return {
    lab: overrides?.lab ?? LAB_VOLUNTEER.userId,
    volunteer: overrides?.volunteer ?? DEFAULT_USER_IDS.volunteer,
    shelter: overrides?.shelter ?? DEFAULT_USER_IDS.shelter,
    centre: overrides?.centre ?? DEFAULT_USER_IDS.centre,
    admin: overrides?.admin ?? DEFAULT_USER_IDS.admin,
  };
}

function isoMinusHours(nowIso: string, hours: number): string {
  return new Date(new Date(nowIso).getTime() - hours * 3_600_000).toISOString();
}

/** Builds every demo row. Pure: no clock, no I/O, fully determined by its arguments. */
export function buildSeedRows(options: SeedOptions = {}): {
  rows: BatchOp[];
  summary: Omit<SeedSummary, 'rows'> & { rows: number };
} {
  const includeLab = options.includeLab !== false;
  const nowIso = options.now ?? new Date().toISOString();
  const userIds = resolveUserIds(options.userIds);

  const orgs: Org[] = [...CENTRES, ...SHELTERS, ...(includeLab ? [LAB_CENTRE, LAB_SHELTER] : [])];

  const users: User[] = [
    ...(Object.keys(DEMO_USER_TEMPLATES) as DemoUserRole[]).map((role) => ({
      userId: userIds[role],
      ...DEMO_USER_TEMPLATES[role],
    })),
    SECOND_VOLUNTEER,
    ...(includeLab ? [{ ...LAB_VOLUNTEER, userId: userIds.lab }] : []),
  ];

  const stockPlan: Record<string, Record<string, number>> = {
    ...STARTING_STOCK,
    ...(includeLab ? LAB_STOCK : {}),
  };

  const stocks: Stock[] = [];
  const ledger: LedgerRow[] = [];
  for (const [centreId, items] of Object.entries(stockPlan)) {
    const isLab = centreId === LAB_CENTRE.orgId;
    for (const [itemId, available] of Object.entries(items)) {
      stocks.push({ centreId, itemId, available, reserved: 0, ...(isLab ? { lab: true } : {}) });
      ledger.push({
        // Deterministic: a second seed overwrites this row instead of appending one.
        ledgerId: `seed-${centreId}-${itemId}`,
        centreId,
        itemId,
        deltaAvailable: available,
        deltaReserved: 0,
        reason: 'DONATION',
        refId: `seed-donation-${centreId}-${itemId}`,
        ts: SEED_TS,
        sample: true,
      });
    }
  }

  const requestSeeds = includeLab ? [...REQUESTS, LAB_REQUEST] : REQUESTS;
  const requests: Request[] = requestSeeds.map((r) => ({
    reqId: r.reqId,
    shelterId: r.shelterId,
    itemId: r.itemId,
    qtyNeeded: r.qtyNeeded,
    remaining: r.qtyNeeded,
    confirmedQty: 0,
    urgency: r.urgency,
    peopleCount: r.peopleCount,
    note: r.note,
    createdAt: isoMinusHours(nowIso, r.agedHours),
    ...(r.reqId === LAB_REQUEST.reqId ? { lab: true } : {}),
    sample: true,
  }));

  const areas: AreaWeather[] = [...new Set(orgs.map((o) => o.area))].sort().map((area) => ({
    area,
    coldBoost: 0,
    reason: 'No cold alert (sample data)',
    updatedAt: SEED_TS,
  }));

  const rows: BatchOp[] = [
    ...CATALOG.map((item) => ({ kind: 'put' as const, item: catalogItemToRow(item) })),
    ...orgs.map((org) => ({ kind: 'put' as const, item: orgToRow(org) })),
    ...users.map((user) => ({ kind: 'put' as const, item: userToRow(user) })),
    ...stocks.map((stock) => ({ kind: 'put' as const, item: stockToRow(stock) })),
    ...requests.map((req) => ({ kind: 'put' as const, item: requestToRow(req) })),
    ...ledger.map((row) => ({ kind: 'put' as const, item: ledgerRowToRow(row) })),
    ...areas.map((w) => ({ kind: 'put' as const, item: areaWeatherToRow(w) })),
    { kind: 'put' as const, item: statsToRow({ conflictsPrevented: 0, itemsDelivered: 0 }) },
    {
      kind: 'put' as const,
      item: activityToRow({
        activityId: 'seed-welcome',
        text: 'Sample data loaded. Every org, request and claim here is labelled sample data.',
        type: 'SEED',
        ts: SEED_TS,
        // Fixed far-future TTL keeps the row deterministic across seeds.
        ttl: Math.floor(new Date('2027-12-01T00:00:00.000Z').getTime() / 1000),
      }),
    },
  ];

  return {
    rows,
    summary: {
      rows: rows.length,
      byEntity: {
        catalog: CATALOG.length,
        org: orgs.length,
        user: users.length,
        stock: stocks.length,
        request: requests.length,
        ledger: ledger.length,
        area: areas.length,
        stats: 1,
        activity: 1,
      },
      userIds,
    },
  };
}

/** Writes the demo data. Safe to run repeatedly: every key is deterministic. */
export async function seedDemoData(db: Db, options: SeedOptions = {}): Promise<SeedSummary> {
  const { rows, summary } = buildSeedRows(options);
  await db.batchWrite(rows);
  return summary;
}

/** Empties the table, then reseeds. The only way back to a known-good demo state. */
/**
 * The demo user ids a previous seed wrote, read back from the USER rows (Phase
 * 8.1, P8-2). On AWS they are Cognito `sub`s; a reset must reseed with the SAME
 * ids or every demo sign-in points at a user that no longer exists.
 *
 * Per role: the sample user of that role that is neither the lab volunteer nor
 * the fixed second volunteer. The lab volunteer: the lab-flagged volunteer.
 * A role with no such row is left out (the seed then uses its default); a role
 * with more than one is refused rather than guessed.
 */
export async function readSeededUserIds(db: Db): Promise<Partial<Record<DemoUserRole | 'lab', string>>> {
  const out: Partial<Record<DemoUserRole | 'lab', string>> = {};
  for (const role of Object.keys(DEFAULT_USER_IDS) as DemoUserRole[]) {
    const rows = await db.queryAll<{ userId?: string; sample?: boolean; lab?: boolean }>({
      index: 'GSI2',
      pk: k.usersOfRolePartition(role),
    });
    const sample = rows.filter((r) => r.sample === true && typeof r.userId === 'string');
    if (role === 'volunteer') {
      const labs = sample.filter((r) => r.lab === true);
      if (labs.length > 1) throw new Error('More than one lab volunteer; refusing to guess.');
      if (labs[0]?.userId) out.lab = labs[0].userId;
    }
    const demo = sample.filter((r) => r.lab !== true && r.userId !== SECOND_VOLUNTEER.userId);
    if (demo.length > 1) throw new Error(`More than one demo ${role}; refusing to guess.`);
    if (demo[0]?.userId) out[role] = demo[0].userId;
  }
  return out;
}

/**
 * Rows a demo reset must NOT throw away: the people who signed up for real.
 *
 *   - every registration (pending, approved, rejected),
 *   - every local email + password account (APP_ENV=local),
 *   - every USER and ORG row that is not sample or Proof Lab data.
 *
 * Their operational data (stock, requests, claims, ledger, alerts) is reset
 * with everyone else's: a reset is back to the demo, not a backup.
 */
export async function accountsToKeep(db: Db): Promise<DbItem[]> {
  const real = (row: DbItem) => row.sample !== true && row.lab !== true;
  const lists = await Promise.all([
    ...(['PENDING', 'APPROVED', 'REJECTED'] as const).map((status) =>
      db.queryAll({ index: 'GSI2', pk: k.registrationsPartition(status) }),
    ),
    db.queryAll({ index: 'GSI2', pk: k.LOCAL_ACCOUNTS_PARTITION }),
    ...(['volunteer', 'shelter', 'centre', 'admin'] as const).map(async (role) =>
      (await db.queryAll({ index: 'GSI2', pk: k.usersOfRolePartition(role) })).filter(real),
    ),
    ...(['centre', 'shelter'] as const).map(async (type) =>
      (await db.queryAll({ index: 'GSI2', pk: k.orgsOfTypePartition(type) })).filter(real),
    ),
  ]);
  return lists.flat();
}

export async function resetDemoData(db: Db, options: SeedOptions = {}): Promise<SeedSummary> {
  const keep = await accountsToKeep(db);
  await db.deleteAll();
  const summary = await seedDemoData(db, options);
  if (keep.length > 0) await db.batchWrite(keep.map((item) => ({ kind: 'put' as const, item })));
  return summary;
}
