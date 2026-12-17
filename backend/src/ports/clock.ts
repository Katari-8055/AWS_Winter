/** Time as a capability, so every time-dependent rule is testable. */
export interface Clock {
  /** Milliseconds since epoch. */
  now(): number;
  /** ISO-8601 string of the current instant. Used in sort keys, so always UTC. */
  nowIso(): string;
}
