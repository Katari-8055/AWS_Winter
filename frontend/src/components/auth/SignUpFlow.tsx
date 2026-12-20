/**
 * Sign up as a volunteer, a shelter or a donation centre (Phase 11: lifted
 * out of SignUpPage so the main auth screen can show it beside the demo
 * accounts; the logic is unchanged, line for line).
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
 *
 * Where it renders is the caller's choice: `Frame` receives the step's title,
 * lead and body - the full-page AuthFrame, or the panel on the auth screen.
 */

import {
  useEffect,
  useMemo,
  useState,
  type ComponentType,
  type FormEvent,
  type ReactNode,
} from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowRight,
  Building2,
  Check,
  HeartHandshake,
  KeyRound,
  MailCheck,
  MapPin,
  Truck,
  UserRound,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { RegistrationRole } from '../../api/types.js';
import { getMyRegistration, submitRegistration } from '../../api/client.js';
import { useAuth } from '../../auth/AuthContext.jsx';
import { HOME_FOR } from '../../auth/guards.jsx';
import { PasswordInput } from '../PasswordInput.jsx';
import { Button } from '../Button.jsx';
import { ErrorText } from '../ErrorText.jsx';
import { Field, inputClass } from '../Field.jsx';
import { LocationPicker } from '../LocationPicker.jsx';
import { FullPageSpinner } from '../Spinner.jsx';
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
} from '../../lib/signup.js';

const ROLES: { role: RegistrationRole; icon: LucideIcon; tone: string }[] = [
  { role: 'volunteer', icon: Truck, tone: 'bg-amber-soft text-amber-deep' },
  { role: 'shelter', icon: HeartHandshake, tone: 'bg-pine-soft text-pine' },
  { role: 'centre', icon: Building2, tone: 'bg-ice text-accent-blue' },
];

type Step = 'role' | 'details' | 'code';

export interface SignUpFrameProps {
  title: string;
  lead?: ReactNode;
  /** The details form with its map needs more room than a code box. */
  wide?: boolean;
  children: ReactNode;
}

