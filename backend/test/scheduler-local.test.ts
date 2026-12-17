/**
 * The local Scheduler adapter.
 *
 * It runs real timers, so every test here uses a once-a-second spec, unrefs the
 * timers and stops the scheduler afterwards. The point is the two promises the
 * adapter makes beyond "call it on a timer": a failing job must not take the API
 * down with it, and a slow job must not have a second copy started on top.
 */

import { afterEach, describe, expect, it } from 'vitest';
import { validate } from 'node-cron';
import {
  makeNodeCronScheduler,
  type NodeCronScheduler,
} from '../src/adapters/local/node-cron-scheduler.js';
import { JOBS } from '../src/core/jobs/index.js';

/** A second plus a margin, so one tick has certainly happened. */
const ONE_TICK_MS = 1_600;
const EVERY_SECOND = '* * * * * *';

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('cron specs', () => {
  it('every registered job has a spec node-cron accepts', () => {
    // A typo'd spec would otherwise mean a job that silently never runs.
    for (const job of JOBS) {
      expect(validate(job.cron), `${job.name}: ${job.cron}`).toBe(true);
    }
  });

  it('the specs are the ones the brief asked for', () => {
    const byName = Object.fromEntries(JOBS.map((j) => [j.name, j.cron]));
    expect(byName).toEqual({
      expireClaims: '* * * * *', // every minute
      updateWeather: '*/30 * * * *', // every 30 minutes
      checkShortages: '*/15 * * * *', // every 15 minutes
    });
  });
});

describe('NodeCronScheduler', () => {
  let scheduler: NodeCronScheduler | undefined;

  afterEach(async () => {
    await scheduler?.stop();
    scheduler = undefined;
  });

  function make(): NodeCronScheduler {
    const logs: string[] = [];
    scheduler = makeNodeCronScheduler({ log: (m) => logs.push(m), unref: true });
    return scheduler;
  }

  it('registers nothing until it is started', async () => {
    const s = make();
    let runs = 0;
    s.every(EVERY_SECOND, 'counter', async () => {
      runs += 1;
    });

    await wait(ONE_TICK_MS);
    // Registered but not started: buildApp must never set a timer going.
    expect(runs).toBe(0);
    expect(s.list()).toEqual([{ name: 'counter', spec: EVERY_SECOND, nextRun: null }]);
  });

  it('runs a job once started and reports its next run', async () => {
    const s = make();
    let runs = 0;
    s.every(EVERY_SECOND, 'counter', async () => {
      runs += 1;
    });

    s.start();
    await wait(ONE_TICK_MS);

    expect(runs).toBeGreaterThanOrEqual(1);
    expect(s.list()[0]?.nextRun).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it('a job that throws is logged, not rethrown, and the next tick still runs', async () => {
    const logs: string[] = [];
    scheduler = makeNodeCronScheduler({ log: (m) => logs.push(m), unref: true });

    let attempts = 0;
    scheduler.every(EVERY_SECOND, 'always-fails', async () => {
      attempts += 1;
      throw new Error('the weather service fell over');
    });

    scheduler.start();
    await wait(ONE_TICK_MS + 1_000);

    // The whole point: an unhandled rejection in here would be a dead API.
    expect(attempts).toBeGreaterThanOrEqual(2);
    expect(logs.some((l) => l.includes('always-fails') && l.includes('FAILED'))).toBe(true);
  });

  it('does not start a second copy of a job that is still running', async () => {
    const s = make();
    let started = 0;
    let concurrent = 0;
    let peak = 0;

    s.every(EVERY_SECOND, 'slow', async () => {
      started += 1;
      concurrent += 1;
      peak = Math.max(peak, concurrent);
      await wait(2_500); // deliberately longer than its own interval
      concurrent -= 1;
    });

    s.start();
    await wait(3_200);

    expect(started).toBeGreaterThanOrEqual(1);
    expect(peak).toBe(1);
  });

  it('stops cleanly and runs nothing afterwards', async () => {
    const s = make();
    let runs = 0;
    s.every(EVERY_SECOND, 'counter', async () => {
      runs += 1;
    });

    s.start();
    await wait(ONE_TICK_MS);
    const atStop = runs;
    expect(atStop).toBeGreaterThanOrEqual(1);

    await s.stop();
    await wait(ONE_TICK_MS);

    expect(runs).toBe(atStop);
    expect(s.list()).toEqual([]);
  });

  it('is safe to stop twice, which is what a double shutdown signal does', async () => {
    const s = make();
    s.every(EVERY_SECOND, 'counter', async () => {});
    s.start();

    await s.stop();
    await expect(s.stop()).resolves.toBeUndefined();
  });
});
