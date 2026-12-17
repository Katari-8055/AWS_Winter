/**
 * The API client. Carried over from src/lib/api.test.ts when the two clients
 * were folded into one, plus the error-shape cases the UI depends on: a lost
 * race must arrive as a 409 carrying `nextBest`, not as a generic failure.
 */

import { describe, expect, it, vi } from 'vitest';
import {
  ApiError,
  advanceClaim,
  apiRequest,
  createClaim,
  getHealth,
  getNotifications,
  getTasks,
  uploadProofPhoto,
} from './client.js';
import type { Task } from './types.js';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

const fakeFetch = (response: Response | Promise<Response>) =>
  vi.fn().mockResolvedValue(response) as unknown as typeof fetch;

const nextBestTask: Task = {
  requestId: 'req-b-blanket',
  centreId: 'centre-south',
  shelterId: 'shelter-b',
  shelterName: 'Seelampur Shelter (sample)',
  centreName: 'South Centre (sample)',
  itemId: 'BLANKET',
  itemNameEn: 'Blanket',
  itemNameHi: 'कंबल',
  urgency: 'HIGH',
  peopleCount: 30,
  suggestedQty: 20,
  availableAtCentre: 40,
  remaining: 30,
  distanceKm: 4.2,
  score: 71,
  breakdown: [],
  requestCreatedAt: '2026-12-16T07:00:00.000Z',
  shelterArea: 'Seelampur',
};

