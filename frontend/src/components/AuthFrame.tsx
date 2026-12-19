/**
 * The frame for the screens outside the app: sign up, confirm the code, wait
 * for approval. Navy header (brand + language), ice-blue page, one card.
 * One main action per screen (AGENTS.md UX rules).
 */

import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Snowflake } from 'lucide-react';
import { LanguageSwitcher } from './LanguageSwitcher.jsx';

export function AuthFrame({
  title,
  lead,
  children,
  wide = false,
}: {
  title: string;
  lead?: ReactNode;
  children: ReactNode;
  /** The sign-up form with its map needs more room than a code box. */
  wide?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <div className="min-h-screen bg-gradient-to-b from-app-from to-app-to">
      <header className="bg-gradient-to-br from-nav-from to-nav-to text-white">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-4 py-4 sm:px-6">
          <Link
            to="/login"
            className="inline-flex items-center gap-2 text-lg font-extrabold tracking-tight focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            <Snowflake className="h-5 w-5" aria-hidden="true" />
            {t('login.title')}
          </Link>
          <LanguageSwitcher tone="dark" />
        </div>
      </header>

      <main className={`mx-auto px-4 py-8 sm:px-6 sm:py-12 ${wide ? 'max-w-3xl' : 'max-w-lg'}`}>
        <h1 className="text-2xl font-extrabold tracking-tight text-ink">{title}</h1>
        {lead ? <div className="mt-2 text-sm leading-relaxed text-ink-soft">{lead}</div> : null}
        <div className="mt-6">{children}</div>
      </main>
    </div>
  );
}
