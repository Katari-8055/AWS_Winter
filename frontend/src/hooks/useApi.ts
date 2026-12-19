/**
 * Every read and write the UI performs, as hooks.
 *
 * Two house rules live here rather than in the screens:
 *  - the token comes from AuthContext, so no screen handles it;
 *  - a 401 anywhere clears the session, so an expired demo token sends the user
 *    back to the sign-in page instead of leaving them on a screen of errors.
 */

import {
  useMutation,
  useQuery,
  useQueryClient,
  type UseMutationResult,
  type UseQueryResult,
} from '@tanstack/react-query';
import { useEffect } from 'react';
import * as api from '../api/client.js';
import { ApiError } from '../api/client.js';
import type {
  ActivityResponse,
  AdminDeliveriesResponse,
  AdminStockResponse,
  CatalogResponse,
  ClaimStatus,
  ClaimsResponse,
  LedgerResponse,
  MyRegistrationResponse,
  NotificationsResponse,
  RegistrationResponse,
  RegistrationsResponse,
  RegistrationStatus,
  OrgsResponse,
  PublicStats,
  RequestsResponse,
  StockResponse,
  TasksResponse,
  Urgency,
  LabResetResponse,
  ResetDemoResponse,
  VerifyOrgResponse,
  WeatherOverrideResponse,
} from '../api/types.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { usePollingOptions } from './usePageVisible.js';

/** Query keys in one place, so an invalidation cannot miss a screen. */
export const qk = {
  tasks: (lat?: number, lng?: number) => ['tasks', lat ?? null, lng ?? null] as const,
  claims: () => ['claims'] as const,
  requests: () => ['requests'] as const,
  stock: (centreId?: string) => ['stock', centreId ?? 'own'] as const,
  ledger: (centreId?: string) => ['ledger', centreId ?? 'own'] as const,
  notifications: () => ['notifications'] as const,
  stats: () => ['stats'] as const,
  activity: () => ['activity'] as const,
  orgs: () => ['orgs'] as const,
  catalog: () => ['catalog'] as const,
  proof: (claimId: string) => ['proof', claimId] as const,
  adminStock: () => ['stock', 'admin-all'] as const,
  adminDeliveries: () => ['claims', 'admin-deliveries'] as const,
  myRegistration: () => ['registration', 'me'] as const,
  registrations: (status: RegistrationStatus) => ['registrations', status] as const,
};

/** Signs the user out when the API stops accepting their token. */
function useSignOutOn401(error: unknown): void {
  const { onUnauthenticated } = useAuth();
  const expired = error instanceof ApiError && error.isUnauthenticated;

  useEffect(() => {
    if (expired) onUnauthenticated();
  }, [expired, onUnauthenticated]);
}

/* ------------------------------------------------------------- reads */

export function useTasks(location?: { lat: number; lng: number }): UseQueryResult<TasksResponse> {
  const token = useAuth().session?.token;
  const polling = usePollingOptions(Boolean(token));

  const query = useQuery({
    queryKey: qk.tasks(location?.lat, location?.lng),
    queryFn: () =>
      api.getTasks(location ? { lat: location.lat, lng: location.lng } : {}, { token }),
    enabled: Boolean(token),
    ...polling,
  });

  useSignOutOn401(query.error);
  return query;
}

export function useClaims(): UseQueryResult<ClaimsResponse> {
  const token = useAuth().session?.token;
  const polling = usePollingOptions(Boolean(token));

  const query = useQuery({
    queryKey: qk.claims(),
    queryFn: () => api.getClaims({ token }),
    enabled: Boolean(token),
    ...polling,
  });

  useSignOutOn401(query.error);
  return query;
}

export function useRequests(): UseQueryResult<RequestsResponse> {
  const token = useAuth().session?.token;
  const polling = usePollingOptions(Boolean(token));

  const query = useQuery({
    queryKey: qk.requests(),
    queryFn: () => api.getRequests({ token }),
    enabled: Boolean(token),
    ...polling,
  });

  useSignOutOn401(query.error);
  return query;
}

export function useStock(centreId?: string): UseQueryResult<StockResponse> {
  const token = useAuth().session?.token;
  const polling = usePollingOptions(Boolean(token));

  const query = useQuery({
    queryKey: qk.stock(centreId),
    queryFn: () => api.getStock(centreId ? { centreId } : {}, { token }),
    enabled: Boolean(token),
    ...polling,
  });

  useSignOutOn401(query.error);
  return query;
}

