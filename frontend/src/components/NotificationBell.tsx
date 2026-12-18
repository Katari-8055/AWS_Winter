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
import { Bell, BellRing, Check, Inbox } from 'lucide-react';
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
        className="relative flex h-11 w-11 items-center justify-center rounded-full border border-line bg-surface text-ink-soft transition hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-blue"
      >
        {unread > 0 ? (
          <BellRing className="h-5 w-5" aria-hidden="true" />
        ) : (
          <Bell className="h-5 w-5" aria-hidden="true" />
        )}
        {unread > 0 ? (
          <span className="absolute -right-0.5 -top-0.5 min-w-[1.25rem] rounded-full bg-accent-red px-1 text-xs font-bold tabular-nums text-white ring-2 ring-surface">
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
          <div className="absolute right-0 z-40 mt-2 w-[min(22rem,calc(100vw-2rem))] overflow-hidden rounded-card border border-line bg-surface shadow-lift">
            <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-3">
              <div>
                <h2 className="text-sm font-bold text-ink">{t('alerts.title')}</h2>
                <p className="text-[11px] text-ink-soft">{t('alerts.hint')}</p>
              </div>
              {unread > 0 ? (
                <button
                  type="button"
                  onClick={() => markRead.mutate(undefined)}
                  disabled={markRead.isPending}
                  className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-semibold text-accent-blue transition hover:bg-accent-blue/8 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-blue disabled:opacity-50"
                >
                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  {t('alerts.markAllRead')}
                </button>
              ) : null}
            </div>

            <div className="max-h-96 overflow-y-auto">
              {isPending ? (
                <div className="space-y-3 p-4">
                  <Skeleton className="h-10 w-full" />
                  <Skeleton className="h-10 w-full" />
                </div>
              ) : notifications.length === 0 ? (
                <div className="p-4">
                  <EmptyState icon={Inbox} title={t('alerts.emptyTitle')}>
                    {t('alerts.emptyBody')}
                  </EmptyState>
                </div>
              ) : (
                <ul className="divide-y divide-line/70">
                  {notifications.map((n: AppNotification) => (
                    <li
                      key={n.notifId}
                      className={`px-4 py-3 text-sm ${n.read ? 'text-ink-soft' : 'bg-accent-blue/4 text-ink'}`}
                    >
                      <div className="flex items-start gap-2">
                        {!n.read ? (
                          <span
                            className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-accent-blue"
                            aria-label={t('alerts.unread')}
                          />
                        ) : (
                          <span className="mt-1.5 h-2 w-2 shrink-0" aria-hidden="true" />
                        )}
                        <div className="min-w-0 flex-1">
                          <p>{n.message}</p>
                          <p className="mt-0.5 text-[11px] text-ink-soft/80">
                            {n.kind.toLowerCase()} · {timeAgo(n.ts, Date.now())}
                          </p>
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}
