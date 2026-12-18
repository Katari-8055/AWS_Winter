/**
 * The Proof Lab against the DEPLOYED API, from your laptop.
 *
 *   npm run proof-lab:aws              20 parallel POST /claims over HTTPS as lab-runner
 *                                      (what the browser Proof Lab does: one Lambda per request)
 *   npm run proof-lab:aws -- --server  POST /admin/lab/burst as demo-admin
 *                                      (all 20 inside ONE Lambda: for a low concurrency quota)
 *
 * Both reset the lab first (POST /lab/reset) and go through the unchanged
 * createClaim and one real DynamoDB transaction per claim. Expected: 1 x 201,
 * 19 x 409. A 429 or 503 means the account's Lambda concurrency or the API
 * throttle refused a request before the claim code ran; use --server.
 */

import { randomUUID } from 'node:crypto';
import {
  CognitoIdentityProviderClient,
  InitiateAuthCommand,
} from '@aws-sdk/client-cognito-identity-provider';
import { loadSeedConfig } from '../backend/src/config.js';

async function idToken(
  cognito: CognitoIdentityProviderClient,
  clientId: string,
  username: string,
  password: string,
): Promise<string> {
  const res = await cognito.send(
    new InitiateAuthCommand({
      ClientId: clientId,
      AuthFlow: 'USER_PASSWORD_AUTH',
      AuthParameters: { USERNAME: username, PASSWORD: password },
    }),
  );
  const token = res.AuthenticationResult?.IdToken;
  if (!token) throw new Error(`No ID token for ${username} (challenge: ${res.ChallengeName ?? 'none'})`);
  return token;
}

async function call(api: string, token: string, method: string, path: string, body?: unknown) {
  const started = performance.now();
  const res = await fetch(`${api}${path}`, {
    method,
    headers: {
      authorization: `Bearer ${token}`,
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const text = await res.text();
  return { status: res.status, text, ms: Math.round(performance.now() - started) };
}

async function main(): Promise<void> {
  const cfg = loadSeedConfig();
  if (!cfg.API_URL || !cfg.COGNITO_CLIENT_ID) {
    throw new Error('proof-lab-aws needs API_URL and COGNITO_CLIENT_ID in .env.aws (run outputs-to-env).');
  }
  const api = cfg.API_URL.replace(/\/+$/, '');
  const server = process.argv.includes('--server');
  const cognito = new CognitoIdentityProviderClient({ region: cfg.AWS_REGION });

  const lab = await idToken(cognito, cfg.COGNITO_CLIENT_ID, 'lab-runner', cfg.DEMO_PASSWORD);
  const reset = await call(api, lab, 'POST', '/lab/reset', {});
  console.log(`[proof-lab] reset: ${reset.status}`);
  if (reset.status !== 200) throw new Error(`lab reset failed: ${reset.text}`);

  if (server) {
    const admin = await idToken(cognito, cfg.COGNITO_CLIENT_ID, 'demo-admin', cfg.DEMO_PASSWORD);
    const res = await call(api, admin, 'POST', '/admin/lab/burst', {});
    if (res.status !== 200) throw new Error(`burst failed: ${res.status} ${res.text}`);
    const body = JSON.parse(res.text) as { successes: number; conflicts: number; errors: number; totalMs: number };
    console.log(
      `[proof-lab] server-side burst (one Lambda): success=${body.successes} conflict=${body.conflicts} error=${body.errors} in ${body.totalMs} ms`,
    );
    return;
  }

  const started = performance.now();
  const results = await Promise.all(
    Array.from({ length: 20 }, () =>
      call(api, lab, 'POST', '/claims', {
        claimId: randomUUID(),
        requestId: 'req-lab-blanket',
        centreId: 'centre-lab',
        qty: 10,
      }),
    ),
  );
  const tally = new Map<number, number>();
  for (const r of results) tally.set(r.status, (tally.get(r.status) ?? 0) + 1);
  const line = [...tally.entries()].sort(([a], [b]) => a - b).map(([s, n]) => `${s}=${n}`).join(' ');
  console.log(`[proof-lab] 20 parallel claims over HTTPS: ${line} in ${Math.round(performance.now() - started)} ms`);
  if ((tally.get(429) ?? 0) + (tally.get(503) ?? 0) > 0) {
    console.log('[proof-lab] 429/503 = throttled before the claim code ran (Lambda concurrency quota). Try --server.');
  }
}

main().catch((err: unknown) => {
  console.error('[proof-lab] failed:', err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
