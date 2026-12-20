/**
 * Signed up, signed in, not approved yet: the only screen such an account gets.
 *
 *   PENDING    "an admin is reviewing it" + what was sent; re-checked every 15 s
 *   APPROVED   picks up the role (a fresh token) and goes to the new home
 *   REJECTED   the admin's reason, and "correct and apply again"
 *   nothing    the details were never sent (a closed tab): finish them
 *
 * A decision is only believed when the server says so: the status comes from
 * GET /registrations/me, and the role only from a fresh token.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate, useNavigate } from 'react-router-dom';
import { Check, CircleX, ClipboardEdit, Hourglass, LogOut, RefreshCw } from 'lucide-react';
import { useAuth } from '../auth/AuthContext.jsx';
import { HOME_FOR } from '../auth/guards.jsx';
import { useMyRegistration } from '../hooks/useApi.js';
import { AuthFrame } from '../components/AuthFrame.jsx';
import { Button } from '../components/Button.jsx';
import { ErrorText } from '../components/ErrorText.jsx';
import { Skeleton } from '../components/Skeleton.jsx';
import { FullPageSpinner } from '../components/Spinner.jsx';
import { Card } from '../components/ui/Card.jsx';
import type { Registration } from '../api/types.js';

function Summary({ reg }: { reg: Registration }) {
  const { t } = useTranslation();
  const rows: [string, string | undefined][] = [
    [t('signup.fields.role'), t(`signup.roles.${reg.role}.label`)],
    [t(`signup.fields.orgName.${reg.role === 'centre' ? 'centre' : 'shelter'}`), reg.orgName],
    [t('signup.fields.name'), reg.name],
    [t('signup.fields.email'), reg.email],
    [t('signup.fields.phone'), reg.phone],
    [t('signup.fields.area'), reg.area],
    [t('signup.fields.address'), reg.address],
  ];
  return (
    <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
      {rows
        .filter(([, v]) => Boolean(v))
        .map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-ink-soft">{k}</dt>
            <dd className="min-w-0 break-words font-semibold text-ink">{v}</dd>
          </div>
        ))}
    </dl>
  );
}

export default function PendingPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { session, pending, restoring, refreshAccount, signOut } = useAuth();
  const query = useMyRegistration();
  const [checking, setChecking] = useState(false);
  const [checkError, setCheckError] = useState<unknown>(null);
  const [stillWaiting, setStillWaiting] = useState(false);
  const autoTried = useRef(false);

  const check = useCallback(async () => {
    setChecking(true);
    setCheckError(null);
    setStillWaiting(false);
    try {
      const result = await refreshAccount();
      if (result?.kind === 'session') {
        navigate(HOME_FOR[result.session.role], { replace: true });
        return;
      }
      setStillWaiting(true);
      await query.refetch();
    } catch (err) {
      setCheckError(err);
    } finally {
      setChecking(false);
    }
  }, [refreshAccount, navigate, query]);

  const status = query.data?.registration?.status;

  // Approved while this screen was open: pick up the role once, on our own.
  useEffect(() => {
    if (status === 'APPROVED' && !autoTried.current) {
      autoTried.current = true;
      void check();
    }
  }, [status, check]);

  if (restoring) return <FullPageSpinner label={t('login.signingIn')} />;
  if (session) return <Navigate to={HOME_FOR[session.role]} replace />;
  if (!pending) return <Navigate to="/login" replace />;

  const reg = query.data?.registration ?? null;

  const signOutButton = (
    <Button
      variant="ghost"
      onClick={() => {
        signOut();
        navigate('/login', { replace: true });
      }}
    >
      <LogOut className="h-4 w-4" aria-hidden="true" />
      {t('pending.signOut')}
    </Button>
  );

  if (query.isPending) {
    return (
      <AuthFrame title={t('pending.title')}>
        <Card className="space-y-3 p-6">
          <Skeleton className="h-6 w-2/3" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-5/6" />
        </Card>
      </AuthFrame>
    );
  }

  if (query.isError) {
    return (
      <AuthFrame title={t('pending.title')}>
        <ErrorText error={query.error} onRetry={() => void query.refetch()} />
        <div className="mt-4">{signOutButton}</div>
      </AuthFrame>
    );
  }

  if (!reg) {
    return (
      <AuthFrame title={t('pending.unfinished.title')} lead={t('pending.unfinished.body')}>
        <div className="flex flex-wrap gap-3">
          <Button onClick={() => navigate('/signup')}>
            <ClipboardEdit className="h-4 w-4" aria-hidden="true" />
            {t('pending.unfinished.action')}
          </Button>
          {signOutButton}
        </div>
      </AuthFrame>
    );
  }

  if (reg.status === 'REJECTED') {
    return (
      <AuthFrame title={t('pending.rejected.title')}>
        <Card className="p-5 sm:p-6">
          <div className="flex items-start gap-3">
            <CircleX className="mt-0.5 h-6 w-6 shrink-0 text-accent-red" aria-hidden="true" />
            <div>
              <p className="text-sm leading-relaxed text-ink">{t('pending.rejected.body')}</p>
              {reg.rejectReason ? (
                <p className="mt-3 rounded-control bg-accent-red/5 px-3 py-2 text-sm text-ink">
                  <span className="font-semibold">{t('pending.rejected.reason')}</span>{' '}
                  {reg.rejectReason}
                </p>
              ) : null}
            </div>
          </div>
          <Summary reg={reg} />
        </Card>
        <div className="mt-5 flex flex-wrap gap-3">
          <Button onClick={() => navigate('/signup')}>
            <ClipboardEdit className="h-4 w-4" aria-hidden="true" />
            {t('pending.rejected.action')}
          </Button>
          {signOutButton}
        </div>
      </AuthFrame>
    );
  }

  // PENDING, or APPROVED and the fresh token is on its way.
  return (
    <AuthFrame
      title={reg.status === 'APPROVED' ? t('pending.approved.title') : t('pending.title')}
      lead={reg.status === 'APPROVED' ? t('pending.approved.body') : t('pending.lead')}
    >
      <Card className="overflow-hidden p-0">
        {/* Where the application is: two steps done, the review in progress. */}
        <ol
          aria-label={t('signup.steps.aria')}
          className="grid grid-cols-3 border-b border-line bg-frost text-center text-[11px] font-bold"
        >
          {[
            { key: 'details', label: t('signup.steps.details'), done: true },
            { key: 'code', label: t('signup.steps.code'), done: true },
            { key: 'review', label: t('pending.stepReview'), done: reg.status === 'APPROVED' },
          ].map((step) => (
            <li
              key={step.key}
              className={`flex flex-col items-center gap-1.5 px-2 py-3 ${
                step.done ? 'text-pine' : 'bg-amber-soft text-amber-deep'
              }`}
              {...(step.done ? {} : { 'aria-current': 'step' as const })}
            >
              <span
                className={`flex h-7 w-7 items-center justify-center rounded-full ${
                  step.done ? 'bg-pine text-navy' : 'wr-ring bg-amber text-navy'
                }`}
                aria-hidden="true"
              >
                {step.done ? <Check className="h-4 w-4" /> : <Hourglass className="h-3.5 w-3.5" />}
              </span>
              {step.label}
            </li>
          ))}
        </ol>
        <div className="p-5 sm:p-6">
          <div className="text-sm leading-relaxed text-ink">
            <p className="font-semibold">{t('pending.status')}</p>
            <p className="mt-1 text-ink-soft">{t('pending.whatNext')}</p>
          </div>
          <Summary reg={reg} />
        </div>
      </Card>

      {checkError ? <ErrorText className="mt-4" error={checkError} /> : null}
      {stillWaiting && reg.status === 'PENDING' ? (
        <p className="mt-4 text-sm text-ink-soft" aria-live="polite">
          {t('pending.stillWaiting')}
        </p>
      ) : null}

      <div className="mt-5 flex flex-wrap gap-3">
        <Button onClick={() => void check()} busy={checking} busyLabel={t('pending.checking')}>
          <RefreshCw className="h-4 w-4" aria-hidden="true" />
          {t('pending.check')}
        </Button>
        {signOutButton}
      </div>
      <p className="mt-6 text-xs text-ink-soft">{t('pending.autoNote')}</p>
    </AuthFrame>
  );
}
