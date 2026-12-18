import { useTranslation } from 'react-i18next';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { ApiError } from '../api/client.js';
import { isRetryableError } from '../api/queryClient.js';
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
 * actually help.
 *
 * "Could actually help" is the same test the query client applies before it
 * retries on its own (isRetryableError): a network fault or a 5xx is worth
 * another go, every 4xx is a definitive answer. Sending the identical request
 * again cannot turn a 403 into a 200 - an admin on the volunteer task board
 * sat in front of a Try again button that was never going to do anything, and
 * a button that cannot work is worse than no button at all.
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
  const retryable = isRetryableError(error);

  return (
    <div
      role="alert"
      className={`rounded-card border border-accent-red/25 bg-accent-red/5 p-4 ${className}`}
    >
      <div className="flex items-start gap-3">
        <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-accent-red" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-ink">{errorMessageOf(error)}</p>
          {onRetry && retryable ? (
            <button
              type="button"
              onClick={onRetry}
              className="mt-3 inline-flex min-h-[44px] items-center gap-2 rounded-control border border-line bg-surface px-3 py-1.5 text-sm font-semibold text-ink transition hover:border-accent-blue/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-blue"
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
