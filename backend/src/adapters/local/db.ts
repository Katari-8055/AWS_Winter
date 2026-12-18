/**
 * DynamoDB adapter implementing the Db port.
 *
 * Despite living in adapters/local it speaks the real DynamoDB API, so the same
 * class serves DynamoDB Local (endpoint set) and AWS DynamoDB (endpoint unset).
 */

import { DynamoDBClient, TransactionCanceledException } from '@aws-sdk/client-dynamodb';
import {
  BatchGetCommand,
  BatchWriteCommand,
  DeleteCommand,
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  QueryCommand,
  ScanCommand,
  TransactWriteCommand,
  UpdateCommand,
} from '@aws-sdk/lib-dynamodb';
import {
  ConditionFailedError,
  TransactionConflictError,
  type BatchOp,
  type Condition,
  type Db,
  type DbItem,
  type GetOptions,
  type Key,
  type Mutation,
  type QueryResult,
  type QuerySpec,
  type TransactOp,
} from '../../ports/db.js';
import { ExpressionBuilder } from './expressions.js';
import { createTableIfNotExists, deleteTableIfExists } from './table.js';

export interface DynamoDbOptions {
  tableName: string;
  region: string;
  /** Set for DynamoDB Local; leave undefined on AWS so the SDK resolves the endpoint. */
  endpoint?: string;
  /** Dummy credentials for DynamoDB Local; omit on AWS to use the role. */
  credentials?: { accessKeyId: string; secretAccessKey: string };
}

const MAX_BATCH_WRITE = 25;
const MAX_BATCH_GET = 100;

export function createDynamoClient(opts: DynamoDbOptions): DynamoDBClient {
  return new DynamoDBClient({
    region: opts.region,
    ...(opts.endpoint ? { endpoint: opts.endpoint } : {}),
    ...(opts.credentials ? { credentials: opts.credentials } : {}),
  });
}

export function createDocumentClient(client: DynamoDBClient): DynamoDBDocumentClient {
  return DynamoDBDocumentClient.from(client, {
    marshallOptions: { removeUndefinedValues: true, convertClassInstanceToMap: false },
    unmarshallOptions: { wrapNumbers: false },
  });
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/**
 * Runs tasks with a bounded number in flight.
 *
 * Batch writes were strictly sequential, which made `deleteAll` (scan then
 * delete, 25 items a call) slow enough to time out when several test files
 * shared one DynamoDB Local process. Bounded rather than unbounded so a large
 * reset cannot open hundreds of sockets at once.
 */
async function mapWithConcurrency<T>(
  items: T[],
  limit: number,
  task: (item: T) => Promise<void>,
): Promise<void> {
  if (items.length === 0) return;
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    for (;;) {
      const index = next++;
      const item = items[index];
      if (item === undefined) return;
      await task(item);
    }
  });
  await Promise.all(workers);
}

const WRITE_CONCURRENCY = 6;

export class DynamoDb implements Db {
  readonly tableName: string;
  readonly client: DynamoDBClient;
  readonly doc: DynamoDBDocumentClient;

  constructor(opts: DynamoDbOptions) {
    this.tableName = opts.tableName;
    this.client = createDynamoClient(opts);
    this.doc = createDocumentClient(this.client);
  }

  /** Idempotent; safe on every boot and in test setup. */
  async ensureTable(): Promise<boolean> {
    return createTableIfNotExists(this.client, this.tableName);
  }

  /** Test teardown only. */
  async dropTable(): Promise<void> {
    await deleteTableIfExists(this.client, this.tableName);
  }

  destroy(): void {
    this.doc.destroy();
  }

  async get<T = DbItem>(key: Key, options: GetOptions = {}): Promise<T | undefined> {
    const res = await this.doc.send(
      new GetCommand({
        TableName: this.tableName,
        Key: key,
        // Default true: see GetOptions. DynamoDB Local ignores the flag (it is
        // always consistent); real DynamoDB does not.
        ConsistentRead: options.consistent !== false,
      }),
    );
    return res.Item as T | undefined;
  }

  async put(item: DbItem, condition?: Condition): Promise<void> {
    const b = new ExpressionBuilder();
    const conditionExpression = condition ? b.condition(condition) : undefined;
    try {
      await this.doc.send(
        new PutCommand({
          TableName: this.tableName,
          Item: item,
          ...(conditionExpression
            ? {
                ConditionExpression: conditionExpression,
                ExpressionAttributeNames: b.attrNames(),
                ExpressionAttributeValues: b.attrValues(),
              }
            : {}),
        }),
      );
    } catch (err) {
      throw mapConditionError(err, 'put');
    }
  }

  async update(key: Key, mutation: Mutation, condition?: Condition): Promise<void> {
    const b = new ExpressionBuilder();
    const updateExpression = b.update(mutation);
    const conditionExpression = condition ? b.condition(condition) : undefined;
    try {
      await this.doc.send(
        new UpdateCommand({
          TableName: this.tableName,
          Key: key,
          UpdateExpression: updateExpression,
          ...(conditionExpression ? { ConditionExpression: conditionExpression } : {}),
          ExpressionAttributeNames: b.attrNames(),
          ExpressionAttributeValues: b.attrValues(),
        }),
      );
    } catch (err) {
      throw mapConditionError(err, 'update');
    }
  }