export function useLedger(params: { centreId?: string; limit?: number } = {}) {
  const token = useAuth().session?.token;

  const query = useQuery<LedgerResponse>({
    queryKey: qk.ledger(params.centreId),
    queryFn: () => api.getLedger(params, { token }),
    enabled: Boolean(token),
  });

  useSignOutOn401(query.error);
  return query;
}

export function useNotifications(): UseQueryResult<NotificationsResponse> {
  const token = useAuth().session?.token;
  const polling = usePollingOptions(Boolean(token));

  const query = useQuery({
    queryKey: qk.notifications(),
    queryFn: () => api.getNotifications({ limit: 30 }, { token }),
    enabled: Boolean(token),
    ...polling,
  });

  useSignOutOn401(query.error);
  return query;
}

export function useStats(): UseQueryResult<PublicStats> {
  const token = useAuth().session?.token;
  const polling = usePollingOptions(Boolean(token));

  const query = useQuery({
    queryKey: qk.stats(),
    queryFn: () => api.getStats({ token }),
    enabled: Boolean(token),
    ...polling,
  });

  useSignOutOn401(query.error);
  return query;
}

export function useActivity(limit = 20): UseQueryResult<ActivityResponse> {
  const token = useAuth().session?.token;
  const polling = usePollingOptions(Boolean(token));

  const query = useQuery({
    queryKey: qk.activity(),
    queryFn: () => api.getActivity({ limit }, { token }),
    enabled: Boolean(token),
    ...polling,
  });

  useSignOutOn401(query.error);
  return query;
}

/**
 * Every centre's stock and the network total (admin only). The key sits under
 * ['stock'] so a write that invalidates stock refreshes this page too.
 */
export function useAdminStock(): UseQueryResult<AdminStockResponse> {
  const token = useAuth().session?.token;
  const polling = usePollingOptions(Boolean(token));

  const query = useQuery({
    queryKey: qk.adminStock(),
    queryFn: () => api.getAdminStock({ token }),
    enabled: Boolean(token),
    ...polling,
  });

  useSignOutOn401(query.error);
  return query;
}

/** Every delivery with its from, to, who and when (admin only). */
export function useAdminDeliveries(): UseQueryResult<AdminDeliveriesResponse> {
  const token = useAuth().session?.token;
  const polling = usePollingOptions(Boolean(token));

  const query = useQuery({
    queryKey: qk.adminDeliveries(),
    queryFn: () => api.getAdminDeliveries({ token }),
    enabled: Boolean(token),
    ...polling,
  });

  useSignOutOn401(query.error);
  return query;
}

export function useOrgs(type?: 'centre' | 'shelter'): UseQueryResult<OrgsResponse> {
  const token = useAuth().session?.token;

  const query = useQuery({
    queryKey: qk.orgs(),
    queryFn: () => api.getOrgs(type ? { type } : {}, { token }),
    enabled: Boolean(token),
  });

  useSignOutOn401(query.error);
  return query;
}

/**
 * The item catalogue. Both names come from the server (AGENTS.md: item names
 * come from the catalog), so the Hindi list is not duplicated in the client.
 * Items change about once a year, so this is cached hard and never polled.
 */
export function useCatalog(): UseQueryResult<CatalogResponse> {
  const token = useAuth().session?.token;

  const query = useQuery({
    queryKey: qk.catalog(),
    queryFn: () => api.getCatalog({ token }),
    enabled: Boolean(token),
    staleTime: 60 * 60 * 1000,
    gcTime: 24 * 60 * 60 * 1000,
  });

  useSignOutOn401(query.error);
  return query;
}

/* ------------------------------------------------------------ writes */

/**
 * Everything a successful claim or transition can change, invalidated together.
 * Stock, the board, the request and the claim list all move as one, so a
 * partial refresh would show a judge an inconsistent screen.
 */
