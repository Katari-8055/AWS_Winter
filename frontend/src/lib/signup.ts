/**
 * The sign-up form, without React: its shape, its checks, and the draft that
 * survives a reload between "we sent you a code" and "code confirmed".
 *
 * The checks mirror the API's (backend/src/core/registration.ts and the local
 * password policy, which copies Cognito's). They are a courtesy: the server
 * checks everything again and its answer wins (AGENTS.md rule 1).
 */

import type { Registration, RegistrationInput, RegistrationRole } from '../api/types.js';

export interface SignUpForm {
  role: RegistrationRole;
  name: string;
  phone: string;
  email: string;
  password: string;
  confirm: string;
  orgName: string;
  address: string;
  area: string;
  location: { lat: number; lng: number } | null;
}

export type SignUpField = Exclude<keyof SignUpForm, 'role'>;

/** Field -> translation key of what is wrong with it. */
export type SignUpErrors = Partial<Record<SignUpField, string>>;

export function emptyForm(role: RegistrationRole): SignUpForm {
  return {
    role,
    name: '',
    phone: '',
    email: '',
    password: '',
    confirm: '',
    orgName: '',
    address: '',
    area: '',
    location: null,
  };
}

export const isOrgRole = (role: RegistrationRole): boolean => role !== 'volunteer';

const PHONE = /^\+?[0-9][0-9 -]{6,18}[0-9]$/;
const EMAIL = /^[^\s@#]+@[^\s@#]+\.[^\s@#]+$/;

/** Cognito's policy (template.yaml), which the local accounts copy. */
export function passwordProblem(password: string): string | undefined {
  if (password.length < 12) return 'signup.errors.passwordLength';
  if (!/[a-z]/.test(password) || !/[A-Z]/.test(password) || !/\d/.test(password)) {
    return 'signup.errors.passwordMix';
  }
  return undefined;
}

/**
 * Everything wrong with the form. `withAccount` is false when the person is
 * already signed in (finishing or correcting a sign-up): no email or password.
 */
export function validateSignUp(form: SignUpForm, withAccount: boolean): SignUpErrors {
  const errors: SignUpErrors = {};
  const len = (v: string) => v.trim().length;

  if (len(form.name) < 2) errors.name = 'signup.errors.name';
  if (!PHONE.test(form.phone.trim())) errors.phone = 'signup.errors.phone';
  if (len(form.area) < 2 || form.area.includes('#')) errors.area = 'signup.errors.area';
  if (!form.location) errors.location = 'signup.errors.location';

  if (isOrgRole(form.role)) {
    if (len(form.orgName) < 2) errors.orgName = 'signup.errors.orgName';
    if (len(form.address) < 5) errors.address = 'signup.errors.address';
  } else if (len(form.address) > 0 && len(form.address) < 5) {
    errors.address = 'signup.errors.address';
  }

  if (withAccount) {
    if (!EMAIL.test(form.email.trim())) errors.email = 'signup.errors.email';
    const pw = passwordProblem(form.password);
    if (pw) errors.password = pw;
    else if (form.confirm !== form.password) errors.confirm = 'signup.errors.confirm';
  }
  return errors;
}

/** What POST /registrations takes. Identity is never in it: the token says who. */
export function toRegistrationInput(form: SignUpForm): RegistrationInput {
  if (!form.location) throw new Error('location is required');
  const base = {
    role: form.role,
    name: form.name.trim(),
    phone: form.phone.trim(),
    area: form.area.trim(),
    lat: form.location.lat,
    lng: form.location.lng,
  };
  if (isOrgRole(form.role)) {
    return { ...base, orgName: form.orgName.trim(), address: form.address.trim() };
  }
  return form.address.trim() ? { ...base, address: form.address.trim() } : base;
}

/** A rejected or unfinished sign-up, back in the form to correct. */
export function formFromRegistration(reg: Registration): SignUpForm {
  return {
    ...emptyForm(reg.role),
    name: reg.name,
    phone: reg.phone,
    email: reg.email,
    orgName: reg.orgName ?? '',
    address: reg.address ?? '',
    area: reg.area,
    location: { lat: reg.lat, lng: reg.lng },
  };
}

/* ----------------------------------------------------------------- draft */

const DRAFT_KEY = 'winterrelief.signupDraft';

/** Saved after the account is created; the password is NEVER stored. */
export function saveDraft(form: SignUpForm): void {
  try {
    const { password: _p, confirm: _c, ...rest } = form;
    window.sessionStorage.setItem(DRAFT_KEY, JSON.stringify(rest));
  } catch {
    /* storage disabled: the draft just does not survive a reload */
  }
}

export function readDraft(): SignUpForm | null {
  try {
    const raw = window.sessionStorage.getItem(DRAFT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SignUpForm>;
    if (!parsed.role) return null;
    return { ...emptyForm(parsed.role), ...parsed, password: '', confirm: '' };
  } catch {
    return null;
  }
}

export function clearDraft(): void {
  try {
    window.sessionStorage.removeItem(DRAFT_KEY);
  } catch {
    /* nothing to undo */
  }
}