  async delete(key: Key, condition?: Condition): Promise<void> {
    const b = new ExpressionBuilder();
    const conditionExpression = condition ? b.condition(condition) : undefined;
    try {
      await this.doc.send(
        new DeleteCommand({
          TableName: this.tableName,
          Key: key,
          ...(conditionExpression
            ? {
                ConditionExpression: conditionExpression,
                ExpressionAttributeNames: b.attrNames(),
                ExpressionAttributeValues: b.attrValues(),
              }
            : {}),
        }),
      );
    } catch (err) {
      throw mapConditionError(err, 'delete');
    }
  }

  async query<T = DbItem>(spec: QuerySpec): Promise<QueryResult<T>> {
    if (spec.index && spec.consistent) {
      // AWS would reject this at runtime; failing here keeps the mistake local.
      throw new Error(`A consistent read is not possible on ${spec.index}: GSIs are eventually consistent.`);
    }
    const pkAttr = spec.index ? `${spec.index}PK` : 'PK';
    const skAttr = spec.index ? `${spec.index}SK` : 'SK';

    const b = new ExpressionBuilder();
    const pkName = b.name(pkAttr);
    const pkValue = b.value(spec.pk);
    let keyExpression = `${pkName} = ${pkValue}`;

    if (spec.sk) {
      const skName = b.name(skAttr);
      switch (spec.sk.op) {
        case 'beginsWith':
          keyExpression += ` AND begins_with(${skName}, ${b.value(spec.sk.value)})`;
          break;
        case 'eq':
          keyExpression += ` AND ${skName} = ${b.value(spec.sk.value)}`;
          break;
        case 'lt':
          keyExpression += ` AND ${skName} < ${b.value(spec.sk.value)}`;
          break;
        case 'lte':
          keyExpression += ` AND ${skName} <= ${b.value(spec.sk.value)}`;
          break;
        case 'gt':
          keyExpression += ` AND ${skName} > ${b.value(spec.sk.value)}`;
          break;
        case 'gte':
          keyExpression += ` AND ${skName} >= ${b.value(spec.sk.value)}`;
          break;
        case 'between':
          keyExpression += ` AND ${skName} BETWEEN ${b.value(spec.sk.from)} AND ${b.value(spec.sk.to)}`;
          break;
      }
    }

    const res = await this.doc.send(
      new QueryCommand({
        TableName: this.tableName,
        ...(spec.index ? { IndexName: spec.index } : {}),
        KeyConditionExpression: keyExpression,
        ExpressionAttributeNames: b.attrNames(),
        ExpressionAttributeValues: b.attrValues(),
        ...(spec.limit ? { Limit: spec.limit } : {}),
        ...(spec.consistent ? { ConsistentRead: true } : {}),
        ScanIndexForward: spec.ascending !== false,
        ...(spec.startKey ? { ExclusiveStartKey: spec.startKey } : {}),
      }),
    );

    return {
      items: (res.Items ?? []) as T[],
      ...(res.LastEvaluatedKey ? { nextKey: res.LastEvaluatedKey } : {}),
    };
  }

  async queryAll<T = DbItem>(spec: Omit<QuerySpec, 'startKey'>): Promise<T[]> {
    const all: T[] = [];
    let startKey: Record<string, unknown> | undefined;
    do {
      const page: QueryResult<T> = await this.query<T>({
        ...spec,
        ...(startKey ? { startKey } : {}),
      });
      all.push(...page.items);
      startKey = page.nextKey;
      if (spec.limit && all.length >= spec.limit) return all.slice(0, spec.limit);
    } while (startKey);
    return all;
  }

  async batchGet<T = DbItem>(keys: Key[]): Promise<T[]> {
    if (keys.length === 0) return [];
    const out: T[] = [];
    for (const group of chunk(keys, MAX_BATCH_GET)) {
      let request: Record<string, { Keys: Record<string, unknown>[] }> = {
        [this.tableName]: { Keys: group as unknown as Record<string, unknown>[] },
      };
      for (let attempt = 0; attempt < 8; attempt++) {
        const res = await this.doc.send(new BatchGetCommand({ RequestItems: request }));
        out.push(...(((res.Responses ?? {})[this.tableName] ?? []) as T[]));
        const unprocessed = res.UnprocessedKeys ?? {};
        if (!unprocessed[this.tableName]?.Keys?.length) break;
        request = unprocessed as typeof request;
        await sleep(25 * 2 ** attempt);
      }
    }
    return out;
  }

