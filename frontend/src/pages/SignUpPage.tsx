/**
 * Sign up as a volunteer, a shelter or a donation centre.
 *
 *   1. role      who you are (admin is never offered: nobody signs up as admin)
 *   2. details   everything the admin needs to approve you, location included
 *   3. code      the 6-digit code from the email (Cognito; locally, on screen)
 *   then         signed in, the details are sent, and /pending waits for approval
 *
 * Two other ways in:
 *   ?confirm=<email>  straight to the code step (sign-in said "confirm first")
 *   signed in, waiting (`pending`): no account fields, just the details, for a
 *   sign-up that was never finished or was rejected and is being corrected.
 *
 * The server checks everything again; this screen never decides an outcome
 * (AGENTS.md rule 1).
 */

import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { Building2, HeartHandshake, KeyRound, MailCheck, Truck } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { RegistrationRole } from '../api/types.js';
import { getMyRegistration, submitRegistration } from '../api/client.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { HOME_FOR } from '../auth/guards.jsx';
import { AuthFrame } from '../components/AuthFrame.jsx';
import { Button } from '../components/Button.jsx';
import { ErrorText } from '../components/ErrorText.jsx';
import { Field, inputClass } from '../components/Field.jsx';
import { LocationPicker } from '../components/LocationPicker.jsx';
import { FullPageSpinner } from '../components/Spinner.jsx';
import { Card } from '../components/ui/Card.jsx';
import {
  clearDraft,
  emptyForm,
  formFromRegistration,
  isOrgRole,
  readDraft,
  saveDraft,
  toRegistrationInput,
  validateSignUp,
  type SignUpErrors,
  type SignUpField,
  type SignUpForm,
} from '../lib/signup.js';

const ROLES: { role: RegistrationRole; icon: LucideIcon }[] = [
  { role: 'volunteer', icon: Truck },
  { role: 'shelter', icon: HeartHandshake },
  { role: 'centre', icon: Building2 },
];

type Step = 'role' | 'details' | 'code';

