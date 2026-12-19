/**
 * The only place the frontend learns where the API lives (AGENTS.md rule 6).
 *
 * No hardcoded localhost: VITE_API_URL is set per environment. Every response
 * type lives in ./types.ts and was read off the route that sends it.
 *
 * One rule runs through this file: the server's answer is the answer. Nothing
 * here invents a success, retries a write that the server definitively refused,
 * or turns a 409 into something softer than it is.
 */

import type {
  ActivityResponse,
  AdminDeliveriesResponse,
  AdminStockResponse,
  CatalogResponse,
  AdvanceClaimResponse,
  ClaimStatus,
  ClaimsResponse,
  ConflictBody,
  CreateClaimResponse,
  DemoLoginResponse,
  HealthResponse,
  LedgerResponse,
  LocalCodeResponse,
  LocalLoginResponse,
  MarkReadResponse,
  MyRegistrationResponse,
  RegistrationInput,
  RegistrationResponse,
  RegistrationsResponse,
  RegistrationStatus,
  NotificationsResponse,
  OrgsResponse,
  ProofDownloadResponse,
  ProofUrlResponse,
  PublicStats,
  ReconcileResponse,
  RequestResponse,
  RequestsResponse,
  StockResponse,
  Task,
  TasksResponse,
  Urgency,
  LabBurstResponse,
  LabResetResponse,
  LabStateResponse,
  ResetDemoResponse,
  VerifyOrgResponse,
  WeatherOverrideResponse,
} from './types.js';

export const API_URL: string = (import.meta.env.VITE_API_URL as string | undefined) ?? '';

/**
 * An error the API told us about, with the parts the UI needs to react:
 * `status` for the shape of the response, `code` for which business rule
 * fired, and `body` for extras like `nextBest` on a lost race.
 */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status?: number,
    readonly code?: string,
    readonly body?: Record<string, unknown>,
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = 'ApiError';
  }

  /** A lost race, as opposed to a validation error or a server fault. */
  get isConflict(): boolean {
    return this.status === 409;
  }

  get isUnauthenticated(): boolean {
    return this.status === 401;
  }

  /** The board recomputed without the bundle that was just lost. */
  get nextBest(): Task | null {
    const candidate = (this.body as ConflictBody | undefined)?.nextBest;
    return candidate ?? null;
  }
}

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT';
  body?: unknown;
  token?: string | undefined;
  signal?: AbortSignal;
  /** Appended as a query string; undefined values are left out. */
  query?: Record<string, string | number | boolean | undefined>;
  /** Injected in tests; the app always uses the real one. */
  fetchImpl?: typeof fetch;
}

function buildUrl(path: string, query?: RequestOptions['query']): string {
  if (!API_URL) {
    throw new ApiError('VITE_API_URL is not set. Copy .env.example to .env and restart Vite.');
  }
  const entries = Object.entries(query ?? {}).filter(([, v]) => v !== undefined);
  if (entries.length === 0) return `${API_URL}${path}`;
  const search = new URLSearchParams(entries.map(([k, v]) => [k, String(v)]));
  return `${API_URL}${path}?${search.toString()}`;
}

/** One fetch, one error type. Everything else in this file goes through it. */
export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = 'GET', body, token, signal, query, fetchImpl = fetch } = options;
  const url = buildUrl(path, query);

  const headers: Record<string, string> = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;

  let res: Response;
  try {
    res = await fetchImpl(url, {
      method,
      headers,
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      ...(signal ? { signal } : {}),
    });
  } catch (cause) {
    // An aborted request is the caller changing its mind, not a failure.
    if (cause instanceof DOMException && cause.name === 'AbortError') throw cause;
    throw new ApiError(
      `Could not reach the API at ${API_URL}. Is the backend running?`,
      undefined,
      'NETWORK',
      undefined,
      { cause },
    );
  }

  if (res.status === 204) return undefined as T;

  const text = await res.text();
  let parsed: unknown;
  try {
    parsed = text ? JSON.parse(text) : undefined;
  } catch {
    parsed = undefined;
  }

  if (!res.ok) {
    const bodyObject =
      parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : undefined;
    const code = typeof bodyObject?.error === 'string' ? bodyObject.error : undefined;
    const message =
      typeof bodyObject?.message === 'string'
        ? bodyObject.message
        : `Request to ${path} failed (${res.status}).`;
    throw new ApiError(message, res.status, code, bodyObject);
  }

  return parsed as T;
}

