/**
 * Table definition and idempotent creation.
 *
 * DynamoDB Local builds indexes instantly; real DynamoDB backfills them asynchronously.
 * createTableIfNotExists waits for the table AND every GSI to reach ACTIVE so the AWS
 * phase behaves the same as the local one.
 */

import {
  CreateTableCommand,
  DescribeTableCommand,
  DeleteTableCommand,
  type DynamoDBClient,
  ResourceInUseException,
  ResourceNotFoundException,
  UpdateTimeToLiveCommand,
  waitUntilTableExists,
} from '@aws-sdk/client-dynamodb';

export const GSI_NAMES = ['GSI1', 'GSI2', 'GSI3', 'GSI4'] as const;
export type GsiName = (typeof GSI_NAMES)[number];

export const TTL_ATTRIBUTE = 'ttl';

export function tableDefinition(tableName: string) {
  return {
    TableName: tableName,
    BillingMode: 'PAY_PER_REQUEST' as const,
    AttributeDefinitions: [
      { AttributeName: 'PK', AttributeType: 'S' as const },
      { AttributeName: 'SK', AttributeType: 'S' as const },
      ...GSI_NAMES.flatMap((g) => [
        { AttributeName: `${g}PK`, AttributeType: 'S' as const },
        { AttributeName: `${g}SK`, AttributeType: 'S' as const },
      ]),
    ],
    KeySchema: [
      { AttributeName: 'PK', KeyType: 'HASH' as const },
      { AttributeName: 'SK', KeyType: 'RANGE' as const },
    ],
    GlobalSecondaryIndexes: GSI_NAMES.map((g) => ({
      IndexName: g,
      KeySchema: [
        { AttributeName: `${g}PK`, KeyType: 'HASH' as const },
        { AttributeName: `${g}SK`, KeyType: 'RANGE' as const },
      ],
      Projection: { ProjectionType: 'ALL' as const },
    })),
  };
}

export async function tableExists(client: DynamoDBClient, tableName: string): Promise<boolean> {
  try {
    await client.send(new DescribeTableCommand({ TableName: tableName }));
    return true;
  } catch (err) {
    if (err instanceof ResourceNotFoundException) return false;
    throw err;
  }
}

async function waitForIndexesActive(
  client: DynamoDBClient,
  tableName: string,
  timeoutMs = 60_000,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const described = await client.send(new DescribeTableCommand({ TableName: tableName }));
    const indexes = described.Table?.GlobalSecondaryIndexes ?? [];
    const pending = indexes.filter((i) => i.IndexStatus !== 'ACTIVE');
    if (pending.length === 0) return;
    if (Date.now() > deadline) {
      throw new Error(
        `Timed out waiting for indexes to become ACTIVE: ${pending.map((i) => i.IndexName).join(', ')}`,
      );
    }
    await new Promise((r) => setTimeout(r, 500));
  }
}

/** Safe to call on every boot. Returns true if it created the table. */
export async function createTableIfNotExists(
  client: DynamoDBClient,
  tableName: string,
): Promise<boolean> {
  let created = false;
  try {
    await client.send(new CreateTableCommand(tableDefinition(tableName)));
    created = true;
  } catch (err) {
    if (!(err instanceof ResourceInUseException)) throw err;
  }

  await waitUntilTableExists({ client, maxWaitTime: 60 }, { TableName: tableName });
  await waitForIndexesActive(client, tableName);

  if (created) {
    try {
      await client.send(
        new UpdateTimeToLiveCommand({
          TableName: tableName,
          TimeToLiveSpecification: { Enabled: true, AttributeName: TTL_ATTRIBUTE },
        }),
      );
    } catch {
      // TTL is a best-effort nicety for the activity feed; never block startup on it.
    }
  }

  return created;
}

export async function deleteTableIfExists(
  client: DynamoDBClient,
  tableName: string,
): Promise<void> {
  try {
    await client.send(new DeleteTableCommand({ TableName: tableName }));
  } catch (err) {
    if (!(err instanceof ResourceNotFoundException)) throw err;
  }
}
