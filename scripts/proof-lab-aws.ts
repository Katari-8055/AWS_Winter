/**
 * The Proof Lab against the DEPLOYED API, from your laptop.
 *
 *   npm run proof-lab:aws                         20 parallel POST /claims over HTTPS as lab-runner
 *                                                 (path a: what the browser Proof Lab does,
 *                                                 one Lambda per request)
 *   npm run proof-lab:aws -- --server             POST /admin/lab/burst as demo-admin
 *                                                 (path b: all 20 inside ONE Lambda)
 *   npm run proof-lab:aws -- [--server] --runs 5  repeat; the lab is reset before every run
 *
 * Every run: POST /lab/reset, the burst, then GET /lab/state and GET /stats.
 * Prints the status tally (201 / 409 / anything else, e.g. 429 or 5xx), the
 * final lab stock and request, and how far conflictsPrevented moved.
 * Expected per run: 201=1 409=19, available 0, conflictsPrevented +19.
 *
 * Writes only Proof Lab rows (lab=true, sample data) plus the global
 * conflictsPrevented counter. A 429 or 503 on path (a) means API Gateway or the
 * account's Lambda concurrency refused the request BEFORE the claim code ran:
 * it is not a lost race. Exits 1 if any run misses the expected result.
 */

import { randomUUID } from 'node:crypto';
import { CognitoIdentityProviderClient } from '@aws-sdk/client-cognito-identity-provider';
import { loadSeedConfig } from '../backend/src/config.js';
import { call, formatTally, idToken } from './lib/live-api.js';

interface LabState {
  stock: { itemId: string; available: number; reserved: number }[];
  request: { remaining: number; qtyNeeded: number } | null;
}

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : undefined;
}

async function main(): Promise<void> {
  const cfg = loadSeedConfig();
  if (!cfg.API_URL || !cfg.COGNITO_CLIENT_ID) {
    throw new Error('proof-lab-aws needs API_URL and COGNITO_CLIENT_ID in .env.aws (run outputs-to-env).');
  }
  const api = cfg.API_URL.replace(/\/+$/, '');
  const server = process.argv.includes('--server');
  const runs = Math.max(1, Number(arg('runs') ?? '1') || 1);
  const cognito = new CognitoIdentityProviderClient({ region: cfg.AWS_REGION });

  const lab = await idToken(cognito, cfg.COGNITO_CLIENT_ID, 'lab-runner', cfg.DEMO_PASSWORD);
  const admin = await idToken(cognito, cfg.COGNITO_CLIENT_ID, 'demo-admin', cfg.DEMO_PASSWORD);
  const conflictsPrevented = async (): Promise<number> => {
    const s = await call(api, admin, 'GET', '/stats');
    return (JSON.parse(s.text) as { conflictsPrevented: number }).conflictsPrevented;
  };

  console.log(
    `[proof-lab] ${server ? 'path (b) server burst: POST /admin/lab/burst' : 'path (a) 20 parallel POST /claims through API Gateway'}, ${runs} run(s)`,
  );
  let misses = 0;

  for (let run = 1; run <= runs; run++) {
    const reset = await call(api, lab, 'POST', '/lab/reset', {});
    if (reset.status !== 200) throw new Error(`lab reset failed: ${reset.status} ${reset.text.slice(0, 200)}`);
    const before = await conflictsPrevented();

    let line: string;
    let ok: boolean;
    const started = performance.now();
    if (server) {
      const res = await call(api, admin, 'POST', '/admin/lab/burst', {});
      if (res.status !== 200) throw new Error(`burst failed: ${res.status} ${res.text.slice(0, 200)}`);
      const b = JSON.parse(res.text) as { successes: number; conflicts: number; errors: number; totalMs: number };
      line = `success=${b.successes} conflict=${b.conflicts} other=${b.errors} (in-Lambda ${b.totalMs} ms)`;
      ok = b.successes === 1 && b.conflicts === 19 && b.errors === 0;
    } else {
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
      const statuses = results.map((r) => r.status);
      const n = (s: number) => statuses.filter((x) => x === s).length;
      const other = statuses.filter((s) => s !== 201 && s !== 409);
      line = `201=${n(201)} 409=${n(409)} other=${other.length}${other.length ? ` [${formatTally(other)}]` : ''}`;
      ok = n(201) === 1 && n(409) === 19;
    }
    const wallMs = Math.round(performance.now() - started);

    const stateRes = await call(api, lab, 'GET', '/lab/state');
    const state = JSON.parse(stateRes.text) as LabState;
    const stock = state.stock.map((s) => `${s.itemId} available=${s.available} reserved=${s.reserved}`).join(', ');
    const req = state.request ? `remaining=${state.request.remaining}/${state.request.qtyNeeded}` : 'request missing';
    const delta = (await conflictsPrevented()) - before;
    const stockZero = state.stock.every((s) => s.available === 0);
    ok = ok && stockZero && delta === 19;

    if (!ok) misses++;
    console.log(
      `[proof-lab] run ${run}/${runs}: ${ok ? 'OK  ' : 'MISS'} ${line} | ${stock} | ${req} | conflictsPrevented +${delta} | ${wallMs} ms`,
    );
  }

  console.log(`[proof-lab] ${runs - misses}/${runs} runs matched 1 x 201, 19 x 409, stock 0`);
  if (!server && misses > 0) {
    console.log('[proof-lab] non-201/409 on path (a) = refused before the claim code ran (throttling); see --server.');
  }
  if (misses > 0) process.exitCode = 1;
}

main().catch((err: unknown) => {
  console.error('[proof-lab] failed:', err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