/** GET with a query string, since several reads take one. */
function apiGet<T>(
  path: string,
  query?: RequestOptions['query'],
  options: RequestOptions = {},
): Promise<T> {
  return apiRequest<T>(path, { ...options, method: 'GET', query });
}

/* ------------------------------------------------------------------ auth */

export function demoLogin(
  userId: string,
  options: RequestOptions = {},
): Promise<DemoLoginResponse> {
  return apiRequest<DemoLoginResponse>('/auth/demo-login', {
    ...options,
    method: 'POST',
    body: { userId },
  });
}

export function getMe(token: string, options: RequestOptions = {}) {
  return apiRequest<{ userId: string; role: string; orgId?: string; name?: string }>('/auth/me', {
    ...options,
    token,
  });
}

/* --------------------------------------- local accounts (APP_ENV=local only) */

export function localSignUp(
  input: { email: string; password: string; name: string },
  options: RequestOptions = {},
): Promise<LocalCodeResponse> {
  return apiRequest<LocalCodeResponse>('/auth/local/signup', {
    ...options,
    method: 'POST',
    body: input,
  });
}

export function localResendCode(email: string, options: RequestOptions = {}) {
  return apiRequest<LocalCodeResponse>('/auth/local/resend', {
    ...options,
    method: 'POST',
    body: { email },
  });
}

export function localConfirm(email: string, code: string, options: RequestOptions = {}) {
  return apiRequest<{ confirmed: boolean }>('/auth/local/confirm', {
    ...options,
    method: 'POST',
    body: { email, code },
  });
}

export function localLogin(email: string, password: string, options: RequestOptions = {}) {
  return apiRequest<LocalLoginResponse>('/auth/local/login', {
    ...options,
    method: 'POST',
    body: { email, password },
  });
}

export function localRefresh(token: string, options: RequestOptions = {}) {
  return apiRequest<LocalLoginResponse>('/auth/local/refresh', {
    ...options,
    method: 'POST',
    body: {},
    token,
  });
}

/* ---------------------------------------------------------- registration */

export function getMyRegistration(
  token: string,
  options: RequestOptions = {},
): Promise<MyRegistrationResponse> {
  return apiRequest<MyRegistrationResponse>('/registrations/me', { ...options, token });
}

export function submitRegistration(
  input: RegistrationInput,
  token: string,
  options: RequestOptions = {},
): Promise<RegistrationResponse> {
  return apiRequest<RegistrationResponse>('/registrations', {
    ...options,
    method: 'POST',
    body: input,
    token,
  });
}

export function listRegistrations(
  status: RegistrationStatus,
  options: RequestOptions = {},
): Promise<RegistrationsResponse> {
  return apiRequest<RegistrationsResponse>('/admin/registrations', {
    ...options,
    query: { status },
  });
}

export function approveRegistration(
  userId: string,
  options: RequestOptions = {},
): Promise<RegistrationResponse> {
  return apiRequest<RegistrationResponse>(
    `/admin/registrations/${encodeURIComponent(userId)}/approve`,
    { ...options, method: 'POST', body: {} },
  );
}

export function rejectRegistration(
  userId: string,
  reason: string | undefined,
  options: RequestOptions = {},
): Promise<RegistrationResponse> {
  return apiRequest<RegistrationResponse>(
    `/admin/registrations/${encodeURIComponent(userId)}/reject`,
    { ...options, method: 'POST', body: reason ? { reason } : {} },
  );
}

export function getHealth(options: RequestOptions = {}): Promise<HealthResponse> {
  return apiRequest<HealthResponse>('/health', options);
}

/* ------------------------------------------------------------ volunteer */

export function getTasks(
  params: { lat?: number; lng?: number; limit?: number } = {},
  options: RequestOptions = {},
): Promise<TasksResponse> {
  return apiGet<TasksResponse>('/tasks', params, options);
}

