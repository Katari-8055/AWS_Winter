/**
 * Phase 7.6 BLOCKER 2: reads that feed a write must be strongly consistent.
 *
 * DynamoDB Local is ALWAYS strongly consistent, so no behavioural test against
 * it can tell the difference. Real DynamoDB defaults GetItem to eventually
 * consistent. The only honest local proof is to look at the request the adapter
 * actually sends, which is what these tests do (the response still comes from
 * DynamoDB Local; nothing is mocked).
 */

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { DynamoDb } from '../src/adapters/local/db.js';
import { makeTestDb } from './helpers.js';

describe('Db port: consistent reads', () => {
  let db: DynamoDb;
  let cleanup: () => Promise<void>;
  let sent: Record<string, unknown>[];

  beforeAll(async () => {
    ({ db, cleanup } = await makeTestDb('consistency'));
    await db.put({ PK: 'T#1', SK: 'A', v: 1 });
    await db.put({ PK: 'T#1', SK: 'B', v: 2 });
    const real = db.doc.send.bind(db.doc);
    sent = [];
    vi.spyOn(db.doc, 'send').mockImplementation(((command: { input: Record<string, unknown> }) => {
      sent.push(command.input);
      return real(command as never);
    }) as never);
  });

  afterAll(async () => {
    vi.restoreAllMocks();
    await cleanup();
  });

  it('get() is strongly consistent by default', async () => {
    sent.length = 0;
    expect(await db.get({ PK: 'T#1', SK: 'A' })).toMatchObject({ v: 1 });
    expect(sent[0]).toMatchObject({ ConsistentRead: true });
  });

  it('get() may opt out explicitly', async () => {
    sent.length = 0;
    await db.get({ PK: 'T#1', SK: 'A' }, { consistent: false });
    expect(sent[0]?.ConsistentRead).not.toBe(true);
  });

  it('a base-table query can ask for a consistent read', async () => {
    sent.length = 0;
    const res = await db.query({ pk: 'T#1', consistent: true });
    expect(res.items).toHaveLength(2);
    expect(sent[0]).toMatchObject({ ConsistentRead: true });
  });

  it('queryAll passes the flag through', async () => {
    sent.length = 0;
    await db.queryAll({ pk: 'T#1', consistent: true });
    expect(sent[0]).toMatchObject({ ConsistentRead: true });
  });

  it('refuses a consistent read on a GSI instead of letting AWS reject it at runtime', async () => {
    await expect(db.query({ index: 'GSI2', pk: 'X', consistent: true })).rejects.toThrow(
      /consistent/i,
    );
  });
});
