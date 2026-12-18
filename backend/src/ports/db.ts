/**
 * The Db port.
 *
 * Deliberately narrow: it exposes exactly the DynamoDB capabilities the domain needs
 * (single-table keys, conditional writes, one-shot transactions) without leaking the
 * AWS SDK into core. Phase 6 implements the same interface against real DynamoDB and
 * re-runs the identical contract suite (backend/test/db-contract.ts).
 */

export interface Key {
  PK: string;
  SK: string;
}

export type DbItem = Record<string, unknown> & Key;

export type GsiName = 'GSI1' | 'GSI2' | 'GSI3' | 'GSI4';

/** Condition expressions, as a closed set the adapter compiles. */
export type Condition =
  | { op: 'attributeNotExists'; path: string }
  | { op: 'attributeExists'; path: string }
  | { op: 'eq'; path: string; value: unknown }
  | { op: 'ne'; path: string; value: unknown }
  | { op: 'gte'; path: string; value: number }
  | { op: 'lte'; path: string; value: number }
  | { op: 'lt'; path: string; value: number }
  | { op: 'gt'; path: string; value: number }
  | { op: 'and'; conditions: Condition[] }
  | { op: 'or'; conditions: Condition[] };

export interface Mutation {
  /** Attributes to overwrite. */
  set?: Record<string, unknown>;
  /** Numeric deltas applied atomically (DynamoDB ADD). */
  add?: Record<string, number>;
  /** Attribute paths to remove. Used to drop sparse GSI keys. */
  remove?: string[];
}

export interface QuerySpec {
  index?: GsiName;
  /** Partition key value for the table or the chosen index. */
  pk: string;
  /** Sort-key predicate. Omit to read the whole partition. */
  sk?:
    | { op: 'beginsWith'; value: string }
    | { op: 'eq'; value: string }
    | { op: 'lt'; value: string }
    | { op: 'lte'; value: string }
    | { op: 'gt'; value: string }
    | { op: 'gte'; value: string }
    | { op: 'between'; from: string; to: string };
  limit?: number;
  /** Default true (ascending). False reads newest-first for time-ordered sort keys. */
  ascending?: boolean;
  startKey?: Record<string, unknown>;
  /**
   * Strongly consistent read. Base table only: DynamoDB offers no consistent
   * reads on a global secondary index, and the adapter refuses the combination.
   */
  consistent?: boolean;
}

export interface GetOptions {
  /**
   * Default TRUE. Real DynamoDB defaults GetItem to eventually consistent, and
   * almost every get here feeds a conditional write (pre-flight BLOCKER 2).
   * Opt out only for a read that decides nothing.
   */
  consistent?: boolean;
}

export interface QueryResult<T = DbItem> {
  items: T[];
  /** Present when more pages remain. */
  nextKey?: Record<string, unknown>;
}

export type TransactOp =
  | { kind: 'put'; item: DbItem; condition?: Condition }
  | { kind: 'update'; key: Key; mutation: Mutation; condition?: Condition }
  | { kind: 'delete'; key: Key; condition?: Condition }
  | { kind: 'check'; key: Key; condition: Condition };

export type BatchOp = { kind: 'put'; item: DbItem } | { kind: 'delete'; key: Key };

/**
 * Thrown when a conditional write or a transaction is rejected.
 * `reasons` is positional for transactWrite: index i corresponds to ops[i],
 * so callers can tell "no stock left" from "someone else claimed it first".
 */
export class ConditionFailedError extends Error {
  readonly reasons: (string | null)[];
  constructor(message: string, reasons: (string | null)[] = []) {
    super(message);
    this.name = 'ConditionFailedError';
    this.reasons = reasons;
  }
}

/**
 * The write lost a race with another transaction on the same item and MAY SUCCEED
 * IF RETRIED. Distinct from ConditionFailedError, which is a definitive business
 * answer ("no stock left") and must never be retried.
 *
 * Real DynamoDB raises this under contention; DynamoDB Local usually serialises
 * instead and returns a condition failure, so the retry path is covered by a unit
 * test with a fake Db rather than by the integration suite.
 */
export class TransactionConflictError extends Error {
  readonly reasons: (string | null)[];
  constructor(message: string, reasons: (string | null)[] = []) {
    super(message);
    this.name = 'TransactionConflictError';
    this.reasons = reasons;
  }
}

export interface Db {
  /** Strongly consistent unless `{ consistent: false }` is passed. */
  get<T = DbItem>(key: Key, options?: GetOptions): Promise<T | undefined>;
  put(item: DbItem, condition?: Condition): Promise<void>;
  update(key: Key, mutation: Mutation, condition?: Condition): Promise<void>;
  delete(key: Key, condition?: Condition): Promise<void>;
  query<T = DbItem>(spec: QuerySpec): Promise<QueryResult<T>>;
  /** All matching items, following pagination. Convenience over query. */
  queryAll<T = DbItem>(spec: Omit<QuerySpec, 'startKey'>): Promise<T[]>;
  batchGet<T = DbItem>(keys: Key[]): Promise<T[]>;
  batchWrite(ops: BatchOp[]): Promise<void>;
  /** One atomic transaction. Rejects with ConditionFailedError if any condition fails. */
  transactWrite(ops: TransactOp[]): Promise<void>;
  /** Removes every item in the table. Test and reset only. */
  deleteAll(): Promise<void>;
}
