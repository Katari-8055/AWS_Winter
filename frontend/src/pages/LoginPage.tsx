/**
 * Sign-in: four demo accounts, labelled as sample data (AGENTS.md rule 13).
 *
 * The userIds are the seeded sample accounts. /auth/demo-login only exists when
 * the API runs locally and only accepts accounts the seed marked `sample`, so
 * these buttons cannot reach a real account even if the ids were changed.
 *
 * Phase 8, VITE_AUTH_MODE=cognito: the same buttons sign in to the demo Cognito
 * users that scripts/seed-aws.ts created (demo-volunteer, ...), with the
 * throwaway demo password the build carries. Still labelled demo accounts.
 */

import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useNavigate, Navigate } from 'react-router-dom';
import {
  Building2,
  CircleCheck,
  HeartHandshake,
  LogIn,
  ShieldCheck,
  Snowflake,
  Truck,
  UserPlus,
} from 'lucide-react';
import { ApiError } from '../api/client.js';
import { Field, inputClass } from '../components/Field.jsx';
import type { LucideIcon } from 'lucide-react';
import type { Role } from '../api/types.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { HOME_FOR } from '../auth/guards.jsx';
import { Button } from '../components/Button.jsx';
import { ErrorText } from '../components/ErrorText.jsx';
import { FullPageSpinner } from '../components/Spinner.jsx';
import { Reveal } from '../components/ui/Reveal.jsx';
import { LanguageSwitcher } from '../components/LanguageSwitcher.jsx';
import { SnowHills } from '../components/ui/SnowWave.jsx';
import { Snowfall } from '../components/ui/Snowfall.jsx';
import { CabinPhoto, HeroPhoto } from '../components/ui/WinterPhoto.jsx';

interface DemoAccount {
  userId: string;
  /** The demo Cognito username (scripts/lib/aws-ops.ts DEMO_ACCOUNTS). */
  cognitoUsername: string;
  role: Role;
  /** Translation keys: the sign-in screen is the first thing a Hindi reader sees. */
  labelKey: string;
  blurbKey: string;
  icon: LucideIcon;
}

const ACCOUNTS: DemoAccount[] = [
  {
    userId: 'vol-demo',
    cognitoUsername: 'demo-volunteer',
    role: 'volunteer',
    labelKey: 'login.volunteer.label',
    blurbKey: 'login.volunteer.blurb',
    icon: Truck,
  },
  {
    userId: 'shelter-demo',
    cognitoUsername: 'demo-shelter',
    role: 'shelter',
    labelKey: 'login.shelter.label',
    blurbKey: 'login.shelter.blurb',
    icon: HeartHandshake,
  },
  {
    userId: 'centre-demo',
    cognitoUsername: 'demo-centre',
    role: 'centre',
    labelKey: 'login.centre.label',
    blurbKey: 'login.centre.blurb',
    icon: Building2,
  },
  {
    userId: 'admin-demo',
    cognitoUsername: 'demo-admin',
    role: 'admin',
    labelKey: 'login.admin.label',
    blurbKey: 'login.admin.blurb',
    icon: ShieldCheck,
  },
];

/**
 * Email + password, for people who signed up. Ends at their home if approved,
 * or at the waiting screen if not; "confirm your email first" goes to the code.
 */
