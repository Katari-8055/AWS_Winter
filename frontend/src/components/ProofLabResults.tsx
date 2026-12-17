/**
 * What the Proof Lab run proved. Every number here came back from the server.
 */

import { CheckCircle2, ShieldCheck, XCircle, Zap } from 'lucide-react';
import type { LabRunResult } from '../lib/proof-lab.js';
import type { PublicStats } from '../api/types.js';

export interface ProofLabResultsProps {
  result: LabRunResult;
  /** Lab stock after the burst, read back from the API. */
  stockAfter?: { available: number; reserved: number };
  /** The double-bookings counter either side of the run. */
  statsBefore?: PublicStats;
  statsAfter?: PublicStats;
}

function Figure({
  label,
  value,
  tone,
  icon: Icon,
}: {
  label: string;
  value: string;
  tone: 'good' | 'blocked' | 'bad' | 'plain';
  icon: typeof Zap;
}) {
  const style = {
    good: 'border-emerald-500/30 bg-emerald-50 text-emerald-900',
    blocked: 'border-amber/40 bg-amber/10 text-navy',
    bad: 'border-urgency-critical/30 bg-red-50 text-red-900',
    plain: 'border-navy/10 bg-white text-navy',
  }[tone];

  return (
    <div className={`rounded-xl border p-4 ${style}`}>
      <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide opacity-80">
        <Icon className="h-4 w-4" aria-hidden="true" />
        {label}
      </div>
      <p className="mt-1 text-3xl font-bold tabular-nums">{value}</p>
    </div>
  );
}

export function ProofLabResults({
  result,
  stockAfter,
  statsBefore,
  statsAfter,
}: ProofLabResultsProps) {
  const delta =
    statsBefore && statsAfter
      ? statsAfter.conflictsPrevented - statsBefore.conflictsPrevented
      : undefined;

  return (
    <section aria-labelledby="lab-results" className="space-y-4">
      <h3 id="lab-results" className="text-base font-semibold text-navy">
        What the server did
      </h3>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Figure
          label="Succeeded"
          value={String(result.successes)}
          tone="good"
          icon={CheckCircle2}
        />
        <Figure
          label="Refused (409)"
          value={String(result.conflicts)}
          tone="blocked"
          icon={ShieldCheck}
        />
        <Figure
          label="Stock left"
          value={stockAfter ? String(stockAfter.available) : '—'}
          tone="plain"
          icon={Zap}
        />
        <Figure
          label="Failed"
          value={String(result.errors)}
          tone={result.errors > 0 ? 'bad' : 'plain'}
          icon={XCircle}
        />
      </div>

      {delta === undefined ? null : (
        <p className="rounded-lg border border-navy/10 bg-ice/60 p-3 text-sm text-navy">
          Double-bookings prevented went from{' '}
          <strong className="tabular-nums">{statsBefore?.conflictsPrevented}</strong> to{' '}
          <strong className="tabular-nums">{statsAfter?.conflictsPrevented}</strong>, up{' '}
          <strong className="tabular-nums">{delta}</strong>.
        </p>
      )}

      {result.errors > 0 ? (
        <p className="rounded-lg border border-urgency-critical/30 bg-red-50 p-3 text-sm text-red-900">
          {result.errors} request{result.errors === 1 ? '' : 's'} did not reach the server. Those
          are network failures, not refusals, and they are counted separately above.
        </p>
      ) : null}

      <div className="overflow-x-auto rounded-xl border border-navy/10 bg-white">
        <table className="w-full text-left text-sm">
          <caption className="sr-only">
            Every claim attempt, in the order it was issued, with the server&apos;s answer.
          </caption>
          <thead className="bg-ice/70 text-xs uppercase tracking-wide text-navy/70">
            <tr>
              <th scope="col" className="px-3 py-2 font-semibold">
                #
              </th>
              <th scope="col" className="px-3 py-2 font-semibold">
                Result
              </th>
              <th scope="col" className="px-3 py-2 font-semibold">
                Status
              </th>
              <th scope="col" className="px-3 py-2 font-semibold">
                What the server said
              </th>
              <th scope="col" className="px-3 py-2 text-right font-semibold">
                Latency
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-navy/5">
            {result.attempts.map((a) => (
              <tr key={a.claimId}>
                <td className="px-3 py-2 tabular-nums text-navy/60">{a.index}</td>
                <td className="px-3 py-2">
                  {/* Icon AND word: never colour alone. */}
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-semibold ${
                      a.outcome === 'success'
                        ? 'bg-emerald-100 text-emerald-900'
                        : a.outcome === 'conflict'
                          ? 'bg-amber/20 text-navy'
                          : 'bg-red-100 text-red-900'
                    }`}
                  >
                    {a.outcome === 'success' ? (
                      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                    ) : a.outcome === 'conflict' ? (
                      <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                    ) : (
                      <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    {a.outcome === 'success'
                      ? 'Claimed'
                      : a.outcome === 'conflict'
                        ? 'Refused'
                        : 'Failed'}
                  </span>
                </td>
                <td className="px-3 py-2 tabular-nums text-navy/70">{a.status ?? '—'}</td>
                <td className="px-3 py-2 text-navy/80">{a.message}</td>
                <td className="px-3 py-2 text-right tabular-nums text-navy/70">{a.ms} ms</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <p className="text-xs text-navy/60">
        {result.attempts.length} claims fired together in {result.totalMs} ms. The browser opens a
        limited number of connections at once, so these are issued as fast as it can, not in the
        same instant - but each one is settled by its own database transaction, which is what
        decides the race.
      </p>
    </section>
  );
}
