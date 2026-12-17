/**
 * Sign-in: four demo accounts, labelled as sample data (AGENTS.md rule 13).
 *
 * The userIds are the seeded sample accounts. /auth/demo-login only exists when
 * the API runs locally and only accepts accounts the seed marked `sample`, so
 * these buttons cannot reach a real account even if the ids were changed.
 */

import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation, useNavigate, Navigate } from 'react-router-dom';
import { Building2, HeartHandshake, ShieldCheck, Snowflake, Truck } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { Role } from '../api/types.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { HOME_FOR } from '../auth/guards.jsx';
import { Button } from '../components/Button.jsx';
import { ErrorText } from '../components/ErrorText.jsx';
import { FullPageSpinner } from '../components/Spinner.jsx';
import { LanguageSwitcher } from '../components/LanguageSwitcher.jsx';

interface DemoAccount {
  userId: string;
  role: Role;
  /** Translation keys: the sign-in screen is the first thing a Hindi reader sees. */
  labelKey: string;
  blurbKey: string;
  icon: LucideIcon;
}

const ACCOUNTS: DemoAccount[] = [
  {
    userId: 'vol-demo',
    role: 'volunteer',
    labelKey: 'login.volunteer.label',
    blurbKey: 'login.volunteer.blurb',
    icon: Truck,
  },
  {
    userId: 'shelter-demo',
    role: 'shelter',
    labelKey: 'login.shelter.label',
    blurbKey: 'login.shelter.blurb',
    icon: HeartHandshake,
  },
  {
    userId: 'centre-demo',
    role: 'centre',
    labelKey: 'login.centre.label',
    blurbKey: 'login.centre.blurb',
    icon: Building2,
  },
  {
    userId: 'admin-demo',
    role: 'admin',
    labelKey: 'login.admin.label',
    blurbKey: 'login.admin.blurb',
    icon: ShieldCheck,
  },
];

export default function LoginPage() {
  const { t } = useTranslation();
  const { session, restoring, signIn } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);

  if (restoring) return <FullPageSpinner label={t('login.signingIn')} />;
  if (session) return <Navigate to={HOME_FOR[session.role]} replace />;

  const from = (location.state as { from?: string } | null)?.from;

  const onPick = async (account: DemoAccount) => {
    setPending(account.userId);
    setError(null);
    try {
      const next = await signIn(account.userId);
      navigate(from ?? HOME_FOR[next.role], { replace: true });
    } catch (err) {
      setError(err);
    } finally {
      setPending(null);
    }
  };

  return (
    <div className="mx-auto max-w-2xl px-4 py-10 sm:py-16">
      {/* The switcher sits above everything: a Hindi reader should not have to
          sign in before they can change the language. */}
      <div className="flex justify-end">
        <LanguageSwitcher tone="light" />
      </div>

      <div className="mt-4 text-center">
        <Snowflake className="mx-auto h-10 w-10 text-amber" aria-hidden="true" />
        <h1 className="mt-4 text-2xl font-bold text-navy sm:text-3xl">{t('login.title')}</h1>
        <p className="mt-2 text-navy/70">{t('login.taglineLong')}</p>
      </div>

      <div
        className="mt-8 rounded-xl border border-amber/40 bg-amber/10 px-4 py-3 text-center text-sm text-navy"
        role="note"
      >
        <strong className="font-semibold">{t('login.demoNoticeStrong')}</strong>{' '}
        {t('login.demoNoticeBody')}
      </div>

      {error ? (
        <ErrorText
          className="mt-6"
          error={error}
          onRetry={() => {
            setError(null);
          }}
        />
      ) : null}

      <ul className="mt-8 grid gap-4 sm:grid-cols-2">
        {ACCOUNTS.map((account) => {
          const Icon = account.icon;
          const busy = pending === account.userId;
          return (
            <li key={account.userId}>
              <Button
                variant="secondary"
                className="h-full w-full flex-col items-start gap-1 p-5 text-left"
                busy={busy}
                busyLabel={t('login.signingIn')}
                disabled={pending !== null && !busy}
                onClick={() => void onPick(account)}
              >
                <span className="flex items-center gap-2 text-base font-semibold">
                  <Icon className="h-5 w-5 text-amber" aria-hidden="true" />
                  {t(account.labelKey)}
                </span>
                <span className="text-sm font-normal text-navy/60">{t(account.blurbKey)}</span>
              </Button>
            </li>
          );
        })}
      </ul>

      <p className="mt-8 text-center text-xs text-navy/50">{t('login.pollingNote')}</p>
    </div>
  );
}
