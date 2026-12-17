/** node-cron locally, EventBridge on AWS. */
export interface Scheduler {
  /** Registers a recurring job. `spec` is a cron expression. */
  every(spec: string, name: string, job: () => Promise<void>): void;
  start(): void;
  stop(): Promise<void>;
}
