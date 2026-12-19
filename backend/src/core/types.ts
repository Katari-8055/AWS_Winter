/**
 * Domain types. Pure data, no I/O, no framework.
 *
 * These describe the DOMAIN shape. The persisted shape adds PK/SK/GSI attributes and
 * is produced by keys.ts + the row mappers; nothing else builds keys.
 */

export type OrgType = 'centre' | 'shelter';
export type Role = 'volunteer' | 'shelter' | 'centre' | 'admin';

export type Urgency = 'CRITICAL' | 'HIGH' | 'NORMAL' | 'LOW';
export const URGENCIES: readonly Urgency[] = ['CRITICAL', 'HIGH', 'NORMAL', 'LOW'] as const;

/**
 * Claim lifecycle (AGENTS.md rule 6).
 * CLAIMED > PICKED_UP > IN_TRANSIT > DELIVERED > CONFIRMED,
 * plus EXPIRED (only from CLAIMED) and TRIMMED (qty reduced to 0).
 */
export type ClaimStatus =
  'CLAIMED' | 'PICKED_UP' | 'IN_TRANSIT' | 'DELIVERED' | 'CONFIRMED' | 'EXPIRED' | 'TRIMMED';

export const CLAIM_STATUSES: readonly ClaimStatus[] = [
  'CLAIMED',
  'PICKED_UP',
  'IN_TRANSIT',
  'DELIVERED',
  'CONFIRMED',
  'EXPIRED',
  'TRIMMED',
] as const;

/** Claim states that still hold goods against a request (AGENTS.md rule 8 invariant). */
export const ACTIVE_CLAIM_STATUSES: readonly ClaimStatus[] = [
  'CLAIMED',
  'PICKED_UP',
  'IN_TRANSIT',
  'DELIVERED',
  'CONFIRMED',
] as const;

/** Derived, never stored (AGENTS.md rule 8). */
export type RequestStatus = 'Open' | 'Partially covered' | 'Covered' | 'Completed' | 'Cancelled';

export type LedgerReason =
  'DONATION' | 'CLAIMED' | 'PICKUP' | 'EXPIRY' | 'TRIM' | 'TRIM_AFTER_PICKUP' | 'ADJUSTMENT';

export type ActivityType =
  | 'CLAIM'
  | 'DELIVERY'
  | 'CONFIRM'
  | 'REQUEST'
  | 'EXPIRY'
  | 'TRIM'
  | 'WEATHER'
  | 'SHORTAGE'
  | 'SEED';

export interface Org {
  orgId: string;
  type: OrgType;
  name: string;
  lat: number;
  lng: number;
  area: string;
  verified: boolean;
  /** Proof Lab fixture: hidden from the task board, map and KPIs (AGENTS.md rule 13). */
  lab?: boolean;
  /** Every demo row is labelled sample data. */
  sample?: boolean;
}

export interface User {
  userId: string;
  role: Role;
  name: string;
  orgId?: string;
  lat?: number;
  lng?: number;
  /** Proof Lab fixture: this user exists only to fire the concurrency demo. */
  lab?: boolean;
  sample?: boolean;
}

/**
 * Self-registration (sign up > email code > admin approval).
 *
 * Admin is never a registration role: nobody can sign themselves up as admin.
 */
export type RegistrationRole = 'volunteer' | 'shelter' | 'centre';
export const REGISTRATION_ROLES: readonly RegistrationRole[] = [
  'volunteer',
  'shelter',
  'centre',
] as const;

/**
 * Stored, unlike a request's status: it records an admin's DECISION, which
 * nothing else can derive.
 */
export type RegistrationStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

export interface Registration {
  /** The identity provider's user id (Cognito `sub`). Opaque. */
  userId: string;
  /**
   * The name the identity provider knows the account by (Cognito username),
   * from the verified token. Needed to grant the role on approval.
   */
  loginName: string;
  /** From the verified token, never the body. */
  email: string;
  role: RegistrationRole;
  /** The person's own name. */
  name: string;
  phone: string;
  /** Locality, e.g. "Okhla". For a shelter it drives the cold factor. */
  area: string;
  lat: number;
  lng: number;
  /** Centre and shelter only. */
  orgName?: string;
  address?: string;
  status: RegistrationStatus;
  createdAt: string;
  updatedAt: string;
  decidedAt?: string;
  /** The admin who decided. */
  decidedBy?: string;
  rejectReason?: string;
  /** Set on approval for a centre or shelter: the org this user now acts for. */
  orgId?: string;
}

export interface CatalogItem {
  itemId: string;
  nameEn: string;
  nameHi: string;
  /**
   * Names in further languages, keyed by two-letter code (bn, mr, te, ta, gu).
   * Optional: a missing language falls back to English on the client.
   */
  names?: Record<string, string>;
}

export interface Stock {
  centreId: string;
  itemId: string;
  available: number;
  reserved: number;
  lab?: boolean;
}

export interface Request {
  reqId: string;
  shelterId: string;
  itemId: string;
  qtyNeeded: number;
  /** qtyNeeded minus the qty held by active claims. Maintained transactionally. */
  remaining: number;
  confirmedQty: number;
  urgency: Urgency;
  peopleCount: number;
  note?: string;
  createdAt: string;
  cancelledAt?: string;
  shortageAlertedAt?: string;
  lab?: boolean;
  sample?: boolean;
}

export interface Claim {
  claimId: string;
  requestId: string;
  centreId: string;
  itemId: string;
  qty: number;
  /** Units removed by reconciliation. qty is the live amount. */
  trimmedQty: number;
  volunteerId: string;
  status: ClaimStatus;
  createdAt: string;
  expiresAt: string;
  proofKey?: string;
  deliveredAt?: string;
  /** Set when the shelter confirms receipt. Absent on claims confirmed before it existed. */
  confirmedAt?: string;
  lab?: boolean;
}

export interface LedgerRow {
  ledgerId: string;
  centreId: string;
  itemId: string;
  deltaAvailable: number;
  deltaReserved: number;
  reason: LedgerReason;
  /** The claim id, request id or donation id this movement belongs to. */
  refId: string;
  ts: string;
  sample?: boolean;
}

export interface Notification {
  notifId: string;
  userId: string;
  message: string;
  kind: string;
  read: boolean;
  ts: string;
}

export interface ActivityEntry {
  activityId: string;
  text: string;
  type: ActivityType;
  ts: string;
  /** DynamoDB TTL, epoch seconds. */
  ttl: number;
  lab?: boolean;
}

export interface AreaWeather {
  area: string;
  /** 0-20, feeds the `cold` factor of the match score (AGENTS.md rule 5). */
  coldBoost: number;
  reason: string;
  tempC?: number;
  updatedAt: string;
}

export interface Stats {
  conflictsPrevented: number;
  itemsDelivered: number;
}

/** One row of the "Why this match" breakdown (AGENTS.md rule 5). */
export interface ScoreFactor {
  factor: 'urgency' | 'cold' | 'distance' | 'waiting';
  points: number;
  max: number;
  reason: string;
}
