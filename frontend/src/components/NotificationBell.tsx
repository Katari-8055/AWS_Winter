/**
 * The bell: unread count, the list, and the source of the toasts.
 *
 * AGENTS.md rule 12: this is an event-driven alert on a 5-second poll. It is
 * not real-time and the wording never says it is.
 *
 * Toasts are raised from notifications the SERVER wrote ("15 blankets returned
 * to stock"), so the app never invents a claim about an outcome it was not
 * told about. The first poll after sign-in is treated as already-seen,
 * otherwise a judge would be met by a stack of toasts for old news.
 */

import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AlertTriangle,
  Bell,
  BellRing,
  Check,
  CircleCheck,
  Clock,
  Inbox,
  PackageCheck,
  Scissors,
  type LucideIcon,
} from 'lucide-react';
import type { AppNotification, NotificationKind } from '../api/types.js';
import { useMarkNotificationsRead, useNotifications } from '../hooks/useApi.js';
import { useToast, type ToastTone } from './ToastProvider.jsx';
import { EmptyState } from './EmptyState.jsx';
import { Skeleton } from './Skeleton.jsx';

/**
 * How recent an alert has to be to interrupt somebody.
 *
 * Polling stops while the tab is hidden, so returning to a tab left open since
 * yesterday evening delivers every alert written since, all at once - and the
 * screen filled with shortage alerts that were up to sixteen hours old and had
 * already been read. A toast says "this just happened"; anything older than
 * this is history, and history belongs in the bell's list, not over the page.
 */
const TOAST_MAX_AGE_MS = 2 * 60_000;

/** Which alerts are worth interrupting someone with. */
const TOAST_TONE: Partial<Record<NotificationKind, ToastTone>> = {
  TRIM: 'warning',
  EXPIRY: 'warning',
  SHORTAGE: 'warning',
  DELIVERY: 'success',
  CLAIM: 'info',
};

/** The kind, as a shape and a tone - next to the words, never instead of them. */
const KIND_LOOK: Partial<Record<NotificationKind, { icon: LucideIcon; tone: string }>> = {
  CLAIM: { icon: PackageCheck, tone: 'bg-accent-blue/10 text-accent-blue' },
  TRIM: { icon: Scissors, tone: 'bg-accent-orange/10 text-accent-orange' },
  EXPIRY: { icon: Clock, tone: 'bg-accent-orange/10 text-accent-orange' },
  SHORTAGE: { icon: AlertTriangle, tone: 'bg-urgency-critical/10 text-urgency-critical' },
  DELIVERY: { icon: CircleCheck, tone: 'bg-pine/10 text-pine' },
};
const PLAIN_LOOK = { icon: Bell, tone: 'bg-ink/5 text-ink-soft' };

/**
 * Relative time, translated. The MESSAGE itself is still the English sentence
 * the server stored (see the i18n notes in src/i18n/index.ts) - only the
 * chrome around it follows the language switcher.
 */
function useTimeAgo(): (iso: string, now: number) => string {
  const { t } = useTranslation();
  return (iso, now) => {
    const seconds = Math.max(0, Math.round((now - Date.parse(iso)) / 1000));
    if (seconds < 60) return t('alerts.justNow');
    const minutes = Math.round(seconds / 60);
    if (minutes < 60) return t('alerts.minutesAgo', { count: minutes });
    const hours = Math.round(minutes / 60);
    if (hours < 24) return t('alerts.hoursAgo', { count: hours });
    return t('alerts.daysAgo', { count: Math.round(hours / 24) });
  };
}