function useInvalidateAfterWrite(): () => Promise<void> {
  const client = useQueryClient();

  /*
   * refetchType 'all' rather than the default 'active'.
   *
   * A pickup is confirmed on the Pickups page, but it changes the numbers on
   * the Stock page, whose query is not mounted at that moment. Left to the
   * default, that query is only marked stale, so walking to Stock shows the
   * pre-pickup figures for a beat before they correct themselves - and stock
   * figures are exactly what someone looks at to decide whether this app can
   * be trusted with them.
   */
  return async () => {
    await Promise.all(
      [
        ['tasks'],
        qk.claims(),
        qk.requests(),
        ['stock'],
        ['ledger'],
        qk.stats(),
        qk.activity(),
        qk.notifications(),
        /*
         * Orgs change rarely, but verifying one changes a badge that appears
         * on the board, the map, the shortages table and two detail screens.
         * Leaving it out meant a verify returned 200 and the UI never moved.
         */
        qk.orgs(),
      ].map((queryKey) => client.invalidateQueries({ queryKey, refetchType: 'all' })),
    );
  };
}

export interface ClaimInput {
  claimId: string;
  requestId: string;
  centreId: string;
  qty: number;
}

export function useCreateClaim() {
  const token = useAuth().session?.token;
  const invalidate = useInvalidateAfterWrite();

  return useMutation({
    mutationFn: (input: ClaimInput) => api.createClaim(input, { token }),
    onSuccess: () => invalidate(),
  });
}

export function useAdvanceClaim(): UseMutationResult<
  Awaited<ReturnType<typeof api.advanceClaim>>,
  Error,
  { claimId: string; status: ClaimStatus; proofKey?: string }
> {
  const token = useAuth().session?.token;
  const invalidate = useInvalidateAfterWrite();

  return useMutation({
    mutationFn: ({ claimId, status, proofKey }) =>
      api.advanceClaim(claimId, { status, ...(proofKey ? { proofKey } : {}) }, { token }),
    onSuccess: () => invalidate(),
  });
}

export function useCreateRequest() {
  const token = useAuth().session?.token;
  const invalidate = useInvalidateAfterWrite();

  return useMutation({
    mutationFn: (input: {
      itemId: string;
      qtyNeeded: number;
      urgency: Urgency;
      peopleCount: number;
      note?: string;
    }) => api.createRequest(input, { token }),
    onSuccess: () => invalidate(),
  });
}

export function useEditRequest() {
  const token = useAuth().session?.token;
  const invalidate = useInvalidateAfterWrite();

  return useMutation({
    mutationFn: ({
      reqId,
      ...input
    }: {
      reqId: string;
      qtyNeeded?: number;
      urgency?: Urgency;
      peopleCount?: number;
      note?: string;
    }) => api.editRequest(reqId, input, { token }),
    onSuccess: () => invalidate(),
  });
}

export function useCancelRequest() {
  const token = useAuth().session?.token;
  const invalidate = useInvalidateAfterWrite();

  return useMutation({
    mutationFn: (reqId: string) => api.cancelRequest(reqId, { token }),
    onSuccess: () => invalidate(),
  });
}

export function useUpdateStock() {
  const token = useAuth().session?.token;
  const invalidate = useInvalidateAfterWrite();

  return useMutation({
    mutationFn: (input: { itemId: string; delta?: number; setTo?: number }) =>
      api.updateStock(input, { token }),
    onSuccess: () => invalidate(),
  });
}

export function useMarkNotificationsRead() {
  const token = useAuth().session?.token;
  const client = useQueryClient();

  return useMutation({
    mutationFn: (ids?: string[]) => api.markNotificationsRead(ids, { token }),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: qk.notifications() });
    },
  });
}

/**
 * The proof photo, in the three steps the API requires: ask for a signed URL,
 * PUT the file straight at storage, then hand the key to the DELIVERED
 * transition. If any step fails the claim stays IN_TRANSIT, which is correct -
 * a delivery is not delivered until its proof is in.
 */
export function useUploadProof() {
  const token = useAuth().session?.token;
  const invalidate = useInvalidateAfterWrite();

  return useMutation({
    mutationFn: async ({ claimId, file }: { claimId: string; file: File }) => {
      const target = await api.createProofUploadUrl({ claimId, contentType: file.type }, { token });
      await api.uploadProofPhoto({ url: target.url, contentType: target.contentType }, file);
      return api.advanceClaim(claimId, { status: 'DELIVERED', proofKey: target.key }, { token });
    },
    onSuccess: () => invalidate(),
  });
}

