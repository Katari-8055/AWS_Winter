import { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Loader2 } from 'lucide-react';
import { API_URL, getHealth } from '../api/client.js';
import type { HealthResponse } from '../api/types.js';

type State =
  { kind: 'loading' } | { kind: 'ok'; data: HealthResponse } | { kind: 'error'; message: string };

export default function HealthPage() {
  const [state, setState] = useState<State>({ kind: 'loading' });

  useEffect(() => {
    let cancelled = false;
    getHealth()
      .then((data) => {
        if (!cancelled) setState({ kind: 'ok', data });
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setState({ kind: 'error', message: err instanceof Error ? err.message : String(err) });
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <section className="rounded-xl border border-navy/10 bg-white p-6 shadow-sm">
      <h2 className="text-base font-semibold">Backend connection</h2>
      <p className="mt-1 text-sm text-navy/60">
        Phase 0 placeholder. Calls <code className="font-mono text-xs">GET /health</code> at{' '}
        <code className="font-mono text-xs">{API_URL || '(VITE_API_URL not set)'}</code>.
      </p>

      <div className="mt-5">
        {state.kind === 'loading' && (
          <div className="flex items-center gap-2 text-sm text-navy/60">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            <span>Checking the API…</span>
          </div>
        )}

        {state.kind === 'ok' && (
          <div className="flex items-start gap-3 rounded-lg bg-emerald-50 p-4 text-sm">
            <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" aria-hidden="true" />
            <div>
              <p className="font-medium text-emerald-900">API reachable</p>
              <pre className="mt-2 overflow-x-auto font-mono text-xs text-emerald-900/80">
                {JSON.stringify(state.data, null, 2)}
              </pre>
            </div>
          </div>
        )}

        {state.kind === 'error' && (
          <div className="flex items-start gap-3 rounded-lg bg-red-50 p-4 text-sm">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-red-600" aria-hidden="true" />
            <div>
              <p className="font-medium text-red-900">Could not reach the API</p>
              <p className="mt-1 text-red-900/80">{state.message}</p>
              <p className="mt-2 text-red-900/60">
                Start it with <code className="font-mono text-xs">npm run dev</code> from the repo
                root.
              </p>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
