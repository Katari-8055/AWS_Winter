/** Identifier generation as a capability, so tests can make ids deterministic. */
export interface IdGen {
  /** A lexicographically sortable unique id (ULID in production adapters). */
  next(): string;
}
