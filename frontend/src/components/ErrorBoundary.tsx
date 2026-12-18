/**
 * The last line of defence. A render-time bug should cost a judge one screen,
 * not the whole demo, so this offers a way back rather than a blank page.
 */

import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertOctagon } from 'lucide-react';

interface Props {
  children: ReactNode;
}
interface State {
  error: Error | null;
}

export class ErrorBoundary extends Component<Props, State> {
  override state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    // Kept in the console on purpose: a demo has no error reporter, and the
    // component stack is what makes a crash diagnosable afterwards.
    console.error('Unhandled UI error', error, info.componentStack);
  }

  override render(): ReactNode {
    const { error } = this.state;
    if (!error) return this.props.children;

    return (
      <div className="mx-auto max-w-lg px-6 py-16 text-center">
        <AlertOctagon className="mx-auto h-12 w-12 text-urgency-critical" aria-hidden="true" />
        <h1 className="mt-4 text-xl font-semibold text-navy">This screen stopped working</h1>
        <p className="mt-2 text-sm text-navy/70">
          Nothing was lost: every claim and delivery lives on the server, not in this page.
        </p>
        <p className="mt-4 rounded-control border border-line bg-surface p-3 text-left font-mono text-xs text-ink-soft">
          {error.message}
        </p>
        <button
          type="button"
          onClick={() => {
            this.setState({ error: null });
          }}
          className="mt-6 min-h-[44px] rounded-control bg-amber px-5 py-2.5 font-bold text-navy transition hover:brightness-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-navy"
        >
          Try this screen again
        </button>
      </div>
    );
  }
}
