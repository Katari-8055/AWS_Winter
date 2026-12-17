/**
 * Local notifier: an in-app NOTIF row plus a console line.
 *
 * "Event-driven alerts with 5-second polling" (AGENTS.md rule 12) — the row is
 * what the UI polls for. On AWS the same port fans out through SNS and keeps
 * writing the row, so the UI does not change.
 */

import type { Clock } from '../../ports/clock.js';
import type { Db } from '../../ports/db.js';
import type { IdGen } from '../../ports/id-gen.js';
import type { Notifier, OutboundNotification } from '../../ports/notifier.js';
import { notificationToRow } from '../../core/rows.js';

export interface LocalNotifierOptions {
  db: Db;
  clock: Clock;
  idGen: IdGen;
  /** Set false in tests that do not want the noise. */
  log?: boolean;
}

export class LocalNotifier implements Notifier {
  private readonly db: Db;
  private readonly clock: Clock;
  private readonly idGen: IdGen;
  private readonly log: boolean;

  constructor(opts: LocalNotifierOptions) {
    this.db = opts.db;
    this.clock = opts.clock;
    this.idGen = opts.idGen;
    this.log = opts.log ?? true;
  }

  async send(notification: OutboundNotification): Promise<void> {
    const ts = this.clock.nowIso();
    const notifId = this.idGen.next();

    await this.db.put(
      notificationToRow({
        notifId,
        userId: notification.userId,
        message: notification.message,
        kind: notification.kind,
        read: false,
        ts,
      }),
    );

    if (this.log) {
      console.log(`[notify:${notification.kind}] ${notification.userId}: ${notification.message}`);
    }
  }

  /**
   * Sequential on purpose. Notifications are written after a transaction has
   * already committed, and a burst of parallel writes against DynamoDB Local
   * buys nothing at demo volumes.
   */
  async sendMany(notifications: OutboundNotification[]): Promise<void> {
    for (const n of notifications) {
      await this.send(n);
    }
  }
}

export function makeLocalNotifier(opts: LocalNotifierOptions): LocalNotifier {
  return new LocalNotifier(opts);
}
