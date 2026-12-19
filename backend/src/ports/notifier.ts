export type NotificationKind =
  | 'CLAIM'
  | 'TRIM'
  | 'EXPIRY'
  | 'DELIVERY'
  | 'SHORTAGE'
  | 'SYSTEM'
  /** Somebody signed up and is waiting for an admin. */
  | 'REGISTRATION';

export interface OutboundNotification {
  userId: string;
  kind: NotificationKind;
  message: string;
  /**
   * Mark the ones that should leave the app. Today the local adapter just logs
   * these distinctly; on AWS they become the SNS email topic. The in-app row is
   * written either way, so the UI never depends on the channel.
   */
  email?: boolean;
}

/** In-app rows + console now; SNS on AWS. */
export interface Notifier {
  send(notification: OutboundNotification): Promise<void>;
  sendMany(notifications: OutboundNotification[]): Promise<void>;
}
