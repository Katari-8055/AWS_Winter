/**
 * The front door (Phase 11).
 *
 * Desktop: two halves.
 *   LEFT  - night: "Pick a demo account to explore", four role cards, labelled
 *           sample data (AGENTS.md rule 13). They call the same demo sign-in
 *           as before: /auth/demo-login locally (only seeded sample accounts),
 *           or the demo Cognito users scripts/seed-aws.ts created.
 *   RIGHT - snow: the brand over a winter picture, then sign-up (the real
 *           SignUpFlow) or, one click away in the same panel, email + password
 *           sign-in. `?mode=signin` (or arriving from "confirm your email")
 *           opens on sign-in.
 *
 * Phone: the brand and the form first, then the demo accounts as a stacked
 * list - nothing side by side, nothing cramped.
 *
 * /signup renders this same screen on the sign-up side; a signed-in person
 * still finishing their sign-up gets the full-page flow instead (SignUpPage).
 */

import { useState, type FormEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation, useNavigate, useSearchParams, Navigate } from 'react-router-dom';
import {
  ArrowRight,
  Building2,
  Camera,
  CircleCheck,
  HeartHandshake,
  LogIn,
  ShieldCheck,
  Snowflake,
  Truck,
  UserPlus,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { ApiError } from '../api/client.js';
import { Field, inputClass } from '../components/Field.jsx';
import type { Role } from '../api/types.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { HOME_FOR } from '../auth/guards.jsx';
import { Button } from '../components/Button.jsx';
import { ErrorText } from '../components/ErrorText.jsx';
import { FullPageSpinner } from '../components/Spinner.jsx';
import { LanguageSwitcher } from '../components/LanguageSwitcher.jsx';
import { PasswordInput } from '../components/PasswordInput.jsx';
import { Reveal } from '../components/ui/Reveal.jsx';
import { Snowfall } from '../components/ui/Snowfall.jsx';
import { ArtImage, type ArtName } from '../components/ui/Art.jsx';
import { RoleCard } from '../components/auth/RoleCard.jsx';
import { SignUpFlow, type SignUpFrameProps } from '../components/auth/SignUpFlow.jsx';

interface DemoAccount {
  userId: string;
  /** The demo Cognito username (scripts/lib/aws-ops.ts DEMO_ACCOUNTS). */
  cognitoUsername: string;
  role: Role;
  blurbKey: string;
  icon: LucideIcon;
  art: ArtName;
  /** Readable on midnight navy; always beside the role's name, never alone. */
  accent: string;
}

/* Admin first: it is the overview a judge usually wants first. */
const ACCOUNTS: DemoAccount[] = [
  {
    userId: 'admin-demo',
    cognitoUsername: 'demo-admin',
    role: 'admin',
    blurbKey: 'login.admin.blurb',
    icon: ShieldCheck,
    art: 'roleAdmin',
    accent: '#c9b8ff',
  },
  {
    userId: 'vol-demo',
    cognitoUsername: 'demo-volunteer',
    role: 'volunteer',
    blurbKey: 'login.volunteer.blurb',
    icon: Truck,
    art: 'roleVolunteer',
    accent: '#f5a524',
  },
  {
    userId: 'shelter-demo',
    cognitoUsername: 'demo-shelter',
    role: 'shelter',
    blurbKey: 'login.shelter.blurb',
    icon: HeartHandshake,
    art: 'roleShelter',
    accent: '#86d9b4',
  },
  {
    userId: 'centre-demo',
    cognitoUsername: 'demo-centre',
    role: 'centre',
    blurbKey: 'login.centre.blurb',
    icon: Building2,
    art: 'roleCentre',
    accent: '#9fcbff',
  },
];

const GUARANTEES = [
  { key: 'login.scene.match', icon: HeartHandshake },
  { key: 'login.scene.safe', icon: ShieldCheck },
  { key: 'login.scene.proof', icon: Camera },
] as const;

/** The right panel's frame for each sign-up step: a title and the body. */
function PanelFrame({ title, lead, children }: SignUpFrameProps) {
  return (
    <section aria-labelledby="auth-step-title">
      <h2 id="auth-step-title" className="wr-display text-[1.75rem] leading-tight text-ink">
        {title}
      </h2>
      {lead ? <div className="mt-2 text-sm leading-relaxed text-ink-soft">{lead}</div> : null}
      <div className="mt-6">{children}</div>
    </section>
  );
}

/**
 * Email + password, for people who signed up. Ends at their home if approved,
 * or at the waiting screen if not; "confirm your email first" goes to the code.
 */
function AccountSignIn({ from, onCreate }: { from: string | undefined; onCreate: () => void }) {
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
    <PanelFrame title={t('login.accountTitle')}>
      <form
        onSubmit={(e) => void onSubmit(e)}
        className="space-y-4 rounded-card border border-line bg-surface p-5 shadow-card sm:p-7"
        noValidate
      >
        {state?.confirmed ? (
          <p
            className="flex items-center gap-2 rounded-control bg-pine-soft px-3.5 py-2.5 text-sm font-semibold text-pine"
            role="status"
          >
            <CircleCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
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
            <PasswordInput
              id={id}
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          )}
        </Field>
        {error ? <ErrorText error={error} /> : null}
        <Button
          type="submit"
          size="lg"
          className="w-full"
          busy={busy}
          busyLabel={t('login.signingIn')}
          disabled={busy || !email.trim() || !password}
        >
          <LogIn className="h-4 w-4" aria-hidden="true" />
          {t('login.signInButton')}
        </Button>
      </form>
      <p className="mt-6 text-center text-sm text-ink-soft">
        {t('login.newHere')}{' '}
        <button
          type="button"
          onClick={onCreate}
          className="inline-flex min-h-[44px] cursor-pointer items-center gap-1 font-semibold text-accent-blue underline-offset-4 hover:underline"
        >
          <UserPlus className="h-4 w-4" aria-hidden="true" />
          {t('login.createAccount')}
        </button>
      </p>
    </PanelFrame>
  );
}