describe('api client', () => {
  it('parses a healthy response', async () => {
    const fetchImpl = fakeFetch(
      jsonResponse({ ok: true, env: 'local', time: '2026-12-16T00:00:00.000Z' }),
    );
    const health = await getHealth({ fetchImpl });

    expect(health.ok).toBe(true);
    expect(health.env).toBe('local');
    expect(fetchImpl).toHaveBeenCalledWith(
      expect.stringContaining('/health'),
      expect.objectContaining({ headers: { Accept: 'application/json' } }),
    );
  });

  it('turns a non-2xx into an ApiError carrying the status', async () => {
    const fetchImpl = fakeFetch(jsonResponse({ error: 'boom' }, 503));
    await expect(getHealth({ fetchImpl })).rejects.toBeInstanceOf(ApiError);
  });

  it('explains a network failure instead of leaking a raw TypeError', async () => {
    const fetchImpl = vi
      .fn()
      .mockRejectedValue(new TypeError('fetch failed')) as unknown as typeof fetch;
    await expect(getHealth({ fetchImpl })).rejects.toThrow(/Could not reach the API/);
  });

  /* ----------------------------------------------------- error details */

  it('keeps the server error code and message, not a generic one', async () => {
    const fetchImpl = fakeFetch(
      jsonResponse(
        { error: 'BELOW_DELIVERED_QTY', message: '20 units have already been delivered.' },
        409,
      ),
    );

    const err = await apiRequest('/requests/x', { method: 'PATCH', fetchImpl }).catch(
      (e: unknown) => e,
    );

    expect(err).toBeInstanceOf(ApiError);
    const apiError = err as ApiError;
    expect(apiError.status).toBe(409);
    expect(apiError.code).toBe('BELOW_DELIVERED_QTY');
    // The server's wording reaches the user; the client does not rewrite it.
    expect(apiError.message).toBe('20 units have already been delivered.');
    expect(apiError.isConflict).toBe(true);
  });

  it('exposes nextBest from a lost race', async () => {
    const fetchImpl = fakeFetch(
      jsonResponse(
        {
          error: 'REQUEST_FULL_OR_CANCELLED',
          message: 'Someone just claimed this bundle.',
          nextBest: nextBestTask,
        },
        409,
      ),
    );

    const err = (await createClaim(
      { claimId: 'c1', requestId: 'req-a-blanket', centreId: 'centre-north', qty: 10 },
      { fetchImpl },
    ).catch((e: unknown) => e)) as ApiError;

    expect(err.isConflict).toBe(true);
    expect(err.nextBest?.requestId).toBe('req-b-blanket');
  });

  it('reports a lost race with no alternative as nextBest null, not undefined', async () => {
    const fetchImpl = fakeFetch(
      jsonResponse({ error: 'INSUFFICIENT_STOCK', message: 'Gone.', nextBest: null }, 409),
    );

    const err = (await createClaim(
      { claimId: 'c1', requestId: 'r', centreId: 'c', qty: 1 },
      { fetchImpl },
    ).catch((e: unknown) => e)) as ApiError;

    expect(err.nextBest).toBeNull();
  });

  it('does not mistake a 401 for a conflict', async () => {
    const fetchImpl = fakeFetch(
      jsonResponse({ error: 'UNAUTHENTICATED', message: 'Token expired.' }, 401),
    );
    const err = (await getTasks({}, { fetchImpl }).catch((e: unknown) => e)) as ApiError;

    expect(err.isUnauthenticated).toBe(true);
    expect(err.isConflict).toBe(false);
  });

  it('survives an error body that is not JSON', async () => {
    const fetchImpl = fakeFetch(new Response('<html>502 Bad Gateway</html>', { status: 502 }));
    const err = (await getHealth({ fetchImpl }).catch((e: unknown) => e)) as ApiError;

    expect(err.status).toBe(502);
    expect(err.message).toMatch(/failed \(502\)/);
  });

  /* ------------------------------------------------------- the wiring */

  it('sends the bearer token and a JSON body on a write', async () => {
    const fetchImpl = fakeFetch(jsonResponse({ claim: {}, replay: false }, 201));

    await createClaim(
      { claimId: 'c-1', requestId: 'req-a', centreId: 'centre-north', qty: 5 },
      { token: 'a-token', fetchImpl },
    );

    const [, init] = (fetchImpl as unknown as ReturnType<typeof vi.fn>).mock.calls[0] as [
      string,
      RequestInit,
    ];
    expect(init.method).toBe('POST');
    expect(init.headers).toMatchObject({
      Authorization: 'Bearer a-token',
      'Content-Type': 'application/json',
    });
    expect(JSON.parse(String(init.body))).toEqual({
      claimId: 'c-1',
      requestId: 'req-a',
      centreId: 'centre-north',
      qty: 5,
    });
  });

  it('builds a query string and leaves undefined values out', async () => {
    const fetchImpl = fakeFetch(jsonResponse({ tasks: [], count: 0, sampleData: true }));
    await getTasks({ lat: 28.5, lng: 77.2, limit: undefined }, { fetchImpl });

    const [url] = (fetchImpl as unknown as ReturnType<typeof vi.fn>).mock.calls[0] as [string];
    expect(url).toContain('lat=28.5');
    expect(url).toContain('lng=77.2');
    expect(url).not.toContain('limit');
  });

  it('sends unread only when it is asked for', async () => {
    const fetchImpl = fakeFetch(jsonResponse({ notifications: [], unreadCount: 0 }));
    await getNotifications({ unread: false, limit: 10 }, { fetchImpl });

    const [url] = (fetchImpl as unknown as ReturnType<typeof vi.fn>).mock.calls[0] as [string];
    expect(url).toContain('limit=10');
    expect(url).not.toContain('unread');
  });

  it('escapes a claim id in the path', async () => {
    const fetchImpl = fakeFetch(jsonResponse({ claim: {}, request: {}, replay: false }));
    await advanceClaim('a/b?c', { status: 'IN_TRANSIT' }, { fetchImpl });

    const [url] = (fetchImpl as unknown as ReturnType<typeof vi.fn>).mock.calls[0] as [string];
    expect(url).toContain('a%2Fb%3Fc');
  });

  it('lets an abort through rather than reporting the API as unreachable', async () => {
    const fetchImpl = vi
      .fn()
      .mockRejectedValue(new DOMException('aborted', 'AbortError')) as unknown as typeof fetch;

    await expect(getHealth({ fetchImpl })).rejects.toThrow(/aborted/);
  });

  /* ------------------------------------------------------ proof upload */

  it('PUTs the photo with its content type and no bearer token', async () => {
    const fetchImpl = fakeFetch(new Response(null, { status: 200 }));
    const file = new Blob([new Uint8Array([1, 2, 3])], { type: 'image/jpeg' });

    await uploadProofPhoto(
      { url: 'http://api.test/local-storage/proofs/c1/x.jpg?sig=abc', contentType: 'image/jpeg' },
      file,
      fetchImpl,
    );

    const [url, init] = (fetchImpl as unknown as ReturnType<typeof vi.fn>).mock.calls[0] as [
      string,
      RequestInit,
    ];
    expect(url).toContain('sig=abc');
    expect(init.method).toBe('PUT');
    // The signed URL carries its own authorisation; a token here would be wrong.
    expect(init.headers).toEqual({ 'Content-Type': 'image/jpeg' });
  });

  it('reports the storage rejection message for a file that is not an image', async () => {
    const fetchImpl = fakeFetch(
      jsonResponse({ error: 'NOT_AN_IMAGE', message: 'That file is not a JPEG or PNG.' }, 422),
    );

    await expect(
      uploadProofPhoto(
        { url: 'http://api.test/local-storage/x.jpg', contentType: 'image/jpeg' },
        new Blob(['nope']),
        fetchImpl,
      ),
    ).rejects.toThrow(/not a JPEG or PNG/);
  });
});