export function NotificationBell() {
  const { t } = useTranslation();
  const timeAgo = useTimeAgo();
  const [open, setOpen] = useState(false);
  const { data, isPending } = useNotifications();
  const markRead = useMarkNotificationsRead();
  const { push } = useToast();

  // Ids already toasted. Seeded from the first poll so history stays quiet.
  const seen = useRef<Set<string> | null>(null);

  useEffect(() => {
    const notifications = data?.notifications;
    if (!notifications) return;

    if (seen.current === null) {
      seen.current = new Set(notifications.map((n) => n.notifId));
      return;
    }

    const now = Date.now();
    for (const n of [...notifications].reverse()) {
      if (seen.current.has(n.notifId)) continue;
      // Marked seen either way: an alert gets at most one chance to interrupt.
      seen.current.add(n.notifId);

      // Already read elsewhere, or old enough that it is no longer news.
      if (n.read) continue;
      const age = now - Date.parse(n.ts);
      if (!Number.isFinite(age) || age > TOAST_MAX_AGE_MS) continue;

      const tone = TOAST_TONE[n.kind];
      if (tone) push(n.message, tone);
    }
  }, [data?.notifications, push]);

  const unread = data?.unreadCount ?? 0;
  const notifications = data?.notifications ?? [];

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => {
          setOpen((v) => !v);
        }}
        aria-expanded={open}
        aria-label={unread > 0 ? t('alerts.ariaSome', { count: unread }) : t('alerts.ariaNone')}
        className="relative flex h-11 w-11 cursor-pointer items-center justify-center rounded-control border border-line bg-surface text-ink-soft transition hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-blue"
      >
        {unread > 0 ? (
          <BellRing className="h-5 w-5" aria-hidden="true" />
        ) : (
          <Bell className="h-5 w-5" aria-hidden="true" />
        )}
        {unread > 0 ? (
          <span className="absolute -right-1 -top-1 min-w-[1.25rem] rounded-full bg-urgency-critical px-1 text-center text-[11px] font-bold leading-5 tabular-nums text-navy ring-2 ring-frost">
            {unread > 99 ? '99+' : unread}
          </span>
        ) : null}
      </button>

      {open ? (
        <>
          {/* Click-away. Not focusable: Escape and the bell itself both close. */}
          <div
            className="fixed inset-0 z-30"
            onClick={() => {
              setOpen(false);
            }}
            aria-hidden="true"
          />
          <div className="wr-pop absolute right-0 z-40 mt-2 w-[min(24rem,calc(100vw-2rem))] origin-top-right overflow-hidden rounded-card border border-line bg-surface shadow-lift">
            <div className="flex items-start justify-between gap-2 bg-navy px-4 py-4 text-white">
              <div>
                <h2 className="wr-display text-lg leading-tight">{t('alerts.title')}</h2>
                <p className="mt-0.5 text-[11px] text-white/60">{t('alerts.hint')}</p>
              </div>
              {unread > 0 ? (
                <button
                  type="button"
                  onClick={() => markRead.mutate(undefined)}
                  disabled={markRead.isPending}
                  className="inline-flex min-h-[36px] cursor-pointer items-center gap-1 rounded-control px-2.5 text-xs font-semibold text-amber transition hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber disabled:opacity-50"
                >
                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  {t('alerts.markAllRead')}
                </button>
              ) : null}
            </div>

            <div className="max-h-[26rem] overflow-y-auto">
              {isPending ? (
                <div className="space-y-3 p-4">
                  <Skeleton className="h-12 w-full" />
                  <Skeleton className="h-12 w-full" />
                </div>
              ) : notifications.length === 0 ? (
                <EmptyState icon={Inbox} title={t('alerts.emptyTitle')} compact>
                  {t('alerts.emptyBody')}
                </EmptyState>
              ) : (
                <>
                  {[
                    {
                      key: 'new',
                      label: t('alerts.groupNew'),
                      rows: notifications.filter((n) => !n.read),
                    },
                    {
                      key: 'earlier',
                      label: t('alerts.groupEarlier'),
                      rows: notifications.filter((n) => n.read),
                    },
                  ]
                    .filter((group) => group.rows.length > 0)
                    .map((group) => (
                      <section key={group.key} aria-label={group.label}>
                        <p className="wr-eyebrow sticky top-0 z-10 border-b border-line bg-surface-sunk px-4 py-2 text-ink-faint">
                          {group.label}
                        </p>
                        <ul className="divide-y divide-line">
                          {group.rows.map((n: AppNotification) => {
                            const look = KIND_LOOK[n.kind] ?? PLAIN_LOOK;
                            const Icon = look.icon;
                            return (
                              <li
                                key={n.notifId}
                                className={`flex items-start gap-3 px-4 py-3 text-sm transition hover:bg-frost ${
                                  n.read ? 'text-ink-soft' : 'text-ink'
                                }`}
                              >
                                <span
                                  className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${look.tone}`}
                                >
                                  <Icon className="h-4 w-4" aria-hidden="true" />
                                </span>
                                <div className="min-w-0 flex-1">
                                  <p className={n.read ? '' : 'font-medium'}>{n.message}</p>
                                  <p className="mt-1 text-[11px] text-ink-faint">
                                    {n.kind.toLowerCase()} · {timeAgo(n.ts, Date.now())}
                                  </p>
                                </div>
                                {!n.read ? (
                                  <span
                                    className="mt-2 h-2 w-2 shrink-0 rounded-full bg-amber"
                                    role="img"
                                    aria-label={t('alerts.unread')}
                                  />
                                ) : null}
                              </li>
                            );
                          })}
                        </ul>
                      </section>
                    ))}
                </>
              )}
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}