function AccountSignIn({ from }: { from: string | undefined }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const { signInWithPassword } = useAuth();
  const state = location.state as { email?: string; confirmed?: boolean } | null;
  const [email, setEmail] = useState(state?.email ?? '');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const result = await signInWithPassword(email.trim().toLowerCase(), password);
      if (result.kind === 'session') {
        navigate(from ?? HOME_FOR[result.session.role], { replace: true });
      } else {
        navigate('/pending', { replace: true });
      }
    } catch (err) {
      if (err instanceof ApiError && err.code === 'NOT_CONFIRMED') {
        navigate(`/signup?confirm=${encodeURIComponent(email.trim().toLowerCase())}`);
        return;
      }
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={(e) => void onSubmit(e)} className="space-y-3" noValidate>
      <h2 className="text-lg font-extrabold tracking-tight text-ink">{t('login.accountTitle')}</h2>
      {state?.confirmed ? (
        <p className="inline-flex items-center gap-2 text-sm font-semibold text-accent-green" role="status">
          <CircleCheck className="h-4 w-4" aria-hidden="true" />
          {t('login.confirmedNotice')}
        </p>
      ) : null}
      <Field label={t('signup.fields.email')}>
        {({ id }) => (
          <input
            id={id}
            className={inputClass}
            type="email"
            inputMode="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        )}
      </Field>
      <Field label={t('signup.fields.password')}>
        {({ id }) => (
          <input
            id={id}
            className={inputClass}
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        )}
      </Field>
      {error ? <ErrorText error={error} /> : null}
      <Button
        type="submit"
        className="w-full"
        busy={busy}
        busyLabel={t('login.signingIn')}
        disabled={busy || !email.trim() || !password}
      >
        <LogIn className="h-4 w-4" aria-hidden="true" />
        {t('login.signInButton')}
      </Button>
      <p className="text-center text-sm text-ink-soft">
        {t('login.newHere')}{' '}
        <Link to="/signup" className="inline-flex items-center gap-1 font-semibold text-accent-blue hover:underline">
          <UserPlus className="h-4 w-4" aria-hidden="true" />
          {t('login.createAccount')}
        </Link>
      </p>
    </form>
  );
}

export default function LoginPage() {
  const { t } = useTranslation();
  const { session, pending: waiting, restoring, signIn, client } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);

  if (restoring) return <FullPageSpinner label={t('login.signingIn')} />;
  if (session) return <Navigate to={HOME_FOR[session.role]} replace />;
  if (waiting) return <Navigate to="/pending" replace />;

  const from = (location.state as { from?: string } | null)?.from;

  const onPick = async (account: DemoAccount) => {
    setPending(account.userId);
    setError(null);
    try {
      const next = await signIn(
        client.kind === 'cognito' ? account.cognitoUsername : account.userId,
      );
      navigate(from ?? HOME_FOR[next.role], { replace: true });
    } catch (err) {
      setError(err);
    } finally {
      setPending(null);
    }
  };

  return (
    <div className="grid min-h-screen lg:grid-cols-[1.05fr_1fr]">
      {/* The welcome side: navy, snow, and the one sentence that says what this is. */}
      <div className="relative isolate flex min-h-[15rem] flex-col overflow-hidden bg-gradient-to-br from-nav-from to-nav-to text-white lg:min-h-screen">
        <HeroPhoto
          widthClass="w-[62%]"
          objectPosition="right 62%"
          fadeStop="52%"
          zoom
          eager
          className="hidden sm:block lg:hidden"
        />
        <Snowfall className="hidden sm:block" />

        <div className="relative z-10 flex flex-1 flex-col justify-center px-6 py-10 sm:px-10 lg:py-14">
          <span className="inline-flex w-fit items-center gap-2 rounded-full bg-white/12 px-3 py-1 text-xs font-bold uppercase tracking-wide text-white/90 ring-1 ring-inset ring-white/20">
            <Snowflake className="h-3.5 w-3.5 wr-spin-slow" aria-hidden="true" />
            {t('login.demoNoticeStrong')}
          </span>
          <h1 className="mt-4 max-w-md text-3xl font-extrabold tracking-tight sm:text-4xl">
            {t('login.title')}
          </h1>
          <p className="mt-3 max-w-md leading-relaxed text-white/80 sm:max-w-sm lg:max-w-md">
            {t('login.taglineLong')}
          </p>
        </div>

        {/* The cabin only has room to breathe on a tall screen. */}
        <CabinPhoto
          objectPosition="50% 72%"
          className="relative z-0 hidden h-[38vh] max-h-[22rem] shrink-0 lg:block"
        />
        <SnowHills className="z-0 text-white lg:hidden" />
      </div>

      {/* The choosing side. */}
      <div className="flex flex-col px-4 py-8 sm:px-8 lg:py-12">
        {/* The switcher sits above everything: a Hindi reader should not have to
            sign in before they can change the language. */}
        <div className="flex justify-end">
          <LanguageSwitcher tone="light" />
        </div>

        <div className="mx-auto mt-6 w-full max-w-md lg:my-auto">
          {client.accounts ? (
            <>
              <AccountSignIn from={from} />
              <div className="my-7 flex items-center gap-3 text-xs font-semibold uppercase tracking-wide text-ink-soft">
                <span className="h-px flex-1 bg-line" aria-hidden="true" />
                {t('login.orDemo')}
                <span className="h-px flex-1 bg-line" aria-hidden="true" />
              </div>
            </>
          ) : null}
          <h2 className="text-lg font-extrabold tracking-tight text-ink">
            {t('login.pickAccount')}
          </h2>
          <p className="mt-1.5 text-sm leading-relaxed text-ink-soft" role="note">
            {t('login.demoNoticeBody')}
          </p>

          {error ? (
            <ErrorText
              className="mt-5"
              error={error}
              onRetry={() => {
                setError(null);
              }}
            />
          ) : null}

          <ul className="mt-6 space-y-3">
            {ACCOUNTS.map((account, index) => {
              const Icon = account.icon;
              const busy = pending === account.userId;
              return (
                <Reveal as="li" key={account.userId} index={index}>
                  <Button
                    variant="secondary"
                    className="w-full items-center justify-start gap-3.5 p-4 text-left"
                    busy={busy}
                    busyLabel={t('login.signingIn')}
                    disabled={pending !== null && !busy}
                    onClick={() => void onPick(account)}
                  >
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-amber/15 text-[#8a5200]">
                      <Icon className="h-5 w-5" aria-hidden="true" />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-base font-bold text-ink">
                        {t(account.labelKey)}
                      </span>
                      <span className="mt-0.5 block text-sm font-normal leading-snug text-ink-soft">
                        {t(account.blurbKey)}
                      </span>
                    </span>
                  </Button>
                </Reveal>
              );
            })}
          </ul>

          <p className="mt-8 text-center text-xs leading-relaxed text-ink-soft">
            {t('login.pollingNote')}
          </p>
        </div>
      </div>
    </div>
  );
}
