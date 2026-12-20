/**
 * Toasts for things that happened to you while you were looking elsewhere, e.g.
 * "15 blankets returned to stock".
 *
 * The text comes from the server's notification feed, never from a string this
 * app made up about an outcome it has not been told about.
 */

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';

export type ToastTone = 'info' | 'success' | 'warning';

export interface Toast {
  id: string;
  message: string;
  tone: ToastTone;
}

const TOAST_MS = 7_000;

/**
 * How many may share the screen.
 *
 * The alert sweep writes one notification per unanswered request, and polling
 * is suspended while the tab is hidden, so coming back to the tab can deliver
 * a whole backlog in a single refetch. Seven stacked cards covered the admin
 * dashboard from the top of the viewport to past the bottom of it. Three is
 * what fits without burying the page; the rest are still in the bell, which is
 * the list that is meant to hold them.
 */
const MAX_VISIBLE = 3;

/* The icon carries the tone (with its shape, never colour alone). */
const TONE: Record<ToastTone, { icon: typeof Info; className: string; iconClass: string }> = {
  info: { icon: Info, className: 'border-line bg-surface text-ink', iconClass: 'text-accent-blue' },
  success: {
    icon: CheckCircle2,
    className: 'border-accent-green/35 bg-surface text-ink',
    iconClass: 'text-accent-green',
  },
  warning: {
    icon: AlertTriangle,
    className: 'border-accent-orange/40 bg-surface text-ink',
    iconClass: 'text-accent-orange',
  },
};

interface ToastState {
  push: (message: string, tone?: ToastTone) => void;
}

const ToastContext = createContext<ToastState | undefined>(undefined);

export function ToastProvider({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const [toasts, setToasts] = useState<Toast[]>([]);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);

  useEffect(
    () => () => {
      for (const t of timers.current) clearTimeout(t);
      timers.current = [];
    },
    [],
  );

  const dismiss = useCallback((id: string) => {
    setToasts((current) => current.filter((t) => t.id !== id));
  }, []);

  const push = useCallback(
    (message: string, tone: ToastTone = 'info') => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      let queued = false;

      setToasts((current) => {
        /*
         * The same sentence twice is noise, not news. Two sweeps can alert the
         * same request - a demo reset clears shortageAlertedAt - and the stack
         * then showed the identical line twice, which reads like a bug in the
         * numbers rather than a repeat of the alert.
         */
        if (current.some((t) => t.message === message)) return current;
        queued = true;
        // Newest wins: a backlog must not push the thing that just happened
        // off the screen.
        return [...current, { id, message, tone }].slice(-MAX_VISIBLE);
      });

      if (!queued) return;
      timers.current.push(
        setTimeout(() => {
          dismiss(id);
        }, TOAST_MS),
      );
    },
    [dismiss],
  );

  const value = useMemo(() => ({ push }), [push]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      {/*
        aria-live polite, not assertive: these are worth knowing, not worth
        interrupting whatever a screen reader is in the middle of saying.
      */}
      <div
        aria-live="polite"
        aria-label={t('toast.region')}
        className="pointer-events-none fixed inset-x-0 bottom-0 z-50 flex max-h-[100dvh] flex-col items-center gap-2 overflow-hidden p-4 pb-24 sm:items-end lg:pb-4"
      >
        {toasts.map((toast) => {
          const { icon: Icon, className, iconClass } = TONE[toast.tone];
          return (
            <div
              key={toast.id}
              className={`wr-toast pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-card border p-3.5 shadow-lift ${className}`}
            >
              <Icon className={`mt-0.5 h-5 w-5 shrink-0 ${iconClass}`} aria-hidden="true" />
              <p className="min-w-0 flex-1 text-sm leading-relaxed">{toast.message}</p>
              <button
                type="button"
                onClick={() => {
                  dismiss(toast.id);
                }}
                aria-label={t('toast.dismiss')}
                className="-my-2.5 -mr-2.5 flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-control text-ink-soft transition hover:bg-ink/5 hover:text-ink focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent-blue"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastState {
  const ctx = useContext(ToastContext);
  // A component outside the provider should not crash the page over a toast.
  return ctx ?? { push: () => undefined };
}
