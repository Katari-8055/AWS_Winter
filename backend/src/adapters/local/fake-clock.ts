import type { Clock } from '../../ports/clock.js';

/**
 * Controllable clock for tests. Lives with the adapters, not the ports:
 * ports stay interface-only, and a fake is just another implementation.
 */
export class FakeClock implements Clock {
  private ms: number;

  constructor(start: string | number | Date = '2026-12-16T00:00:00.000Z') {
    this.ms = start instanceof Date ? start.getTime() : new Date(start).getTime();
    if (Number.isNaN(this.ms)) throw new Error(`FakeClock: invalid start ${String(start)}`);
  }

  now(): number {
    return this.ms;
  }

  nowIso(): string {
    return new Date(this.ms).toISOString();
  }

  advanceMs(ms: number): this {
    this.ms += ms;
    return this;
  }

  advanceMinutes(minutes: number): this {
    return this.advanceMs(minutes * 60_000);
  }

  advanceHours(hours: number): this {
    return this.advanceMs(hours * 3_600_000);
  }

  set(at: string | number | Date): this {
    this.ms = at instanceof Date ? at.getTime() : new Date(at).getTime();
    return this;
  }
}
