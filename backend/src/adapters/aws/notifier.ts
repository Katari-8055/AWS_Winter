/**
 * The AWS notifier (Phase 8).
 *
 * The in-app NOTIF row is ALWAYS written first: it is what the UI polls every
 * 5 seconds ("event-driven alerts with 5-second polling", AGENTS.md rule 12),
 * so the app never depends on email arriving.
 *
 * SHORTAGE and EXPIRY (a claim expired and its stock went back) are ALSO
 * published to the SNS alert topic, whose email subscription goes to the
 * operator address in the template's AlertEmail parameter.
 *
 * Notifications are sent after the business transaction has committed. A
 * failed publish is logged and swallowed: it must never turn a successful
 * claim expiry into an error, and the in-app row already carries the news.
 */

import { PublishCommand, SNSClient } from '@aws-sdk/client-sns';
import type { Clock } from '../../ports/clock.js';
import type { Db } from '../../ports/db.js';
import type { IdGen } from '../../ports/id-gen.js';
import type {
  NotificationKind,
  Notifier,
  OutboundNotification,
} from '../../ports/notifier.js';
import { notificationToRow } from '../../core/rows.js';

/** The kinds that also leave the app. EXPIRY is the brief's CLAIM_EXPIRED. */
export const SNS_KINDS: ReadonlySet<NotificationKind> = new Set(['SHORTAGE', 'EXPIRY']);

const SUBJECTS: Partial<Record<NotificationKind, string>> = {
  SHORTAGE: 'WinterRelief alert: shortage',
  EXPIRY: 'WinterRelief alert: claim expired',
};

export interface SnsNotifierOptions {
  db: Db;
  clock: Clock;
  idGen: IdGen;
  topicArn: string;
  region?: string;
  /** Injected in tests; production builds one from the Lambda role. */
  client?: SNSClient;
  log?: (message: string) => void;
}

export class SnsNotifier implements Notifier {
  private readonly client: SNSClient;
  private readonly log: (message: string) => void;

  constructor(private readonly opts: SnsNotifierOptions) {
    this.client = opts.client ?? new SNSClient(opts.region ? { region: opts.region } : {});
    this.log = opts.log ?? ((m) => console.warn(m));
  }

  async send(n: OutboundNotification): Promise<void> {
    const ts = this.opts.clock.nowIso();
    await this.opts.db.put(
      notificationToRow({
        notifId: this.opts.idGen.next(),
        userId: n.userId,
        message: n.message,
        kind: n.kind,
        read: false,
        ts,
      }),
    );

    if (!SNS_KINDS.has(n.kind)) return;
    try {
      await this.client.send(
        new PublishCommand({
          TopicArn: this.opts.topicArn,
          Subject: SUBJECTS[n.kind],
          // Sample data only (AGENTS.md rule 13); the user id is opaque.
          Message: `${n.message}\n\nKind: ${n.kind}\nUser: ${n.userId}\nAt: ${ts}\n\nWinterRelief sample data. Alerts are event-driven; the app polls every 5 seconds.`,
          MessageAttributes: { kind: { DataType: 'String', StringValue: n.kind } },
        }),
      );
    } catch (err) {
      this.log(
        `[notify] SNS publish failed for ${n.kind} (in-app row kept): ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  /** Sequential, as locally: notifications follow a committed transaction. */
  async sendMany(notifications: OutboundNotification[]): Promise<void> {
    for (const n of notifications) await this.send(n);
  }
}

export function makeSnsNotifier(opts: SnsNotifierOptions): SnsNotifier {
  return new SnsNotifier(opts);
}