export default function SignUpPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const { session, pending, restoring, client, signInWithPassword } = useAuth();
  const accounts = client.accounts;

  const confirmEmail = params.get('confirm');
  // Signed in and waiting: correcting or finishing, so no account to create.
  const finishing = Boolean(pending);

  const [step, setStep] = useState<Step>(confirmEmail ? 'code' : 'role');
  const [form, setForm] = useState<SignUpForm>(() => readDraft() ?? emptyForm('volunteer'));
  const [errors, setErrors] = useState<SignUpErrors>({});
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<unknown>(null);
  const [code, setCode] = useState('');
  const [devCode, setDevCode] = useState<string | null>(null);
  const [resent, setResent] = useState(false);

  const email = confirmEmail ?? form.email.trim().toLowerCase();

  // Correcting a rejected sign-up: start from what was sent last time.
  useEffect(() => {
    if (!pending || readDraft()) return;
    let cancelled = false;
    void getMyRegistration(pending.token)
      .then((res) => {
        if (!cancelled && res.registration) setForm(formFromRegistration(res.registration));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [pending]);

  const set = useMemo(
    () =>
      <K extends keyof SignUpForm>(key: K, value: SignUpForm[K]) => {
        setForm((f) => ({ ...f, [key]: value }));
        setErrors((e) => ({ ...e, [key]: undefined }));
      },
    [],
  );

  if (restoring) return <FullPageSpinner label={t('login.signingIn')} />;
  if (session) return <Navigate to={HOME_FOR[session.role]} replace />;

  if (!accounts) {
    return (
      <AuthFrame title={t('signup.title')}>
        <ErrorText error={new Error(t('signup.unavailable'))} />
      </AuthFrame>
    );
  }

  /** Signed in (or about to be): send the details and go and wait. */
  const sendDetails = async (token: string) => {
    await submitRegistration(toRegistrationInput(form), token);
    clearDraft();
    navigate('/pending', { replace: true });
  };

  const onDetails = async (e: FormEvent) => {
    e.preventDefault();
    const found = validateSignUp(form, !finishing);
    setErrors(found);
    if (Object.keys(found).length > 0) {
      // Take the person to the first problem rather than leave them hunting.
      const first = document.querySelector('[aria-invalid="true"]');
      if (first instanceof HTMLElement) first.focus();
      return;
    }
    setBusy(true);
    setFailure(null);
    try {
      if (finishing && pending) {
        await sendDetails(pending.token);
        return;
      }
      const out = await accounts.signUp({
        email,
        password: form.password,
        name: form.name.trim(),
      });
      saveDraft(form);
      setDevCode(out.devCode ?? null);
      setStep('code');
    } catch (err) {
      setFailure(err);
    } finally {
      setBusy(false);
    }
  };

  const onCode = async (e: FormEvent) => {
    e.preventDefault();
    if (!/^\d{6}$/.test(code)) {
      setFailure(new Error(t('signup.errors.code')));
      return;
    }
    setBusy(true);
    setFailure(null);
    try {
      await accounts.confirmSignUp(email, code);
      // The password is only in memory if the account was created on this
      // page load. Without it, sign in by hand; the draft is still saved.
      if (!form.password) {
        navigate('/login', { replace: true, state: { email, confirmed: true } });
        return;
      }
      const result = await signInWithPassword(email, form.password);
      if (result.kind === 'session') {
        navigate(HOME_FOR[result.session.role], { replace: true });
        return;
      }
      await sendDetails(result.account.token);
    } catch (err) {
      setFailure(err);
    } finally {
      setBusy(false);
    }
  };

  const onResend = async () => {
    setFailure(null);
    setResent(false);
    try {
      const out = await accounts.resendCode(email);
      setDevCode(out.devCode ?? null);
      setResent(true);
    } catch (err) {
      setFailure(err);
    }
  };

  /* ----------------------------------------------------------------- code */

  if (step === 'code') {
    return (
      <AuthFrame
        title={t('signup.code.title')}
        lead={t('signup.code.lead', { email: email || t('signup.code.yourEmail') })}
      >
        <Card className="p-5 sm:p-6">
          <form onSubmit={(e) => void onCode(e)} className="space-y-4" noValidate>
            {devCode ? (
              <p
                role="note"
                className="rounded-control border border-amber/40 bg-amber/10 px-3 py-2 text-sm text-ink"
              >
                {t('signup.code.devNotice')}{' '}
                <strong className="font-mono text-base tracking-widest">{devCode}</strong>
              </p>
            ) : null}
            <Field label={t('signup.code.label')}>
              {({ id, describedBy }) => (
                <input
                  id={id}
                  aria-describedby={describedBy}
                  className={`${inputClass} text-center font-mono text-2xl tracking-[0.5em]`}
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  autoFocus
                />
              )}
            </Field>
            {failure ? <ErrorText error={failure} /> : null}
            {resent ? (
              <p className="text-sm text-ink-soft" aria-live="polite">
                {t('signup.code.resent')}
              </p>
            ) : null}
            <Button type="submit" className="w-full" busy={busy} busyLabel={t('signup.code.checking')}>
              <MailCheck className="h-4 w-4" aria-hidden="true" />
              {t('signup.code.submit')}
            </Button>
            <div className="flex flex-wrap justify-between gap-2 text-sm">
              <button
                type="button"
                onClick={() => void onResend()}
                className="font-semibold text-accent-blue hover:underline"
              >
                {t('signup.code.resend')}
              </button>
              <button
                type="button"
                onClick={() => navigate('/login')}
                className="font-semibold text-ink-soft hover:underline"
              >
                {t('signup.haveAccount')}
              </button>
            </div>
          </form>
        </Card>
      </AuthFrame>
    );
  }

  /* ----------------------------------------------------------------- role */

  if (step === 'role') {
    return (
      <AuthFrame
        title={finishing ? t('signup.finishTitle') : t('signup.title')}
        lead={t('signup.roleLead')}
      >
        <ul className="space-y-3">
          {ROLES.map(({ role, icon: Icon }) => (
            <li key={role}>
              <Button
                variant="secondary"
                className={`w-full items-center justify-start gap-3.5 p-4 text-left ${
                  form.role === role ? 'border-amber ring-2 ring-amber/40' : ''
                }`}
                aria-pressed={form.role === role}
                onClick={() => {
                  set('role', role);
                  setStep('details');
                }}
              >
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-amber/15 text-[#8a5200]">
                  <Icon className="h-5 w-5" aria-hidden="true" />
                </span>
                <span className="min-w-0">
                  <span className="block text-base font-bold text-ink">
                    {t(`signup.roles.${role}.label`)}
                  </span>
                  <span className="mt-0.5 block text-sm font-normal leading-snug text-ink-soft">
                    {t(`signup.roles.${role}.blurb`)}
                  </span>
                </span>
              </Button>
            </li>
          ))}
        </ul>
        <p className="mt-4 text-sm text-ink-soft">{t('signup.approvalNote')}</p>
        {!finishing ? (
          <p className="mt-6 text-center text-sm">
            <button
              type="button"
              onClick={() => navigate('/login')}
              className="font-semibold text-accent-blue hover:underline"
            >
              {t('signup.haveAccount')}
            </button>
          </p>
        ) : null}
      </AuthFrame>
    );
  }

  /* -------------------------------------------------------------- details */

  const org = isOrgRole(form.role);
  const err = (field: SignUpField) => (errors[field] ? t(errors[field]!) : undefined);
  const text = (
    field: Exclude<SignUpField, 'location'>,
    label: string,
    props: { type?: string; autoComplete?: string; inputMode?: 'tel' | 'email' | 'text'; hint?: string } = {},
  ): ReactNode => (
    <Field label={label} {...(props.hint ? { hint: props.hint } : {})} {...(err(field) ? { error: err(field)! } : {})}>
      {({ id, describedBy }) => (
        <input
          id={id}
          aria-describedby={describedBy}
          aria-invalid={errors[field] ? true : undefined}
          className={inputClass}
          type={props.type ?? 'text'}
          {...(props.autoComplete ? { autoComplete: props.autoComplete } : {})}
          {...(props.inputMode ? { inputMode: props.inputMode } : {})}
          value={form[field]}
          onChange={(e) => set(field, e.target.value)}
        />
      )}
    </Field>
  );

  return (
    <AuthFrame
      wide
      title={t(`signup.detailsTitle.${form.role}`)}
      lead={
        <button
          type="button"
          onClick={() => setStep('role')}
          className="font-semibold text-accent-blue hover:underline"
        >
          {t('signup.changeRole')}
        </button>
      }
    >
      <form onSubmit={(e) => void onDetails(e)} noValidate className="space-y-5">
        {org ? (
          <Card className="space-y-4 p-5 sm:p-6">
            <h2 className="text-base font-bold text-ink">{t(`signup.section.org.${form.role}`)}</h2>
            {text('orgName', t(`signup.fields.orgName.${form.role}`), { autoComplete: 'organization' })}
            {text('address', t('signup.fields.address'), { autoComplete: 'street-address' })}
          </Card>
        ) : null}

        <Card className="space-y-4 p-5 sm:p-6">
          <h2 className="text-base font-bold text-ink">{t('signup.section.you')}</h2>
          {text('name', t('signup.fields.name'), { autoComplete: 'name' })}
          {text('phone', t('signup.fields.phone'), {
            type: 'tel',
            autoComplete: 'tel',
            inputMode: 'tel',
            hint: t('signup.hints.phone'),
          })}
          {!org ? text('address', t('signup.fields.addressOptional'), { autoComplete: 'street-address' }) : null}
        </Card>

        <Card className="space-y-4 p-5 sm:p-6">
          <h2 className="text-base font-bold text-ink">{t('signup.section.location')}</h2>
          {text('area', t('signup.fields.area'), { hint: t('signup.hints.area') })}
          <LocationPicker
            value={form.location}
            onChange={(next) => set('location', next)}
            {...(err('location') ? { error: err('location')! } : {})}
          />
        </Card>

        {!finishing ? (
          <Card className="space-y-4 p-5 sm:p-6">
            <h2 className="inline-flex items-center gap-2 text-base font-bold text-ink">
              <KeyRound className="h-4 w-4" aria-hidden="true" />
              {t('signup.section.account')}
            </h2>
            {text('email', t('signup.fields.email'), {
              type: 'email',
              autoComplete: 'email',
              inputMode: 'email',
              hint: t('signup.hints.email'),
            })}
            {text('password', t('signup.fields.password'), {
              type: 'password',
              autoComplete: 'new-password',
              hint: t('signup.hints.password'),
            })}
            {text('confirm', t('signup.fields.confirm'), {
              type: 'password',
              autoComplete: 'new-password',
            })}
          </Card>
        ) : null}

        {failure ? <ErrorText error={failure} /> : null}

        <Button type="submit" className="w-full" busy={busy} busyLabel={t('signup.sending')}>
          {finishing ? t('signup.submitFinish') : t('signup.submit')}
        </Button>
        <p className="text-center text-xs leading-relaxed text-ink-soft">{t('signup.approvalNote')}</p>
      </form>
    </AuthFrame>
  );
}