/** Where the person is in the three steps. Text, not only dots. */
function Steps({ step, finishing }: { step: Step; finishing: boolean }) {
  const { t } = useTranslation();
  const order: Step[] = finishing ? ['role', 'details'] : ['role', 'details', 'code'];
  const at = order.indexOf(step);
  return (
    <ol className="mb-6 flex items-center gap-2" aria-label={t('signup.steps.aria')}>
      {order.map((s, i) => {
        const done = i < at;
        const current = i === at;
        return (
          <li key={s} className="flex min-w-0 flex-1 items-center gap-2">
            <span
              className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold transition ${
                done
                  ? 'bg-pine text-navy'
                  : current
                    ? 'bg-navy text-amber'
                    : 'bg-surface-sunk text-ink-faint ring-1 ring-inset ring-line'
              }`}
              aria-hidden="true"
            >
              {done ? <Check className="h-3.5 w-3.5" /> : i + 1}
            </span>
            <span
              className={`truncate text-xs font-semibold ${current ? 'text-ink' : 'text-ink-faint'}`}
              {...(current ? { 'aria-current': 'step' as const } : {})}
            >
              {t(`signup.steps.${s}`)}
            </span>
            {i < order.length - 1 ? (
              <span className="h-px min-w-3 flex-1 bg-line" aria-hidden="true" />
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}

/** One group of the details form: a number, a title, then its fields. */
function FormSection({
  n,
  icon: Icon,
  title,
  children,
}: {
  n: number;
  icon: LucideIcon;
  title: string;
  children: ReactNode;
}) {
  return (
    <fieldset className="grid gap-4 border-t border-line pt-5 first:border-t-0 first:pt-0 sm:grid-cols-[10rem_minmax(0,1fr)] sm:gap-6">
      <legend className="sr-only">{title}</legend>
      <div aria-hidden="true">
        <p className="wr-eyebrow text-ink-faint">{String(n).padStart(2, '0')}</p>
        <p className="mt-1 inline-flex items-center gap-2 text-sm font-bold text-ink">
          <Icon className="h-4 w-4 text-accent-blue" />
          {title}
        </p>
      </div>
      <div className="min-w-0 space-y-4">{children}</div>
    </fieldset>
  );
}

export function SignUpFlow({
  Frame,
  onHaveAccount,
}: {
  Frame: ComponentType<SignUpFrameProps>;
  /** "Already have an account? Sign in". */
  onHaveAccount: () => void;
}) {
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
      <Frame title={t('signup.title')}>
        <ErrorText error={new Error(t('signup.unavailable'))} />
      </Frame>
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

  const haveAccount = !finishing ? (
    <p className="mt-6 text-center text-sm text-ink-soft">
      <button
        type="button"
        onClick={onHaveAccount}
        className="min-h-[44px] cursor-pointer font-semibold text-accent-blue underline-offset-4 hover:underline"
      >
        {t('signup.haveAccount')}
      </button>
    </p>
  ) : null;

  /* ----------------------------------------------------------------- code */

  if (step === 'code') {
    return (
      <Frame
        title={t('signup.code.title')}
        lead={t('signup.code.lead', { email: email || t('signup.code.yourEmail') })}
      >
        <Steps step="code" finishing={false} />
        <form onSubmit={(e) => void onCode(e)} className="space-y-4" noValidate>
          {devCode ? (
            <p
              role="note"
              className="rounded-control border border-amber/50 bg-amber-soft px-3.5 py-2.5 text-sm text-ink"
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
                className={`${inputClass} h-16 text-center font-mono text-3xl tracking-[0.55em]`}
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
            <p className="text-sm text-pine" aria-live="polite">
              {t('signup.code.resent')}
            </p>
          ) : null}
          <Button
            type="submit"
            size="lg"
            className="w-full"
            busy={busy}
            busyLabel={t('signup.code.checking')}
          >
            <MailCheck className="h-4 w-4" aria-hidden="true" />
            {t('signup.code.submit')}
          </Button>
          <div className="flex flex-wrap justify-between gap-2 text-sm">
            <button
              type="button"
              onClick={() => void onResend()}
              className="min-h-[44px] cursor-pointer font-semibold text-accent-blue underline-offset-4 hover:underline"
            >
              {t('signup.code.resend')}
            </button>
            <button
              type="button"
              onClick={onHaveAccount}
              className="min-h-[44px] cursor-pointer font-semibold text-ink-soft underline-offset-4 hover:underline"
            >
              {t('signup.haveAccount')}
            </button>
          </div>
        </form>
      </Frame>
    );
  }

  /* ----------------------------------------------------------------- role */

  if (step === 'role') {
    return (
      <Frame
        title={finishing ? t('signup.finishTitle') : t('signup.title')}
        lead={t('signup.roleLead')}
      >
        <Steps step="role" finishing={finishing} />
        <ul className="grid gap-3 sm:grid-cols-3">
          {ROLES.map(({ role, icon: Icon, tone }) => {
            const chosen = form.role === role;
            return (
              <li key={role}>
                <button
                  type="button"
                  aria-pressed={chosen}
                  onClick={() => {
                    set('role', role);
                    setStep('details');
                  }}
                  className={`group flex h-full w-full cursor-pointer flex-row items-center gap-3 rounded-card border bg-surface p-4 text-left transition duration-200 hover:-translate-y-0.5 hover:border-line-strong hover:shadow-lift focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-blue motion-reduce:hover:translate-y-0 sm:flex-col sm:items-start sm:gap-4 sm:p-5 ${
                    chosen ? 'border-amber ring-2 ring-amber/35' : 'border-line shadow-card'
                  }`}
                >
                  <span
                    className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-control ${tone}`}
                  >
                    <Icon className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-base font-bold text-ink">
                      {t(`signup.roles.${role}.label`)}
                    </span>
                    <span className="mt-1 block text-sm leading-snug text-ink-soft">
                      {t(`signup.roles.${role}.blurb`)}
                    </span>
                  </span>
                  <ArrowRight
                    className="h-4 w-4 shrink-0 text-ink-faint transition group-hover:translate-x-0.5 group-hover:text-ink sm:hidden"
                    aria-hidden="true"
                  />
                </button>
              </li>
            );
          })}
        </ul>
        <p className="mt-5 rounded-control bg-surface-sunk px-4 py-3 text-sm leading-relaxed text-ink-soft">
          {t('signup.approvalNote')}
        </p>
        {haveAccount}
      </Frame>
    );
  }

  /* -------------------------------------------------------------- details */

  const org = isOrgRole(form.role);
  const err = (field: SignUpField) => (errors[field] ? t(errors[field]!) : undefined);
  const text = (
    field: Exclude<SignUpField, 'location'>,
    label: string,
    props: {
      type?: string;
      autoComplete?: string;
      inputMode?: 'tel' | 'email' | 'text';
      hint?: string;
    } = {},
  ): ReactNode => (
    <Field
      label={label}
      {...(props.hint ? { hint: props.hint } : {})}
      {...(err(field) ? { error: err(field)! } : {})}
    >
      {({ id, describedBy }) =>
        props.type === 'password' ? (
          <PasswordInput
            id={id}
            aria-describedby={describedBy}
            aria-invalid={errors[field] ? true : undefined}
            {...(props.autoComplete ? { autoComplete: props.autoComplete } : {})}
            value={form[field]}
            onChange={(e) => set(field, e.target.value)}
          />
        ) : (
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
        )
      }
    </Field>
  );

  let n = 0;
  return (
    <Frame
      wide
      title={t(`signup.detailsTitle.${form.role}`)}
      lead={
        <button
          type="button"
          onClick={() => setStep('role')}
          className="min-h-[44px] cursor-pointer font-semibold text-accent-blue underline-offset-4 hover:underline"
        >
          {t('signup.changeRole')}
        </button>
      }
    >
      <Steps step="details" finishing={finishing} />
      <form
        onSubmit={(e) => void onDetails(e)}
        noValidate
        className="space-y-5 rounded-card border border-line bg-surface p-5 shadow-card sm:p-7"
      >
        {org ? (
          <FormSection n={++n} icon={Building2} title={t(`signup.section.org.${form.role}`)}>
            {text('orgName', t(`signup.fields.orgName.${form.role}`), {
              autoComplete: 'organization',
            })}
            {text('address', t('signup.fields.address'), { autoComplete: 'street-address' })}
          </FormSection>
        ) : null}

        <FormSection n={++n} icon={UserRound} title={t('signup.section.you')}>
          {text('name', t('signup.fields.name'), { autoComplete: 'name' })}
          {text('phone', t('signup.fields.phone'), {
            type: 'tel',
            autoComplete: 'tel',
            inputMode: 'tel',
            hint: t('signup.hints.phone'),
          })}
          {!org
            ? text('address', t('signup.fields.addressOptional'), {
                autoComplete: 'street-address',
              })
            : null}
        </FormSection>

        <FormSection n={++n} icon={MapPin} title={t('signup.section.location')}>
          {text('area', t('signup.fields.area'), { hint: t('signup.hints.area') })}
          <LocationPicker
            value={form.location}
            onChange={(next) => set('location', next)}
            {...(err('location') ? { error: err('location')! } : {})}
          />
        </FormSection>

        {!finishing ? (
          <FormSection n={++n} icon={KeyRound} title={t('signup.section.account')}>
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
          </FormSection>
        ) : null}

        {failure ? <ErrorText error={failure} /> : null}

        <div className="border-t border-line pt-5">
          <Button
            type="submit"
            size="lg"
            className="w-full"
            busy={busy}
            busyLabel={t('signup.sending')}
          >
            {finishing ? t('signup.submitFinish') : t('signup.submit')}
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Button>
          <p className="mt-3 text-center text-xs leading-relaxed text-ink-soft">
            {t('signup.approvalNote')}
          </p>
        </div>
      </form>
      {haveAccount}
    </Frame>
  );
}
