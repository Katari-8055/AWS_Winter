/**
 * The Proof Lab: a live concurrency test a judge can run themselves.
 *
 * The claim is "no double-booking", and this is where it is demonstrated
 * rather than asserted. Twenty claims are fired at one bundle backed by ten
 * blankets. One gets them. Nineteen are refused by the database, not by the
 * browser, and the double-bookings counter moves by exactly nineteen.
 *
 * Everything here runs against the real API. Nothing is simulated.
 */

import { useCallback, useState } from 'react';
import { FlaskConical, Globe, Play, RotateCcw, Server } from 'lucide-react';
import { Button } from '../components/Button.jsx';
import { SnowHills } from '../components/ui/SnowWave.jsx';
import { Snowfall } from '../components/ui/Snowfall.jsx';
import { ErrorText } from '../components/ErrorText.jsx';
import { ProofLabResults } from '../components/ProofLabResults.jsx';
import { useToast } from '../components/ToastProvider.jsx';
import { useAuth } from '../auth/AuthContext.jsx';
import { useResetLab } from '../hooks/useApi.js';
import { getLabState, getStats, ApiError } from '../api/client.js';
import {
  defaultLabMode,
  runLabBurst,
  runServerLabBurst,
  type LabBurstMode,
  type LabRunResult,
} from '../lib/proof-lab.js';
import type { PublicStats } from '../api/types.js';

/** The Proof Lab fixtures, seeded with exactly these ids. */
const LAB = {
  requestId: 'req-lab-blanket',
  centreId: 'centre-lab',
  itemId: 'BLANKET',
  /** 20 claims of 10 against 10 units: one can win, by construction. */
  attempts: 20,
  qty: 10,
};

interface RunState {
  result: LabRunResult;
  statsBefore: PublicStats;
  statsAfter: PublicStats;
  stockAfter?: { available: number; reserved: number };
}

