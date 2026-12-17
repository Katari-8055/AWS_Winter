/**
 * node-cron implementation of the Scheduler port. EventBridge replaces it on AWS.
 *
 * Two things matter here beyond "call the function on a timer":
 *
 *  - noOverlap. The expiry sweep runs every minute; if one sweep is slow, a
 *    second must not start on top of it. Overlapping sweeps are not dangerous
 *    (every write is conditional) but they are wasted work and confusing logs.
 *  - A job must never kill the process. An unhandled rejection inside a cron
 *    callback is a crashed API, so every run is wrapped.
 */

import { createTask, type ScheduledTask } from 'node-cron';
import type { Scheduler } from '../../ports/scheduler.js';

export interface NodeCronSchedulerOptions {
  log?: (message: string, detail?: unknown) => void;
  /** Keeps the timers from holding the process open. */
  unref?: boolean;
}

interface Registered {
  name: string;
  spec: string;
  task: ScheduledTask;
}

export class NodeCronScheduler implements Scheduler {
  private readonly tasks: Registered[] = [];
  private readonly log: (message: string, detail?: unknown) => void;
  private readonly unref: boolean;
  private started = false;

  constructor(opts: NodeCronSchedulerOptions = {}) {
    this.log = opts.log ?? (() => {});
    this.unref = opts.unref ?? false;
  }

  every(spec: string, name: string, job: () => Promise<void>): void {
    const task = createTask(
      spec,
      async () => {
        const startedAt = Date.now();
        try {
          await job();
          this.log(`[job] ${name} finished in ${Date.now() - startedAt}ms`);
        } catch (err) {
          // Swallowed deliberately: a failing job is a logged incident, not a
          // reason for the API to stop answering requests.
          this.log(`[job] ${name} FAILED after ${Date.now() - startedAt}ms`, err);
        }
      },
      { name, noOverlap: true, ...(this.unref ? { unref: true } : {}) },
    );

    this.tasks.push({ name, spec, task });
    if (this.started) void task.start();
  }

  start(): void {
    this.started = true;
    for (const { name, spec, task } of this.tasks) {
      void task.start();
      this.log(`[job] ${name} scheduled (${spec})`);
    }
  }

  async stop(): Promise<void> {
    this.started = false;
    for (const { task } of this.tasks) {
      await task.stop();
      await task.destroy();
    }
    this.tasks.length = 0;
  }

  /** What is registered, for the admin surface and the startup log. */
  list(): { name: string; spec: string; nextRun: string | null }[] {
    return this.tasks.map(({ name, spec, task }) => ({
      name,
      spec,
      nextRun: task.getNextRun()?.toISOString() ?? null,
    }));
  }
}

export function makeNodeCronScheduler(opts: NodeCronSchedulerOptions = {}): NodeCronScheduler {
  return new NodeCronScheduler(opts);
}
