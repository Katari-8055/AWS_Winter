/**
 * Phase 8: the AWS notifier. The in-app NOTIF row is ALWAYS written (the UI
 * polls it, AGENTS.md rule 12); SHORTAGE and EXPIRY (the brief's
 * CLAIM_EXPIRED) are ALSO published to the SNS alert topic. A failed publish
 * never undoes or fails the operation that caused it.
 */

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { PublishCommand, SNSClient, type PublishCommandInput } from '@aws-sdk/client-sns';
import { makeSnsNotifier, SNS_KINDS } from '../src/adapters/aws/notifier.js';
import { FakeClock } from '../src/adapters/local/fake-clock.js';
import { SequentialIdGen } from '../src/adapters/local/ulid-id-gen.js';
import * as k from '../src/core/keys.js';
import type { DynamoDb } from '../src/adapters/local/db.js';
import { makeTestDb } from './helpers.js';

const TOPIC = 'arn:aws:sns:ap-south-1:123456789012:winterrelief-alerts';

function fakeSns(fail = false) {
  const client = new SNSClient({
    region: 'ap-south-1',
    credentials: { accessKeyId: 'AKIAEXAMPLE', secretAccessKey: 'example' },
  });
  const published: PublishCommandInput[] = [];
  (client as unknown as { send: (c: unknown) => Promise<unknown> }).send = async (cmd) => {
    if (!(cmd instanceof PublishCommand)) throw new Error('unexpected command');
    if (fail) throw new Error('SNS is down');
    published.push(cmd.input);
    return { MessageId: 'm-1' };
  };
  return { client, published };
}

let h: { db: DynamoDb; cleanup: () => Promise<void> };

beforeAll(async () => {
  h = await makeTestDb('notifier-aws');
});
afterAll(async () => {
  await h.cleanup();
});
beforeEach(async () => {
  await h.db.deleteAll();
});

function make(fail = false) {
  const sns = fakeSns(fail);
  const logs: string[] = [];
  const notifier = makeSnsNotifier({
    db: h.db,
    clock: new FakeClock('2026-12-18T10:00:00.000Z'),
    idGen: new SequentialIdGen('n'),
    topicArn: TOPIC,
    client: sns.client,
    log: (m) => logs.push(m),
  });
  return { notifier, sns, logs };
}

async function inbox(userId: string) {
  return h.db.queryAll<{ kind: string; message: string; read: boolean }>({
    pk: k.userKey(userId).PK,
    sk: { op: 'beginsWith', value: 'NOTIF' },
  });
}

describe('SnsNotifier', () => {
  it('publishes exactly SHORTAGE and EXPIRY', () => {
    expect([...SNS_KINDS].sort()).toEqual(['EXPIRY', 'SHORTAGE']);
  });

  it('writes the in-app row AND publishes a SHORTAGE alert', async () => {
    const { notifier, sns } = make();
    await notifier.send({ userId: 'admin-demo', kind: 'SHORTAGE', message: 'Okhla needs 40 blankets.' });

    const rows = await inbox('admin-demo');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ kind: 'SHORTAGE', message: 'Okhla needs 40 blankets.', read: false });

    expect(sns.published).toHaveLength(1);
    expect(sns.published[0]).toMatchObject({
      TopicArn: TOPIC,
      Subject: 'WinterRelief alert: shortage',
      MessageAttributes: { kind: { DataType: 'String', StringValue: 'SHORTAGE' } },
    });
    expect(sns.published[0]!.Message).toContain('Okhla needs 40 blankets.');
  });

  it('publishes an EXPIRY (claim expired) alert', async () => {
    const { notifier, sns } = make();
    await notifier.send({ userId: 'vol-demo', kind: 'EXPIRY', message: 'Your claim expired.' });
    expect(sns.published[0]).toMatchObject({ Subject: 'WinterRelief alert: claim expired' });
    expect(await inbox('vol-demo')).toHaveLength(1);
  });

  it('only writes the in-app row for every other kind', async () => {
    const { notifier, sns } = make();
    for (const kind of ['CLAIM', 'TRIM', 'DELIVERY', 'SYSTEM'] as const) {
      await notifier.send({ userId: 'vol-demo', kind, message: `a ${kind}` });
    }
    expect(sns.published).toHaveLength(0);
    expect(await inbox('vol-demo')).toHaveLength(4);
  });

  it('keeps the row and does not throw when SNS fails', async () => {
    const { notifier, logs } = make(true);
    await expect(
      notifier.send({ userId: 'admin-demo', kind: 'SHORTAGE', message: 'x' }),
    ).resolves.toBeUndefined();
    expect(await inbox('admin-demo')).toHaveLength(1);
    expect(logs.join('\n')).toMatch(/SNS publish failed/);
  });

  it('sendMany sends each one', async () => {
    const { notifier, sns } = make();
    await notifier.sendMany([
      { userId: 'a', kind: 'SHORTAGE', message: '1' },
      { userId: 'b', kind: 'CLAIM', message: '2' },
    ]);
    expect(sns.published).toHaveLength(1);
    expect(await inbox('a')).toHaveLength(1);
    expect(await inbox('b')).toHaveLength(1);
  });
});