/**
 * Claim a bundle. `claimId` is the caller's idempotency key (AGENTS.md rule 4):
 * the SAME id must be sent when retrying, or the retry becomes a second claim.
 */
export function createClaim(
  input: { claimId: string; requestId: string; centreId: string; qty: number },
  options: RequestOptions = {},
): Promise<CreateClaimResponse> {
  return apiRequest<CreateClaimResponse>('/claims', { ...options, method: 'POST', body: input });
}

export function getClaims(options: RequestOptions = {}): Promise<ClaimsResponse> {
  return apiRequest<ClaimsResponse>('/claims', options);
}

export function advanceClaim(
  claimId: string,
  input: { status: ClaimStatus; proofKey?: string },
  options: RequestOptions = {},
): Promise<AdvanceClaimResponse> {
  return apiRequest<AdvanceClaimResponse>(`/claims/${encodeURIComponent(claimId)}/status`, {
    ...options,
    method: 'PATCH',
    body: input,
  });
}

export function getProofUrl(
  claimId: string,
  options: RequestOptions = {},
): Promise<ProofDownloadResponse> {
  return apiRequest<ProofDownloadResponse>(
    `/claims/${encodeURIComponent(claimId)}/proof-url`,
    options,
  );
}

/* --------------------------------------------------------------- uploads */

export function createProofUploadUrl(
  input: { claimId: string; contentType: string },
  options: RequestOptions = {},
): Promise<ProofUrlResponse> {
  return apiRequest<ProofUrlResponse>('/uploads/proof-url', {
    ...options,
    method: 'POST',
    body: input,
  });
}

/**
 * PUT the photo straight at storage, exactly as it will go to S3 in the AWS
 * phase: the signed URL carries its own authorisation, so no bearer token.
 */
export async function uploadProofPhoto(
  target: { url: string; contentType: string },
  file: Blob,
  fetchImpl: typeof fetch = fetch,
): Promise<void> {
  let res: Response;
  try {
    res = await fetchImpl(target.url, {
      method: 'PUT',
      headers: { 'Content-Type': target.contentType },
      body: file,
    });
  } catch (cause) {
    throw new ApiError('The photo could not be uploaded.', undefined, 'NETWORK', undefined, {
      cause,
    });
  }
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    let code: string | undefined;
    try {
      const parsed = JSON.parse(text) as { error?: string; message?: string };
      code = parsed.error;
      if (parsed.message) {
        throw new ApiError(parsed.message, res.status, code);
      }
    } catch (err) {
      if (err instanceof ApiError) throw err;
    }
    throw new ApiError(`The photo was rejected (${res.status}).`, res.status, code);
  }
}

/* --------------------------------------------------------------- shelter */

export function getRequests(options: RequestOptions = {}): Promise<RequestsResponse> {
  return apiRequest<RequestsResponse>('/requests', options);
}

export function createRequest(
  input: {
    itemId: string;
    qtyNeeded: number;
    urgency: Urgency;
    peopleCount: number;
    note?: string;
  },
  options: RequestOptions = {},
): Promise<RequestResponse> {
  return apiRequest<RequestResponse>('/requests', { ...options, method: 'POST', body: input });
}

export function editRequest(
  reqId: string,
  input: { qtyNeeded?: number; urgency?: Urgency; peopleCount?: number; note?: string },
  options: RequestOptions = {},
): Promise<ReconcileResponse> {
  return apiRequest<ReconcileResponse>(`/requests/${encodeURIComponent(reqId)}`, {
    ...options,
    method: 'PATCH',
    body: input,
  });
}

export function cancelRequest(
  reqId: string,
  options: RequestOptions = {},
): Promise<ReconcileResponse> {
  return apiRequest<ReconcileResponse>(`/requests/${encodeURIComponent(reqId)}/cancel`, {
    ...options,
    method: 'POST',
  });
}

/* ---------------------------------------------------------------- centre */

export function getStock(
  params: { centreId?: string } = {},
  options: RequestOptions = {},
): Promise<StockResponse> {
  return apiGet<StockResponse>('/centre/stock', params, options);
}

export function updateStock(
  input: { itemId: string; delta?: number; setTo?: number; centreId?: string },
  options: RequestOptions = {},
): Promise<StockResponse> {
  return apiRequest<StockResponse>('/centre/stock', { ...options, method: 'POST', body: input });
}