/** The night half: the four demo doors. */
function DemoAccounts({ from }: { from: string | undefined }) {
  const { t } = useTranslation();
  const { signIn, client } = useAuth();
  const navigate = useNavigate();
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);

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
    <section
      aria-labelledby="demo-title"
      className="relative isolate overflow-hidden bg-navy text-white lg:sticky lg:top-0 lg:flex lg:h-screen lg:flex-col"
    >
      {/* The valley at the foot, the sky above it. */}
      <ArtImage
        name="hero"
        sizes="50vw"
        objectPosition="70% 100%"
        className="absolute inset-x-0 bottom-0 -z-20 h-[46%] opacity-60"
        style={{
          maskImage: 'linear-gradient(to bottom, transparent, #000 60%)',
          WebkitMaskImage: 'linear-gradient(to bottom, transparent, #000 60%)',
        }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -left-32 -top-32 -z-10 h-96 w-96 rounded-full bg-winter/60 blur-3xl"
      />
      <Snowfall className="-z-10 hidden sm:block" />

      <div className="flex flex-1 flex-col px-5 py-10 sm:px-10 lg:overflow-y-auto lg:px-12 lg:py-9">
        <div className="hidden items-center gap-2.5 lg:flex">
          <span className="flex h-9 w-9 items-center justify-center rounded-control bg-amber text-navy shadow-glow">
            <Snowflake className="h-[18px] w-[18px]" aria-hidden="true" />
          </span>
          <span className="wr-display text-lg">{t('app.name')}</span>
        </div>

        <div className="lg:my-auto lg:pt-6">
          <span className="inline-flex w-fit items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-white/85 ring-1 ring-inset ring-white/15">
            <Snowflake className="wr-spin-slow h-3.5 w-3.5 text-amber" aria-hidden="true" />
            {t('login.demoNoticeStrong')}
          </span>
          <h2
            id="demo-title"
            className="wr-display mt-4 text-3xl leading-tight sm:text-4xl xl:text-[2.6rem]"
          >
            {t('login.pickAccount')}
          </h2>
          <p
            className="mt-3 max-w-lg text-sm leading-relaxed text-white/70 sm:text-[15px]"
            role="note"
          >
            {t('login.demoNoticeBody')}
          </p>

          {error ? (
            <div className="mt-5 rounded-card bg-surface p-1">
              <ErrorText error={error} onRetry={() => setError(null)} />
            </div>
          ) : null}

          <ul className="mt-6 grid gap-3 lg:grid-cols-2">
            {ACCOUNTS.map((account, index) => (
              <Reveal as="li" key={account.userId} index={index}>
                <RoleCard
                  name={t(`login.roleName.${account.role}`)}
                  actionLabel={t(`login.${account.role}.label`)}
                  blurb={t(account.blurbKey)}
                  icon={account.icon}
                  art={account.art}
                  accent={account.accent}
                  busy={pending === account.userId}
                  disabled={pending !== null && pending !== account.userId}
                  onPick={() => void onPick(account)}
                />
              </Reveal>
            ))}
          </ul>
        </div>

        <ul className="mt-8 grid gap-3 border-t border-white/10 pt-5 sm:grid-cols-3">
          {GUARANTEES.map(({ key, icon: Icon }) => (
            <li
              key={key}
              className="flex items-start gap-2.5 text-[13px] leading-snug text-white/75"
            >
              <Icon className="mt-0.5 h-4 w-4 shrink-0 text-amber" aria-hidden="true" />
              {t(key)}
            </li>
          ))}
        </ul>
        <p className="mt-5 text-xs text-white/45">{t('login.pollingNote')}</p>
      </div>
    </section>
  );
}