export function useProofUrl(claimId: string | null, enabled: boolean) {
  const token = useAuth().session?.token;

  return useQuery({
    queryKey: qk.proof(claimId ?? 'none'),
    queryFn: () => api.getProofUrl(claimId as string, { token }),
    enabled: Boolean(token) && Boolean(claimId) && enabled,
    // The signed link expires; do not serve a stale one from cache.
    staleTime: 0,
    gcTime: 0,
  });
}

/* ------------------------------------------------------------- admin ---- */

export function useResetLab(): UseMutationResult<LabResetResponse, Error, void> {
  const token = useAuth().session?.token;
  const invalidate = useInvalidateAfterWrite();

  return useMutation({
    mutationFn: () => api.resetLab({ token }),
    onSuccess: () => invalidate(),
  });
}

export function useResetDemo(): UseMutationResult<ResetDemoResponse, Error, void> {
  const token = useAuth().session?.token;
  const invalidate = useInvalidateAfterWrite();

  return useMutation({
    mutationFn: () => api.resetDemo({ token }),
    onSuccess: () => invalidate(),
  });
}

export function useVerifyOrg(): UseMutationResult<
  VerifyOrgResponse,
  Error,
  { orgId: string; verified: boolean }
> {
  const token = useAuth().session?.token;
  const invalidate = useInvalidateAfterWrite();

  return useMutation({
    mutationFn: ({ orgId, verified }: { orgId: string; verified: boolean }) =>
      api.verifyOrg(orgId, verified, { token }),
    onSuccess: () => invalidate(),
  });
}

export function useWeatherOverride(): UseMutationResult<
  WeatherOverrideResponse,
  Error,
  { area: string; tempC: number }
> {
  const token = useAuth().session?.token;
  const invalidate = useInvalidateAfterWrite();

  return useMutation({
    mutationFn: ({ area, tempC }: { area: string; tempC: number }) =>
      api.setWeatherOverride(area, tempC, { token }),
    // The cold boost feeds the match score, so the board must be re-read.
    onSuccess: () => invalidate(),
  });
}

/* ---------------------------------------------------- self-registration */

/**
 * The caller's own sign-up. Works for a WAITING account (no role yet), whose
 * token lives in `pending`, as well as a signed-in one. Re-checked every 15 s
 * so the waiting screen notices an admin's decision on its own.
 */
export function useMyRegistration(): UseQueryResult<MyRegistrationResponse> {
  const { session, pending } = useAuth();
  const token = pending?.token ?? session?.token;
  return useQuery({
    queryKey: [...qk.myRegistration(), token ?? null],
    queryFn: () => api.getMyRegistration(token!),
    enabled: Boolean(token),
    refetchInterval: 15_000,
  });
}

/** The admin's queue. Polled like every other admin screen. */
export function useRegistrations(status: RegistrationStatus): UseQueryResult<RegistrationsResponse> {
  const token = useAuth().session?.token;
  const polling = usePollingOptions(Boolean(token));

  const query = useQuery({
    queryKey: qk.registrations(status),
    queryFn: () => api.listRegistrations(status, { token }),
    enabled: Boolean(token),
    ...polling,
  });

  useSignOutOn401(query.error);
  return query;
}

function useInvalidateRegistrations() {
  const client = useQueryClient();
  return async () => {
    await Promise.all([
      client.invalidateQueries({ queryKey: ['registrations'] }),
      // An approval creates an org: the map, lists and counts change.
      client.invalidateQueries({ queryKey: qk.orgs() }),
      client.invalidateQueries({ queryKey: qk.notifications() }),
    ]);
  };
}

export function useApproveRegistration(): UseMutationResult<RegistrationResponse, Error, string> {
  const token = useAuth().session?.token;
  const invalidate = useInvalidateRegistrations();
  return useMutation({
    mutationFn: (userId: string) => api.approveRegistration(userId, { token }),
    // Invalidate on failure too: a 409 means someone else decided first.
    onSettled: () => invalidate(),
  });
}

export function useRejectRegistration(): UseMutationResult<
  RegistrationResponse,
  Error,
  { userId: string; reason?: string }
> {
  const token = useAuth().session?.token;
  const invalidate = useInvalidateRegistrations();
  return useMutation({
    mutationFn: ({ userId, reason }: { userId: string; reason?: string }) =>
      api.rejectRegistration(userId, reason, { token }),
    onSettled: () => invalidate(),
  });
}
