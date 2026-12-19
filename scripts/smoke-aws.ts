/**
 * Phase 9 smoke test against the DEPLOYED stack, from your laptop.
 *
 *   npm run smoke:aws                         (reads .env.aws)
 *   npm run smoke:aws -- --origin https://main.x.amplifyapp.com
 *
 * Signs in through Cognito as the 4 demo users (+ lab-runner as "another
 * volunteer") and runs the whole delivery on the LIVE API:
 *   shelter: request > volunteer: claim > centre: PICKED_UP > volunteer:
 *   IN_TRANSIT > proof PUT to the real bucket > DELIVERED > shelter: CONFIRMED
 * plus the auth edges (401 / 403 / 404) and CORS for --origin (default: the
 * CORS_ORIGIN in .env.aws).
 *
 * WRITES to AWS: one sample request (note says SAMPLE DATA), one claim, one
 * small JPEG under proofs/ (30-day lifecycle). Exits 1 if any check fails.
 * Never prints a token, password or signed URL (only its host and param names).
 */

import { randomUUID } from 'node:crypto';
import { CognitoIdentityProviderClient } from '@aws-sdk/client-cognito-identity-provider';
import { loadSeedConfig } from '../backend/src/config.js';
import { call, checksumParams, idToken, sampleJpeg } from './lib/live-api.js';

const results: { name: string; ok: boolean; detail: string }[] = [];