/** The brand, over the cabin-in-the-woods picture. Holds the page's h1. */
function BrandBanner() {
  const { t } = useTranslation();
  return (
    <div className="relative isolate overflow-hidden rounded-card bg-navy text-white shadow-lift">
      <ArtImage
        name="auth"
        eager
        sizes="(min-width: 1024px) 50vw, 100vw"
        objectPosition="50% 62%"
        className="absolute inset-0 -z-10"
      />
      <div
        aria-hidden="true"
        className="absolute inset-0 -z-10 bg-gradient-to-r from-navy/90 via-navy/55 to-navy/5"
      />
      <div className="px-6 py-7 sm:px-8 sm:py-9">
        <h1 className="wr-display inline-flex items-center gap-3 text-3xl sm:text-4xl">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-control bg-amber text-navy">
            <Snowflake className="h-5 w-5" aria-hidden="true" />
          </span>
          {t('login.title')}
        </h1>
        <p className="mt-3 max-w-sm text-sm leading-relaxed text-white/85 sm:text-[15px]">
          {t('login.taglineLong')}
        </p>
      </div>
    </div>
  );
}

/** The whole screen. `initial` is which side of the right panel opens. */
export function AuthHome({ initial }: { initial: 'signup' | 'signin' }) {
  const { t } = useTranslation();
  const { session, pending: waiting, restoring, client } = useAuth();
  const location = useLocation();
  const [params, setParams] = useSearchParams();

  if (restoring) return <FullPageSpinner label={t('login.signingIn')} />;
  if (session) return <Navigate to={HOME_FOR[session.role]} replace />;
  if (waiting) return <Navigate to="/pending" replace />;

  const state = location.state as { from?: string; email?: string; confirmed?: boolean } | null;
  const from = state?.from;
  const asked = params.get('mode');
  const mode: 'signup' | 'signin' = params.get('confirm')
    ? 'signup'
    : asked === 'signin' || asked === 'signup'
      ? asked
      : state?.email || state?.confirmed
        ? 'signin'
        : initial;

  const switchTo = (next: 'signup' | 'signin') => {
    const p = new URLSearchParams(params);
    p.delete('confirm');
    p.set('mode', next);
    setParams(p, { replace: true, state: location.state });
  };

  let panel: ReactNode;
  if (!client.accounts) {
    panel = (
      <PanelFrame title={t('signup.title')}>
        <ErrorText error={new Error(t('signup.unavailable'))} />
      </PanelFrame>
    );
  } else if (mode === 'signin') {
    panel = <AccountSignIn from={from} onCreate={() => switchTo('signup')} />;
  } else {
    panel = <SignUpFlow Frame={PanelFrame} onHaveAccount={() => switchTo('signin')} />;
  }

  return (
    <div className="grid min-h-screen bg-frost lg:grid-cols-[minmax(0,1fr)_minmax(0,1.08fr)]">
      {/* Phone: second. Desktop: the left half. */}
      <div className="order-2 lg:order-1">
        <DemoAccounts from={from} />
      </div>

      <div className="order-1 flex min-w-0 flex-col px-4 py-5 sm:px-8 lg:order-2 lg:px-12 lg:py-8">
        <div className="flex items-center justify-between gap-3">
          {/* Phone only: jump past the form to the demo accounts. */}
          <a
            href="#demo-title"
            className="inline-flex min-h-[44px] items-center gap-1.5 text-sm font-semibold text-accent-blue lg:hidden"
          >
            {t('login.jumpToDemo')}
            <ArrowRight className="h-4 w-4 rotate-90" aria-hidden="true" />
          </a>
          <span className="hidden lg:block" />
          {/* A Hindi reader should not have to sign in before changing language. */}
          <LanguageSwitcher tone="light" />
        </div>

        <div className="mx-auto mt-5 w-full max-w-[40rem] lg:mt-8">
          <BrandBanner />
          <div key={mode} className="wr-page mt-8 pb-10">
            {panel}
          </div>
        </div>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return <AuthHome initial="signup" />;
}
