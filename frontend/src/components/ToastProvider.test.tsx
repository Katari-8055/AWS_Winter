/**
 * A backlog of alerts must not bury the page.
 *
 * The admin dashboard was covered top to bottom by seven stacked shortage
 * toasts: polling is suspended while the tab is hidden, so one refetch can
 * deliver every alert written since the tab was last looked at.
 */

import { describe, expect, it } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { ToastProvider, useToast } from './ToastProvider.jsx';

/** Exposes `push` so a test can drive the provider the way the bell does. */
function Harness({ onReady }: { onReady: (push: ReturnType<typeof useToast>['push']) => void }) {
  const { push } = useToast();
  onReady(push);
  return null;
}

function mount() {
  let push!: ReturnType<typeof useToast>['push'];
  render(
    <ToastProvider>
      <Harness
        onReady={(p) => {
          push = p;
        }}
      />
    </ToastProvider>,
  );
  return { push: (message: string) => act(() => push(message, 'warning')) };
}

describe('ToastProvider', () => {
  it('shows at most three at once, keeping the newest', () => {
    const { push } = mount();
    for (const n of [1, 2, 3, 4, 5, 6, 7]) push(`Alert ${n}`);

    expect(screen.queryByText('Alert 1')).not.toBeInTheDocument();
    expect(screen.queryByText('Alert 4')).not.toBeInTheDocument();
    expect(screen.getByText('Alert 5')).toBeInTheDocument();
    expect(screen.getByText('Alert 6')).toBeInTheDocument();
    expect(screen.getByText('Alert 7')).toBeInTheDocument();
  });

  it('does not stack the same message twice', () => {
    const { push } = mount();
    // Two sweeps alerting the same request wrote the identical sentence twice.
    push('CRITICAL: Okhla Night Shelter (sample) still needs 50 blankets.');
    push('CRITICAL: Okhla Night Shelter (sample) still needs 50 blankets.');

    expect(screen.getAllByText(/Okhla Night Shelter/)).toHaveLength(1);
  });
});