function check(name: string, ok: boolean, detail: string): boolean {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  (${detail})`);
  return ok;
}

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : undefined;
}

function json<T>(text: string): T {
  try {
    return JSON.parse(text) as T;
  } catch {
    return {} as T;
  }
}

/** A short, secret-free description of an error body. */
function errOf(text: string): string {
  const b = json<{ error?: string; message?: string; code?: string }>(text);
  return b.error ?? b.code ?? b.message ?? text.slice(0, 80);
}

async function main(): Promise<void> {
  const cfg = loadSeedConfig();
  if (!cfg.API_URL || !cfg.COGNITO_CLIENT_ID || !cfg.PROOF_BUCKET) {
    throw new Error('smoke-aws needs API_URL, COGNITO_CLIENT_ID, PROOF_BUCKET in .env.aws (run outputs:env).');
  }
  const api = cfg.API_URL.replace(/\/+$/, '');
  const origin = arg('origin') ?? cfg.CORS_ORIGIN.split(',')[0]!.trim();
  const cognito = new CognitoIdentityProviderClient({ region: cfg.AWS_REGION });
  const sign = (u: string) => idToken(cognito, cfg.COGNITO_CLIENT_ID!, u, cfg.DEMO_PASSWORD);

  console.log(`[smoke] API ${api} (${cfg.AWS_REGION}), origin under test ${origin}`);
  const [vol, shelter, centre, admin, otherVol] = await Promise.all([
    sign('demo-volunteer'),
    sign('demo-shelter'),
    sign('demo-centre'),
    sign('demo-admin'),
    sign('lab-runner'),
  ]);
  check('Cognito sign-in x5', true, 'demo-volunteer, demo-shelter, demo-centre, demo-admin, lab-runner');

  const me = await call(api, vol, 'GET', '/auth/me');
  check('GET /auth/me as volunteer', me.status === 200, `${me.status}`);

  /* ------------------------------------------------------------ auth edges */
  const noTok = await call(api, undefined, 'GET', '/tasks');
  check('no token -> 401', noTok.status === 401, `GET /tasks ${noTok.status}`);

  const garbage = await call(api, 'not.a.jwt', 'GET', '/tasks');
  check('garbage token -> 401', garbage.status === 401, `GET /tasks ${garbage.status}`);

  const tampered = `${vol.slice(0, -4)}AAAA`;
  const tamp = await call(api, tampered, 'GET', '/tasks');
  check('tampered signature -> 401', tamp.status === 401, `GET /tasks ${tamp.status}`);

  const demoLoginAnon = await call(api, undefined, 'POST', '/auth/demo-login', { role: 'admin' });
  const demoLogin = await call(api, vol, 'POST', '/auth/demo-login', { role: 'admin' });
  check(
    'POST /auth/demo-login not on AWS',
    demoLogin.status === 404 && demoLoginAnon.status === 401,
    `with a valid token ${demoLogin.status} (app: route absent); without a token ${demoLoginAnon.status} (API Gateway authorizer)`,
  );

  /* ----------------------------------------------------------- happy path */
  const reqRes = await call(api, shelter, 'POST', '/requests', {
    itemId: 'SOCKS',
    qtyNeeded: 2,
    urgency: 'NORMAL',
    peopleCount: 2,
    note: 'SAMPLE DATA - Phase 9 smoke test',
  });
  const reqId = json<{ request?: { reqId: string } }>(reqRes.text).request?.reqId;
  if (!check('shelter creates request', reqRes.status === 201 && !!reqId, `${reqRes.status} ${reqId ?? errOf(reqRes.text)}`)) {
    return;
  }

  const wrongRole = await call(api, shelter, 'POST', '/claims', {
    claimId: randomUUID(),
    requestId: reqId,
    centreId: 'centre-north',
    qty: 1,
  });
  check('wrong role -> 403', wrongRole.status === 403, `shelter POST /claims ${wrongRole.status}`);

  const claimId = randomUUID();
  const claimBody = { claimId, requestId: reqId, centreId: 'centre-north', qty: 2 };
  const claim = await call(api, vol, 'POST', '/claims', claimBody);
  if (!check('volunteer claims', claim.status === 201, `${claim.status} ${claim.status === 201 ? claimId : errOf(claim.text)}`)) return;

  const replay = await call(api, vol, 'POST', '/claims', claimBody);
  check(
    'same claimId replays, not double-applied',
    replay.status === 200 && json<{ replay?: boolean }>(replay.text).replay === true,
    `${replay.status}`,
  );

  const otherCentre = await call(api, centre, 'GET', '/centre/stock?centreId=centre-south');
  check("another org's resource -> 404", otherCentre.status === 404, `centre-north GET centre-south stock ${otherCentre.status}`);

  const pickup = await call(api, centre, 'PATCH', `/claims/${claimId}/status`, { status: 'PICKED_UP' });
  check('centre PICKED_UP', pickup.status === 200, `${pickup.status} ${pickup.status === 200 ? '' : errOf(pickup.text)}`);

  const stolen = await call(api, otherVol, 'PATCH', `/claims/${claimId}/status`, { status: 'IN_TRANSIT' });
  check("another volunteer's claim -> 404", stolen.status === 404, `lab-runner IN_TRANSIT ${stolen.status}`);

  const transit = await call(api, vol, 'PATCH', `/claims/${claimId}/status`, { status: 'IN_TRANSIT' });
  check('volunteer IN_TRANSIT', transit.status === 200, `${transit.status} ${transit.status === 200 ? '' : errOf(transit.text)}`);

  const early = await call(api, vol, 'PATCH', `/claims/${claimId}/status`, { status: 'DELIVERED' });
  check('DELIVERED without photo refused', early.status !== 200, `${early.status} ${errOf(early.text)}`);

  const otherUpload = await call(api, otherVol, 'POST', '/uploads/proof-url', { claimId, contentType: 'image/jpeg' });
  check("upload URL for another volunteer's claim -> 404", otherUpload.status === 404, `lab-runner ${otherUpload.status}`);

  /* ------------------------------------------------------- proof on S3 */
  const up = await call(api, vol, 'POST', '/uploads/proof-url', { claimId, contentType: 'image/jpeg' });
  const target = json<{ url?: string; key?: string; contentType?: string }>(up.text);
  if (!check('upload URL issued', up.status === 201 && !!target.url, `${up.status}`)) return;
  const url = new URL(target.url!);
  const expectedHost = `${cfg.PROOF_BUCKET}.s3.${cfg.AWS_REGION}.amazonaws.com`;
  check('presigned URL uses the regional endpoint', url.hostname === expectedHost, `host ${url.hostname}`);
  const sums = checksumParams(target.url!);
  check('presigned URL has no x-amz-checksum params', sums.length === 0, sums.length ? sums.join(',') : 'none');
  check(
    'presigned URL signs content-type',
    (url.searchParams.get('X-Amz-SignedHeaders') ?? '').split(';').includes('content-type'),
    `X-Amz-SignedHeaders=${url.searchParams.get('X-Amz-SignedHeaders')}`,
  );

  // S3 CORS preflight for the PUT, as a browser on `origin` would send it.
  const s3Pre = await fetch(target.url!, {
    method: 'OPTIONS',
    headers: { origin, 'access-control-request-method': 'PUT', 'access-control-request-headers': 'content-type' },
  });
  await s3Pre.arrayBuffer();
  check(
    `S3 preflight from ${origin}`,
    s3Pre.status === 200 && s3Pre.headers.get('access-control-allow-origin') === origin,
    `${s3Pre.status} allow-origin=${s3Pre.headers.get('access-control-allow-origin')}`,
  );
  const s3Evil = await fetch(target.url!, {
    method: 'OPTIONS',
    headers: { origin: 'https://evil.example', 'access-control-request-method': 'PUT', 'access-control-request-headers': 'content-type' },
  });
  await s3Evil.arrayBuffer();
  check(
    'S3 preflight from another origin refused',
    s3Evil.headers.get('access-control-allow-origin') === null,
    `${s3Evil.status} allow-origin=${s3Evil.headers.get('access-control-allow-origin')}`,
  );

  const bytes = sampleJpeg(4096);
  const put = await fetch(target.url!, {
    method: 'PUT',
    body: bytes,
    redirect: 'manual',
    headers: { 'content-type': target.contentType ?? 'image/jpeg', origin },
  });
  const putText = await put.text();
  check(
    'PUT to S3 with the signed content-type (no 307)',
    put.status === 200,
    `${put.status}${put.status === 200 ? '' : ` ${putText.match(/<Code>([^<]+)/)?.[1] ?? ''}`} allow-origin=${put.headers.get('access-control-allow-origin')}`,
  );

  const wrongType = await fetch(target.url!, { method: 'PUT', body: bytes, headers: { 'content-type': 'image/png' } });
  await wrongType.arrayBuffer();
  check('PUT with another content-type refused by S3', wrongType.status === 403, `${wrongType.status}`);

  const delivered = await call(api, vol, 'PATCH', `/claims/${claimId}/status`, {
    status: 'DELIVERED',
    proofKey: target.key,
  });
  check(
    'volunteer DELIVERED with proof',
    delivered.status === 200,
    `${delivered.status} ${delivered.status === 200 ? '' : `${errOf(delivered.text)} <- if PROOF_REQUIRED after a 200 PUT: IAM/S3 problem`}`,
  );

  const proofUrl = await call(api, shelter, 'GET', `/claims/${claimId}/proof-url`);
  const dl = json<{ url?: string }>(proofUrl.text).url;
  let same = false;
  if (dl) {
    const got = Buffer.from(await (await fetch(dl)).arrayBuffer());
    same = got.equals(bytes);
  }
  check('shelter downloads the same photo', proofUrl.status === 200 && same, `${proofUrl.status} bytes-equal=${same}`);

  const confirmed = await call(api, shelter, 'PATCH', `/claims/${claimId}/status`, { status: 'CONFIRMED' });
  const after = json<{ claim?: { status: string }; request?: { status: string } }>(confirmed.text);
  check(
    'shelter CONFIRMED',
    confirmed.status === 200 && after.claim?.status === 'CONFIRMED',
    `${confirmed.status} claim=${after.claim?.status} request=${after.request?.status}`,
  );

  const adminClaims = await call(api, admin, 'GET', '/claims');
  check('admin lists claims', adminClaims.status === 200, `${adminClaims.status}`);

  /* -------------------------------------------------------- API CORS */
  const pre = await call(api, undefined, 'OPTIONS', '/claims', undefined, {
    origin,
    'access-control-request-method': 'POST',
    'access-control-request-headers': 'authorization,content-type',
  });
  check(
    `API preflight from ${origin}`,
    pre.status === 204 || pre.status === 200
      ? pre.headers.get('access-control-allow-origin') === origin
      : false,
    `${pre.status} allow-origin=${pre.headers.get('access-control-allow-origin')}`,
  );
  const preEvil = await call(api, undefined, 'OPTIONS', '/claims', undefined, {
    origin: 'https://evil.example',
    'access-control-request-method': 'POST',
    'access-control-request-headers': 'authorization,content-type',
  });
  check(
    'API preflight from another origin refused',
    preEvil.headers.get('access-control-allow-origin') === null,
    `${preEvil.status} allow-origin=${preEvil.headers.get('access-control-allow-origin')}`,
  );
}

main()
  .catch((err: unknown) => {
    check('smoke run', false, err instanceof Error ? err.message : String(err));
  })
  .finally(() => {
    const failed = results.filter((r) => !r.ok);
    console.log(`[smoke] ${results.length - failed.length}/${results.length} checks passed`);
    if (failed.length > 0) process.exitCode = 1;
  });
