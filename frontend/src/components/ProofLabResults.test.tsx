/**
 * The Proof Lab summary. These assertions are about honesty as much as layout:
 * the panel must report what the server returned and nothing more.
 */

import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ProofLabResults } from './ProofLabResults.jsx';
import type { LabAttempt, LabRunResult } from '../lib/proof-lab.js';
import type { PublicStats } from '../api/types.js';

const attempt = (over: Partial<LabAttempt> & { index: number }): LabAttempt => ({
  claimId: `claim-${over.index}`,
  status: 409,
  outcome: 'conflict',
  message: 'Someone just claimed this bundle.',
  ms: 40 + over.index,
  ...over,
});

/** The run the demo is built around: 1 winner, 19 refusals. */
const classicRun = (): LabRunResult => {
  const attempts: LabAttempt[] = [
    attempt({ index: 1, status: 201, outcome: 'success', message: 'Claimed 10.', ms: 31 }),
    ...Array.from({ length: 19 }, (_, i) => attempt({ index: i + 2 })),
  ];
  return { via: 'browser', attempts, successes: 1, conflicts: 19, errors: 0, totalMs: 212 };
};

const stats = (conflictsPrevented: number): PublicStats => ({
  itemsDelivered: 0,
  conflictsPrevented,
  openCritical: 2,
  peopleHelped: 0,
  openRequests: 4,
  weatherMode: 'mock',
  generatedAt: '2026-12-16T12:00:00.000Z',
  sampleData: true,
});

describe('ProofLabResults', () => {
  it('reports 1 success and 19 refusals with the stock left at zero', () => {
    render(<ProofLabResults result={classicRun()} stockAfter={{ available: 0, reserved: 10 }} />);

    const succeeded = screen.getByText('Succeeded').closest('div')?.parentElement;
    expect(within(succeeded as HTMLElement).getByText('1')).toBeInTheDocument();

    const refused = screen.getByText('Refused (409)').closest('div')?.parentElement;
    expect(within(refused as HTMLElement).getByText('19')).toBeInTheDocument();

    const left = screen.getByText('Stock left').closest('div')?.parentElement;
    expect(within(left as HTMLElement).getByText('0')).toBeInTheDocument();
  });

  it('shows the double-bookings counter moving by 19', () => {
    render(
      <ProofLabResults
        result={classicRun()}
        statsBefore={stats(3)}
        statsAfter={stats(22)}
        stockAfter={{ available: 0, reserved: 10 }}
      />,
    );

    const line = screen.getByText(/Double-bookings prevented went from/);
    expect(line).toHaveTextContent('from 3 to 22');
    expect(line).toHaveTextContent('up 19');
  });

  it('says nothing about the counter when it was not measured', () => {
    render(<ProofLabResults result={classicRun()} />);
    expect(screen.queryByText(/Double-bookings prevented went from/)).not.toBeInTheDocument();
    // And it does not invent a stock figure it was never given.
    const left = screen.getByText('Stock left').closest('div')?.parentElement;
    expect(within(left as HTMLElement).getByText('—')).toBeInTheDocument();
  });

  it('lists every attempt with its status, the server message and a latency', () => {
    render(<ProofLabResults result={classicRun()} />);

    const rows = screen.getAllByRole('row').slice(1); // drop the header
    expect(rows).toHaveLength(20);

    expect(within(rows[0] as HTMLElement).getByText('Claimed')).toBeInTheDocument();
    expect(within(rows[0] as HTMLElement).getByText('201')).toBeInTheDocument();
    expect(within(rows[0] as HTMLElement).getByText('31 ms')).toBeInTheDocument();

    expect(within(rows[1] as HTMLElement).getByText('Refused')).toBeInTheDocument();
    expect(within(rows[1] as HTMLElement).getByText('409')).toBeInTheDocument();
    expect(screen.getAllByText('Refused')).toHaveLength(19);
  });

  it('counts a network failure separately from a refusal and says so', () => {
    /*
     * A dropped request is NOT proof of anything. Folding it into the 409s
     * would overstate what the transaction actually prevented.
     */
    const result: LabRunResult = {
      via: 'browser',
      attempts: [
        attempt({ index: 1, status: 201, outcome: 'success', message: 'Claimed 10.' }),
        ...Array.from({ length: 18 }, (_, i) => attempt({ index: i + 2 })),
        attempt({
          index: 20,
          status: undefined,
          outcome: 'error',
          message: 'Could not reach the API.',
        }),
      ],
      successes: 1,
      conflicts: 18,
      errors: 1,
      totalMs: 300,
    };

    render(<ProofLabResults result={result} />);

    const failed = screen.getByText('Failed', { selector: 'div' }).closest('div')?.parentElement;
    expect(within(failed as HTMLElement).getByText('1')).toBeInTheDocument();
    expect(
      screen.getByText(/did not reach the server. Those are network failures, not refusals/),
    ).toBeInTheDocument();
  });

  it('does not claim the requests were simultaneous', () => {
    render(<ProofLabResults result={classicRun()} />);
    expect(screen.getByText(/not in the same instant/)).toBeInTheDocument();
    expect(screen.getByText(/20 claims fired together in 212 ms/)).toBeInTheDocument();
  });
});
