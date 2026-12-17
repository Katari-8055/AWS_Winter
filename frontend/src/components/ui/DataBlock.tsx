/**
 * Loading, error, empty, content - for every data block on every screen.
 *
 * Each page used to repeat the same four-branch ternary, which is how a branch
 * gets forgotten. This takes a TanStack query's state and renders exactly one
 * of the four, so "every block handles all three states" is structural rather
 * than a thing to remember.
 */

import type { ReactNode } from 'react';
import { ErrorText } from '../ErrorText.jsx';

export interface BlockState {
  isPending: boolean;
  isError: boolean;
  error: unknown;
  /** Offered as Retry when present. */
  refetch?: () => unknown;
}

export function DataBlock({
  state,
  skeleton,
  empty,
  isEmpty = false,
  children,
}: {
  state: BlockState;
  /** Stands in for the shape of what is coming. */
  skeleton: ReactNode;
  /** Shown when the request succeeded and there is simply nothing to show. */
  empty?: ReactNode;
  isEmpty?: boolean;
  children: ReactNode;
}) {
  if (state.isPending) return <>{skeleton}</>;
  if (state.isError) {
    return (
      <ErrorText
        error={state.error}
        {...(state.refetch
          ? {
              onRetry: () => {
                void state.refetch?.();
              },
            }
          : {})}
      />
    );
  }
  if (isEmpty && empty) return <>{empty}</>;
  return <>{children}</>;
}
