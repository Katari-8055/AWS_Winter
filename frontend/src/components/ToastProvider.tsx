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

const TONE: Record<ToastTone, { icon: typeof Info; className: string }> = {
  info: { icon: Info, className: 'border-line bg-surface text-ink' },
  success: { icon: CheckCircle2, className: 'border-accent-green/35 bg-surface text-ink' },
  warning: { icon: AlertTriangle, className: 'border-accent-orange/40 bg-surface text-ink' },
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
      setToasts((current) => [...current, { id, message, tone }]);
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
        className="pointer-events-none fixed inset-x-0 bottom-0 z-50 flex flex-col items-center gap-2 p-4 sm:items-end"
      >
        {toasts.map((toast) => {
          const { icon: Icon, className } = TONE[toast.tone];
          return (
            <div
              key={toast.id}
              className={`pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-card border p-3.5 shadow-lift ${className}`}
            >
              <Icon className="mt-0.5 h-5 w-5 shrink-0 text-amber" aria-hidden="true" />
              <p className="min-w-0 flex-1 text-sm">{toast.message}</p>
              <button
                type="button"
                onClick={() => {
                  dismiss(toast.id);
                }}
                aria-label={t('toast.dismiss')}
                className="rounded p-1 text-navy/40 transition hover:bg-navy/5 hover:text-navy focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber"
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
