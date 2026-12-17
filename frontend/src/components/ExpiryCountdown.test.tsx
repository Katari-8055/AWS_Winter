/**
 * The claim expiry countdown, on fake timers.
 */

import { render, screen, act } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ExpiryCountdown, formatRemaining } from './ExpiryCountdown.jsx';

const START = new Date('2026-12-16T12:00:00.000Z').getTime();

describe('formatRemaining', () => {
  it('pads seconds and drops them once there are hours', () => {
    expect(formatRemaining(65_000)).toBe('1m 05s');
    expect(formatRemaining(9_000)).toBe('0m 09s');
    expect(formatRemaining(3_900_000)).toBe('1h 05m');
  });

  it('never shows a negative time', () => {
    expect(formatRemaining(0)).toBe('Expired');
    expect(formatRemaining(-60_000)).toBe('Expired');
  });
});

describe('ExpiryCountdown', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(START);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('counts down once a second', () => {
    render(<ExpiryCountdown expiresAt={new Date(START + 10 * 60_000).toISOString()} />);
    expect(screen.getByText('Held for 10m 00s')).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(screen.getByText('Held for 9m 59s')).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(59_000);
    });
    expect(screen.getByText('Held for 9m 00s')).toBeInTheDocument();
  });

  it('switches to the expired wording and stays there', () => {
    render(<ExpiryCountdown expiresAt={new Date(START + 2000).toISOString()} />);
    expect(screen.getByText('Held for 0m 02s')).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(3000);
    });
    expect(screen.getByText('Hold expired')).toBeInTheDocument();

    // It must not wrap around into a fresh-looking countdown.
    act(() => {
      vi.advanceTimersByTime(60_000);
    });
    expect(screen.getByText('Hold expired')).toBeInTheDocument();
  });

  it('renders an already-expired claim as expired without waiting a tick', () => {
    render(<ExpiryCountdown expiresAt={new Date(START - 60_000).toISOString()} />);
    expect(screen.getByText('Hold expired')).toBeInTheDocument();
  });

  it('announces politely, so a per-second tick cannot hijack a screen reader', () => {
    render(<ExpiryCountdown expiresAt={new Date(START + 60_000).toISOString()} />);
    expect(screen.getByText(/Held for/)).toHaveAttribute('aria-live', 'polite');
  });

  it('stops its timer when unmounted', () => {
    const { unmount } = render(
      <ExpiryCountdown expiresAt={new Date(START + 600_000).toISOString()} />,
    );
    expect(vi.getTimerCount()).toBeGreaterThan(0);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});