export default function ProofLabPage() {
  const { session, client } = useAuth();
  const { push } = useToast();
  const resetLab = useResetLab();

  const [running, setRunning] = useState(false);
  const [run, setRun] = useState<RunState | null>(null);
  const [error, setError] = useState<unknown>(null);
  /*
   * Phase 9: on AWS (Cognito) the default is the server-side burst, so the
   * account's Lambda concurrency quota cannot turn some of the 20 into 503s
   * in front of a judge. Locally, the browser path. Either can be chosen.
   */
  const [mode, setMode] = useState<LabBurstMode>(() => defaultLabMode(client.kind));
  const onAws = client.kind === 'cognito';

  const token = session?.token;

  const fire = useCallback(async () => {
    setRunning(true);
    setError(null);
    try {
      /*
       * POST /claims is volunteer-only, and the lab has a volunteer of its
       * own so these claims never land in the demo volunteer's deliveries.
       * An admin watching the dashboard can still run the test. Locally that
       * is `vol-lab`; on AWS the `lab-runner` Cognito user (Phase 8), on a
       * session of its own so nobody is signed out to run the lab.
       */
      const statsBefore = await getStats({ token });
      let result: LabRunResult;
      if (mode === 'server') {
        // One request, as the signed-in person; the server claims as the lab volunteer.
        result = await runServerLabBurst({ token });
      } else {
        const labToken = await client.labToken();
        result = await runLabBurst({
          token: labToken,
          requestId: LAB.requestId,
          centreId: LAB.centreId,
          qty: LAB.qty,
          count: LAB.attempts,
        });
      }
      const statsAfter = await getStats({ token });

      /*
       * Read back what the lab holds. /lab/state reports the lab fixtures
       * only, so a volunteer sees this as well as an admin - the figure is
       * the whole point of the demo and must not depend on who is looking.
       */
      let stockAfter: RunState['stockAfter'];
      try {
        const state = await getLabState({ token });
        const row = state.stock.find((s) => s.itemId === LAB.itemId);
        if (row) stockAfter = { available: row.available, reserved: row.reserved };
      } catch {
        // A failed read must not discard a run the server already completed.
      }

      setRun({ result, statsBefore, statsAfter, ...(stockAfter ? { stockAfter } : {}) });
      push(
        `${result.successes} claimed, ${result.conflicts} refused by the server.`,
        result.errors > 0 ? 'warning' : 'success',
      );
    } catch (err) {
      setError(err);
      if (err instanceof ApiError && err.isUnauthenticated) {
        push('The lab needs a signed-in session.', 'warning');
      }
    } finally {
      setRunning(false);
    }
  }, [push, token, client, mode]);

  const onReset = useCallback(() => {
    resetLab.mutate(undefined, {
      onSuccess: (res) => {
        setRun(null);
        setError(null);
        push(
          res.claimsCleared > 0
            ? `Lab reset. ${res.claimsCleared} test claim${res.claimsCleared === 1 ? '' : 's'} cleared, 10 blankets back.`
            : 'Lab reset. It was already at 10 blankets.',
          'success',
        );
      },
    });
  }, [push, resetLab]);

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <header className="relative isolate overflow-hidden rounded-card border border-line bg-gradient-to-br from-nav-from to-nav-to p-6 text-white shadow-card sm:p-8">
        <Snowfall className="opacity-70" />
        <p className="relative inline-flex items-center gap-2 rounded-full bg-white/12 px-3 py-1 text-xs font-bold uppercase tracking-wide text-white/90 ring-1 ring-inset ring-white/20">
          <FlaskConical className="h-3.5 w-3.5" aria-hidden="true" />
          Live concurrency test · sample data
        </p>
        <h1 className="relative mt-3 text-3xl font-extrabold tracking-tight">Proof Lab</h1>
        <p className="relative mt-2 max-w-2xl leading-relaxed text-white/85">
          The Proof Lab centre holds exactly {LAB.qty} blankets. Pressing the button below fires{' '}
          {LAB.attempts} real claims for all {LAB.qty} of them at once, through the same claim code a
          volunteer&apos;s claim runs. Exactly one can succeed: the stock change and the claim are written in a
          single conditional transaction, so the other {LAB.attempts - 1} are refused by the
          database rather than by this page.
        </p>
        <p className="relative mt-2 max-w-2xl text-sm leading-relaxed text-white/70">
          These fixtures are isolated. They never appear on the task board, the map or the KPI
          tiles, and resetting the lab leaves every other centre, request and delivery untouched.
        </p>
        <SnowHills className="text-white" />
      </header>

      <div className="flex flex-wrap gap-3">
        <Button onClick={() => void fire()} busy={running} busyLabel="Firing 20 claims…">
          <Play className="h-4 w-4" aria-hidden="true" />
          Fire {LAB.attempts} simultaneous claims
        </Button>
        <Button
          variant="ghost"
          onClick={onReset}
          busy={resetLab.isPending}
          busyLabel="Resetting…"
          disabled={running}
        >
          <RotateCcw className="h-4 w-4" aria-hidden="true" />
          Reset lab
        </Button>
      </div>

      <div className="flex flex-wrap items-start justify-between gap-3 rounded-card border border-line bg-surface p-4 text-sm shadow-card">
        <p className="flex max-w-2xl items-start gap-2 leading-relaxed text-ink">
          {mode === 'server' ? (
            <>
              <Server className="mt-0.5 h-4 w-4 shrink-0 text-ink-soft" aria-hidden="true" />
              <span>
                {onAws
                  ? '20 simultaneous claims, executed inside one Lambda against real DynamoDB.'
                  : '20 simultaneous claims, executed inside one API process against DynamoDB Local.'}{' '}
                One request starts them together; each is its own conditional transaction.
              </span>
            </>
          ) : (
            <>
              <Globe className="mt-0.5 h-4 w-4 shrink-0 text-ink-soft" aria-hidden="true" />
              <span>
                20 separate HTTP requests from this browser, one claim each.
                {onAws
                  ? ' Each needs its own Lambda: if the account allows fewer than 20 at once, some come back 503 before the claim code runs. Those are not lost races.'
                  : ''}
              </span>
            </>
          )}
        </p>
        <Button
          variant="ghost"
          onClick={() => setMode(mode === 'server' ? 'browser' : 'server')}
          disabled={running}
        >
          {mode === 'server' ? 'Run from this browser instead' : 'Run inside the API instead'}
        </Button>
      </div>

      {resetLab.isError ? <ErrorText error={resetLab.error} /> : null}
      {error ? <ErrorText error={error} /> : null}

      {running ? (
        <p
          className="rounded-card border border-line bg-surface p-5 font-semibold text-ink-soft shadow-card"
          aria-busy="true"
        >
          Waiting for the server to settle {LAB.attempts} claims…
        </p>
      ) : null}

      {run && !running ? (
        <ProofLabResults
          result={run.result}
          statsBefore={run.statsBefore}
          statsAfter={run.statsAfter}
          {...(run.stockAfter ? { stockAfter: run.stockAfter } : {})}
        />
      ) : null}

      {!run && !running ? (
        <p className="rounded-card border border-dashed border-line bg-surface/70 p-8 text-center leading-relaxed text-ink-soft">
          No run yet. Press the button and watch the server refuse nineteen of them.
        </p>
      ) : null}
    </div>
  );
}
