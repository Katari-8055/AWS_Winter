/**
 * An in-page confirm dialog, not window.confirm: cancelling a request can pull
 * goods back off volunteers who are already carrying them, so it deserves a
 * sentence explaining what will happen rather than a browser alert.
 *
 * Focus moves to the dialog on open and Escape closes it.
 */

import { useEffect, useRef, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from './Button.jsx';

export function ConfirmDialog({
  open,
  title,
  children,
  confirmLabel,
  onConfirm,
  onCancel,
  busy = false,
  tone = 'danger',
}: {
  open: boolean;
  title: string;
  children: ReactNode;
  confirmLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
  busy?: boolean;
  tone?: 'danger' | 'primary';
}) {
  const { t } = useTranslation();
  const panel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    panel.current?.focus();

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onCancel();
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
    };
  }, [open, busy, onCancel]);

  if (!open) return null;

  return (
    <div className="wr-fade-in fixed inset-0 z-40 flex items-end justify-center bg-navy/50 p-3 backdrop-blur-[2px] sm:items-center sm:p-4">
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        className="wr-sheet relative w-full max-w-md overflow-hidden rounded-card border border-line bg-surface p-6 pt-7 shadow-lift focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-blue"
      >
        <span
          aria-hidden="true"
          className={`absolute inset-x-0 top-0 h-1 ${tone === 'danger' ? 'bg-accent-red' : 'bg-amber'}`}
        />
        <h2 className="wr-display text-xl text-ink">{title}</h2>
        <div className="mt-2 text-sm leading-relaxed text-ink-soft">{children}</div>
        <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <Button variant="secondary" onClick={onCancel} disabled={busy}>
            {t('common.keepIt')}
          </Button>
          <Button variant={tone} onClick={onConfirm} busy={busy} busyLabel={t('common.working')}>
            {confirmLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}
