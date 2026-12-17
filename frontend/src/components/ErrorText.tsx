import { useTranslation } from 'react-i18next';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { ApiError } from '../api/client.js';
import i18n from '../i18n/index.js';

/**
 * Turns whatever was thrown into something a person can act on, IN THEIR OWN
 * LANGUAGE.
 *
 * The server's `message` is English prose. Its `error` code is not, so the code
 * is what gets translated and the English sentence is only the fallback for a
 * code this build has no wording for. That keeps a Hindi screen from suddenly
 * answering in English on the one screen where clarity matters most.
 */
export function errorMessageOf(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code) {
      const key = `errors.${error.code}`;
      const translated = i18n.t(key);
      if (translated !== key) return translated;
    }
    // No code at all: a network failure the client itself raised.
    if (error.status === undefined) return i18n.t('errors.offline');
    return error.message;
  }
  if (error instanceof Error) return error.message;
  return i18n.t('errors.generic');
}

/**
 * Clear error text (AGENTS.md UX rules), with a retry when retrying could
 * actually help. A 409 is a definitive answer, so it never offers one.
 */
export function ErrorText({
  error,
  onRetry,
  className = '',
}: {
  error: unknown;
  onRetry?: () => void;
  className?: string;
}) {
  const { t } = useTranslation();
  const retryable = !(error instanceof ApiError && error.isConflict);

  return (
    <div
      role="alert"
      className={`rounded-lg border border-urgency-critical/30 bg-urgency-critical/5 p-4 ${className}`}
    >
      <div className="flex items-start gap-3">
        <AlertTriangle
          className="mt-0.5 h-5 w-5 shrink-0 text-urgency-critical"
          aria-hidden="true"
        />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium text-navy">{errorMessageOf(error)}</p>
          {onRetry && retryable ? (
            <button
              type="button"
              onClick={onRetry}
              className="mt-3 inline-flex items-center gap-2 rounded-lg border border-navy/20 bg-white px-3 py-1.5 text-sm font-medium text-navy transition hover:bg-ice focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber"
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              {t('errors.retry')}
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