/** The route accepts centreId and limit; it does not filter by item. */
export function getLedger(
  params: { centreId?: string; limit?: number } = {},
  options: RequestOptions = {},
): Promise<LedgerResponse> {
  return apiGet<LedgerResponse>('/centre/ledger', params, options);
}

/* --------------------------------------------------- notifications, stats */

export function getNotifications(
  params: { limit?: number; unread?: boolean } = {},
  options: RequestOptions = {},
): Promise<NotificationsResponse> {
  return apiGet<NotificationsResponse>(
    '/notifications',
    { limit: params.limit, unread: params.unread ? 'true' : undefined },
    options,
  );
}

export function markNotificationsRead(
  ids: string[] | undefined,
  options: RequestOptions = {},
): Promise<MarkReadResponse> {
  return apiRequest<MarkReadResponse>('/notifications/read', {
    ...options,
    method: 'POST',
    body: ids ? { ids } : {},
  });
}

export function getStats(options: RequestOptions = {}): Promise<PublicStats> {
  return apiRequest<PublicStats>('/stats', options);
}

export function getActivity(
  params: { limit?: number } = {},
  options: RequestOptions = {},
): Promise<ActivityResponse> {
  return apiGet<ActivityResponse>('/activity', params, options);
}

/* --------------------------------------------------------- proof lab ---- */

/**
 * Put the Proof Lab back to 10 blankets and an open request.
 *
 * Narrow on purpose: unlike resetDemo it leaves every real centre, request
 * and delivery untouched, so it is safe to press between takes. Open to a
 * volunteer as well as an admin.
 */
export function resetLab(options: RequestOptions = {}): Promise<LabResetResponse> {
  return apiRequest<LabResetResponse>('/lab/reset', { ...options, method: 'POST' });
}

/**
 * The server-side burst (Phase 9: the Proof Lab default on AWS). One request;
 * the API starts the 20 lab claims together in one process, as the lab
 * volunteer, and reports each one's outcome. Admin and volunteer.
 */
export function runLabBurstOnServer(options: RequestOptions = {}): Promise<LabBurstResponse> {
  return apiRequest<LabBurstResponse>('/admin/lab/burst', { ...options, method: 'POST' });
}

/** What the lab holds now. Reports the lab fixtures only, never a real centre. */
export function getLabState(options: RequestOptions = {}): Promise<LabStateResponse> {
  return apiRequest<LabStateResponse>('/lab/state', options);
}

/* ------------------------------------------------------------- admin ---- */

export function getAdminStock(options: RequestOptions = {}): Promise<AdminStockResponse> {
  return apiRequest<AdminStockResponse>('/admin/stock', options);
}

export function getAdminDeliveries(options: RequestOptions = {}): Promise<AdminDeliveriesResponse> {
  return apiRequest<AdminDeliveriesResponse>('/admin/deliveries', options);
}

export function resetDemo(options: RequestOptions = {}): Promise<ResetDemoResponse> {
  return apiRequest<ResetDemoResponse>('/admin/reset-demo', { ...options, method: 'POST' });
}

export function verifyOrg(
  orgId: string,
  verified: boolean,
  options: RequestOptions = {},
): Promise<VerifyOrgResponse> {
  return apiRequest<VerifyOrgResponse>(`/orgs/${encodeURIComponent(orgId)}/verify`, {
    ...options,
    method: 'PATCH',
    body: { verified },
  });
}

export function setWeatherOverride(
  area: string,
  tempC: number,
  options: RequestOptions = {},
): Promise<WeatherOverrideResponse> {
  return apiRequest<WeatherOverrideResponse>('/admin/weather/override', {
    ...options,
    method: 'POST',
    body: { area, tempC },
  });
}

export function getCatalog(options: RequestOptions = {}): Promise<CatalogResponse> {
  return apiGet<CatalogResponse>('/catalog', {}, options);
}

export function getOrgs(
  params: { type?: 'centre' | 'shelter' } = {},
  options: RequestOptions = {},
): Promise<OrgsResponse> {
  return apiGet<OrgsResponse>('/orgs', params, options);
}