  async batchWrite(ops: BatchOp[]): Promise<void> {
    if (ops.length === 0) return;

    await mapWithConcurrency(chunk(ops, MAX_BATCH_WRITE), WRITE_CONCURRENCY, async (group) => {
      let request: Record<string, unknown[]> = {
        [this.tableName]: group.map((op) =>
          op.kind === 'put'
            ? { PutRequest: { Item: op.item } }
            : { DeleteRequest: { Key: op.key } },
        ),
      };
      for (let attempt = 0; attempt < 8; attempt++) {
        const res = await this.doc.send(new BatchWriteCommand({ RequestItems: request as never }));
        const unprocessed = res.UnprocessedItems ?? {};
        const remaining = unprocessed[this.tableName] ?? [];
        if (remaining.length === 0) return;
        request = unprocessed as typeof request;
        await sleep(25 * 2 ** attempt);
      }
      throw new Error('batchWrite could not drain unprocessed items');
    });
  }

  async transactWrite(ops: TransactOp[]): Promise<void> {
    if (ops.length === 0) return;

    const items = ops.map((op) => {
      const b = new ExpressionBuilder();
      switch (op.kind) {
        case 'put': {
          const cond = op.condition ? b.condition(op.condition) : undefined;
          return {
            Put: {
              TableName: this.tableName,
              Item: op.item,
              ...(cond ? { ConditionExpression: cond } : {}),
              ...(b.attrNames() ? { ExpressionAttributeNames: b.attrNames() } : {}),
              ...(b.attrValues() ? { ExpressionAttributeValues: b.attrValues() } : {}),
            },
          };
        }
        case 'update': {
          const updateExpression = b.update(op.mutation);
          const cond = op.condition ? b.condition(op.condition) : undefined;
          return {
            Update: {
              TableName: this.tableName,
              Key: op.key,
              UpdateExpression: updateExpression,
              ...(cond ? { ConditionExpression: cond } : {}),
              ...(b.attrNames() ? { ExpressionAttributeNames: b.attrNames() } : {}),
              ...(b.attrValues() ? { ExpressionAttributeValues: b.attrValues() } : {}),
            },
          };
        }
        case 'delete': {
          const cond = op.condition ? b.condition(op.condition) : undefined;
          return {
            Delete: {
              TableName: this.tableName,
              Key: op.key,
              ...(cond ? { ConditionExpression: cond } : {}),
              ...(b.attrNames() ? { ExpressionAttributeNames: b.attrNames() } : {}),
              ...(b.attrValues() ? { ExpressionAttributeValues: b.attrValues() } : {}),
            },
          };
        }
        case 'check': {
          const cond = b.condition(op.condition);
          return {
            ConditionCheck: {
              TableName: this.tableName,
              Key: op.key,
              ConditionExpression: cond,
              ...(b.attrNames() ? { ExpressionAttributeNames: b.attrNames() } : {}),
              ...(b.attrValues() ? { ExpressionAttributeValues: b.attrValues() } : {}),
            },
          };
        }
      }
    });

    try {
      await this.doc.send(new TransactWriteCommand({ TransactItems: items as never }));
    } catch (err) {
      throw mapConditionError(err, 'transactWrite');
    }
  }

  /** Scan + batch delete. Reset and tests only; never on a request path. */
  async deleteAll(): Promise<void> {
    // Collect every key first, then delete in bounded-parallel batches. Deleting
    // page by page serialised the whole wipe behind the scan.
    const keys: Key[] = [];
    let startKey: Record<string, unknown> | undefined;
    do {
      const res = await this.doc.send(
        new ScanCommand({
          TableName: this.tableName,
          ProjectionExpression: 'PK, SK',
          ...(startKey ? { ExclusiveStartKey: startKey } : {}),
        }),
      );
      keys.push(...((res.Items ?? []) as Key[]));
      startKey = res.LastEvaluatedKey;
    } while (startKey);

    await this.batchWrite(keys.map((key) => ({ kind: 'delete' as const, key })));
  }
}

/**
 * Turns DynamoDB's rejection into a domain error.
 *
 * For a transaction, CancellationReasons is positional: index i maps to ops[i],
 * which is how Phase 2 will tell "out of stock" from "request already covered".
 */
function mapConditionError(err: unknown, operation: string): unknown {
  if (err instanceof TransactionCanceledException) {
    const reasons = (err.CancellationReasons ?? []).map((r) => r.Code ?? null);
    // A definitive business answer wins over a race: if any condition failed, the
    // caller must not retry, because the same transaction would fail again.
    if (reasons.some((r) => r === 'ConditionalCheckFailed')) {
      return new ConditionFailedError(`${operation} rejected: a condition failed`, reasons);
    }
    if (reasons.some((r) => r === 'TransactionConflict')) {
      return new TransactionConflictError(`${operation} lost a race; retry`, reasons);
    }
    return new ConditionFailedError(`${operation} cancelled: ${reasons.join(', ')}`, reasons);
  }
  if (
    typeof err === 'object' &&
    err !== null &&
    'name' in err &&
    (err as { name: string }).name === 'ConditionalCheckFailedException'
  ) {
    return new ConditionFailedError(`${operation} rejected: condition failed`, [
      'ConditionalCheckFailed',
    ]);
  }
  return err;
}

export function makeDynamoDb(opts: DynamoDbOptions): DynamoDb {
  return new DynamoDb(opts);
}
