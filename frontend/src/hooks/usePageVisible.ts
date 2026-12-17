/**
 * Whether the tab is in front.
 *
 * The polling interval is suspended while it is not (AGENTS.md rule 12 calls
 * this event-driven alerts with 5-second polling - never "real-time"). A laptop
 * left on the task board overnight should not keep hitting the API.
 */

import { useEffect, useState } from 'react';

export const POLL_INTERVAL_MS = 5_000;

export function usePageVisible(): boolean {
  const [visible, setVisible] = useState(() =>
    typeof document === 'undefined' ? true : document.visibilityState === 'visible',
  );

  useEffect(() => {
    const onChange = () => {
      setVisible(document.visibilityState === 'visible');
    };
    document.addEventListener('visibilitychange', onChange);
    return () => {
      document.removeEventListener('visibilitychange', onChange);
    };
  }, []);

  return visible;
}

/**
 * The refetch settings for anything that should keep itself current.
 * `false` rather than 0 is what TanStack Query reads as "stop polling".
 */
export function usePollingOptions(enabled = true): {
  refetchInterval: number | false;
  refetchIntervalInBackground: false;
} {
  const visible = usePageVisible();
  return {
    refetchInterval: enabled && visible ? POLL_INTERVAL_MS : false,
    refetchIntervalInBackground: false,
  };
}
