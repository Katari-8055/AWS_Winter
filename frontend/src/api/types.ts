/**
 * The API's response shapes, mirrored from backend/src/http/routes.
 *
 * Hand-written rather than generated: the backend is the source of truth
 * (AGENTS.md rule 1) and these types are a claim about what it returns, so
 * every one of them was read off the route that sends it, not guessed.
 */

export type Role = 'volunteer' | 'shelter' | 'centre' | 'admin';

export type Urgency = 'CRITICAL' | 'HIGH' | 'NORMAL' | 'LOW';

export type ClaimStatus =
  'CLAIMED' | 'PICKED_UP' | 'IN_TRANSIT' | 'DELIVERED' | 'CONFIRMED' | 'EXPIRED' | 'TRIMMED';

/** Derived by the server on every read; never stored (AGENTS.md rule 8). */
export type RequestStatus = 'Open' | 'Partially covered' | 'Covered' | 'Completed' | 'Cancelled';

export type ScoreFactorName = 'urgency' | 'cold' | 'distance' | 'waiting';

export interface ScoreFactor {
  factor: ScoreFactorName;
  points: number;
  max: number;
  reason: string;
}

export interface Task {
  requestId: string;
  centreId: string;
  shelterId: string;
  shelterName: string;
  centreName: string;
  itemId: string;
  itemNameEn: string;
  itemNameHi: string;
  /** Further languages (bn, mr, te, ta, gu), when the catalogue has them. */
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

export interface Claim {
  claimId: string;
  requestId: string;
  centreId: string;
  itemId: string;
  qty: number;
  trimmedQty: number;
  volunteerId: string;
  status: ClaimStatus;
  createdAt: string;
  expiresAt: string;
  pickedUpAt?: string;
  inTransitAt?: string;
  deliveredAt?: string;
  confirmedAt?: string;
  proofKey?: string;
  lab?: boolean;
}

export interface ShelterRequest {
  reqId: string;
  shelterId: string;
  itemId: string;
  qtyNeeded: number;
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
  /** Added by the route, derived from the fields above. */
  status: RequestStatus;
}

export interface Stock {
  centreId: string;
  itemId: string;
  available: number;
  reserved: number;
  lab?: boolean;
}

export type LedgerReason =
  'DONATION' | 'CLAIMED' | 'PICKUP' | 'EXPIRY' | 'TRIM' | 'TRIM_AFTER_PICKUP' | 'ADJUSTMENT';

export interface LedgerRow {
  ledgerId: string;
  centreId: string;
  itemId: string;
  deltaAvailable: number;
  deltaReserved: number;
  reason: LedgerReason;
  refId: string;
  ts: string;
  /**
   * The server's own running total, computed on read (never stored).
   * Careful: it walks every row for the CENTRE without grouping by item, so on
   * a mixed-item ledger it is a cross-item figure. The UI computes its own
   * per-item balance from the deltas instead; see lib/ledger.ts.
   */
  runningAvailable?: number;
}

export type NotificationKind =
  | 'CLAIM'
  | 'TRIM'
  | 'EXPIRY'
  | 'DELIVERY'
  | 'SHORTAGE'
  | 'SYSTEM'
  | 'REGISTRATION';

export interface AppNotification {
  notifId: string;
  userId: string;
  message: string;
  kind: NotificationKind;
  read: boolean;
  ts: string;
}

/**
 * Every type backend/src/core/types.ts emits. CONFIRM, EXPIRY and TRIM were
 * missing here until a component switched on the value and fell over one.
 */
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

export interface ActivityRow {
  activityId: string;
  text: string;
  type: ActivityType;
  ts: string;
  lab?: boolean;
}

export interface PublicStats {
  itemsDelivered: number;
  conflictsPrevented: number;
  openCritical: number;
  peopleHelped: number;
  openRequests: number;
  weatherMode: 'live' | 'mock';
  generatedAt: string;
  sampleData: boolean;
}

export interface Org {
  orgId: string;
  type: 'centre' | 'shelter';
  name: string;
  area: string;
  lat: number;
  lng: number;
  verified?: boolean;
  lab?: boolean;
}

export interface DemoUser {
  userId: string;
  role: Role;
  name: string;
  orgId: string | null;
  lat: number | null;
  lng: number | null;
}

export interface Principal {
  userId: string;
  role: Role;
  orgId?: string;
  name?: string;
}

/* ------------------------------------------------------------ responses */

export interface TasksResponse {
  tasks: Task[];
  count: number;
  sampleData: boolean;
}
export interface ClaimsResponse {
  claims: Claim[];
  scope: Role;
  sampleData: boolean;
}
export interface CreateClaimResponse {
  claim: Claim;
  /** True when the same claimId was sent twice: a success, not an error. */
  replay: boolean;
}
export interface AdvanceClaimResponse {
  claim: Claim;
  request: ShelterRequest;
  replay: boolean;
}
export interface RequestsResponse {
  requests: ShelterRequest[];
  scope: 'own' | 'all' | 'public';
  sampleData: boolean;
}
export interface RequestResponse {
  request: ShelterRequest;
}
/** What one trim did, for the "15 blankets returned to stock" toast. */
export interface TrimOutcome {
  claimId: string;
  volunteerId: string;
  trimmed: number;
  fromStatus: ClaimStatus;
  toStatus: ClaimStatus;
  qtyAfter: number;
  returnedToAvailable: number;
}

export interface ReconcileResponse {
  request: ShelterRequest;
  trims: TrimOutcome[];
  /** True when the request was already cancelled and nothing needed doing. */
  noop: boolean;
}
export interface StockResponse {
  centreId: string;
  stock: Stock[];
  sampleData: boolean;
}
export interface LedgerResponse {
  centreId: string;
  ledger: LedgerRow[];
  sampleData: boolean;
}
export interface NotificationsResponse {
  notifications: AppNotification[];
  unreadCount: number;
  sampleData: boolean;
}
export interface MarkReadResponse {
  marked: number;
  unreadCount: number;
}
export interface ActivityResponse {
  activity: ActivityRow[];
  sampleData: boolean;
}
export interface OrgsResponse {
  orgs: Org[];
  sampleData: boolean;
}
/** GET /catalog - the authority for item names in both languages. */
export interface CatalogItem {
  itemId: string;
  nameEn: string;
  nameHi: string;
  /** Further languages (bn, mr, te, ta, gu), when the catalogue has them. */
  names?: Record<string, string>;
}
export interface CatalogResponse {
  items: CatalogItem[];
  sampleData: boolean;
}
/** GET /lab/state */
export interface LabStateResponse {
  centreId: string;
  stock: Stock[];
  request: ShelterRequest | null;
  lab: boolean;
  sampleData: boolean;
}

/**
 * POST /admin/lab/burst (Phase 8; admin and volunteer since Phase 9). The 20
 * lab claims, started together inside ONE API process (one Lambda on AWS),
 * each settled by its own DynamoDB transaction through the unchanged claim code.
 */
export interface LabBurstResponse {
  attempts: {
    index: number;
    claimId: string;
    outcome: 'success' | 'conflict' | 'error';
    /** The domain code of a refusal (INSUFFICIENT_STOCK, ...). */
    code?: string;
    message: string;
    ms: number;
  }[];
  successes: number;
  conflicts: number;
  errors: number;
  totalMs: number;
  lab: boolean;
  sampleData: boolean;
}

/** POST /lab/reset */
export interface LabResetResponse {
  claimsCleared: number;
  stockRestored: { itemId: string; available: number; reserved: number }[];
  at: string;
  lab: boolean;
  sampleData: boolean;
}

/** PATCH /orgs/:id/verify */
export interface VerifyOrgResponse {
  org: Org;
}

/** The AREA row the weather job maintains. */
export interface AreaWeather {
  area: string;
  coldBoost: number;
  reason: string;
  tempC: number;
  updatedAt?: string;
}

/** POST /admin/weather/override. The area row is nested under `area`. */
export interface WeatherOverrideResponse {
  area: AreaWeather;
  applied: boolean;
  /** When the stored override stops holding (Phase 8, S6). */
  expiresAt?: string;
  note?: string;
}

/** POST /admin/reset-demo */
/* ------------------------------------------- admin read views ---- */

/** GET /admin/stock: one item's figures, at a centre or across all of them. */
export interface ItemStock {
  itemId: string;
  available: number;
  reserved: number;
}

export interface CentreStock {
  centreId: string;
  name: string;
  area: string;
  verified: boolean;
  items: ItemStock[];
  available: number;
  reserved: number;
}

/** Proof Lab stock is excluded by the server. */
export interface AdminStockResponse {
  centres: CentreStock[];
  byItem: ItemStock[];
  available: number;
  reserved: number;
  sampleData: true;
}

/** GET /admin/deliveries: one claim, joined to its centre, shelter and volunteer. */
export interface DeliveryRow {
  claimId: string;
  requestId: string;
  itemId: string;
  /** For a TRIMMED claim, the quantity that was handed back. */
  qty: number;
  status: ClaimStatus;
  urgency: Urgency;
  centreId: string;
  centreName: string;
  shelterId: string;
  shelterName: string;
  volunteerId: string;
  volunteerName: string;
  claimedAt: string;
  deliveredAt?: string;
  /** Absent on claims confirmed before the server began recording it. */
  confirmedAt?: string;
  hasProof: boolean;
}

/** Newest movement first. Proof Lab claims are excluded by the server. */
export interface AdminDeliveriesResponse {
  deliveries: DeliveryRow[];
  sampleData: true;
}

export interface ResetDemoResponse {
  reset: boolean;
  rows: number;
  byEntity: Record<string, number>;
  includesLabData: boolean;
  at: string;
}

export interface DemoLoginResponse {
  token: string;
  user: DemoUser;
  sampleData: boolean;
}
export interface ProofUrlResponse {
  url: string;
  key: string;
  expiresAt: string;
  contentType: string;
  method: 'PUT';
}
export interface ProofDownloadResponse {
  url: string;
  key: string;
  claimId: string;
}
export interface HealthResponse {
  ok: boolean;
  env: string;
  time: string;
}

/**
 * What a lost race sends back (AGENTS.md: the 409 screen is a designed
 * feature). `nextBest` is the board recomputed with this pairing excluded.
 */
export interface ConflictBody {
  error: string;
  message: string;
  nextBest?: Task | null;
}

/* -------------------------------------------------------- self-registration */

/** Admin is never a sign-up role. */
export type RegistrationRole = 'volunteer' | 'shelter' | 'centre';
export type RegistrationStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

/** What the sign-up form sends (POST /registrations). Identity comes from the token. */
export interface RegistrationInput {
  role: RegistrationRole;
  name: string;
  phone: string;
  area: string;
  lat: number;
  lng: number;
  /** Centre and shelter only. */
  orgName?: string;
  address?: string;
}

export interface Registration extends RegistrationInput {
  userId: string;
  loginName: string;
  email: string;
  status: RegistrationStatus;
  createdAt: string;
  updatedAt: string;
  decidedAt?: string;
  decidedBy?: string;
  rejectReason?: string;
  orgId?: string;
}

export interface MyRegistrationResponse {
  registration: Registration | null;
  role: Role | null;
  email: string | null;
}

export interface RegistrationResponse {
  registration: Registration;
}

export interface RegistrationsResponse {
  registrations: Registration[];
  status: RegistrationStatus;
}

/** Local only: what /auth/local/signup and /resend answer (the code is shown on screen). */
export interface LocalCodeResponse {
  email: string;
  devCode?: string;
}

/** Local only: /auth/local/login and /refresh. `role` is null until approved. */
export interface LocalLoginResponse {
  token: string;
  user: {
    userId: string;
    role: Role | null;
    name: string;
    orgId: string | null;
    lat: number | null;
    lng: number | null;
  };
  approved: boolean;
}
