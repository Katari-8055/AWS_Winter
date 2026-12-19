/**
 * The sign-up form's own checks. They mirror the API's (the server checks
 * again and wins); these tests pin that the two agree on the edges.
 */

import { beforeEach, describe, expect, it } from 'vitest';
import {
  clearDraft,
  emptyForm,
  formFromRegistration,
  passwordProblem,
  readDraft,
  saveDraft,
  toRegistrationInput,
  validateSignUp,
  type SignUpForm,
} from './signup.js';

const GOOD: SignUpForm = {
  ...emptyForm('shelter'),
  name: 'Asha Verma',
  phone: '+91 98100 12345',
  email: 'asha@example.test',
  password: 'Winter-Relief-2026',
  confirm: 'Winter-Relief-2026',
  orgName: 'Mayur Vihar Night Shelter',
  address: 'Pocket 2, Mayur Vihar Phase 1',
  area: 'Mayur Vihar',
  location: { lat: 28.6077, lng: 77.2936 },
};

describe('validateSignUp', () => {
  it('accepts a complete shelter form', () => {
    expect(validateSignUp(GOOD, true)).toEqual({});
  });

  it('needs the organisation name and address for a centre or shelter, not a volunteer', () => {
    const bare = { ...GOOD, orgName: '', address: '' };
    expect(Object.keys(validateSignUp(bare, true)).sort()).toEqual(['address', 'orgName']);
    expect(validateSignUp({ ...bare, role: 'volunteer' }, true)).toEqual({});
    expect(validateSignUp({ ...bare, role: 'centre' }, true)).toHaveProperty('orgName');
  });

  it('requires the map pin', () => {
    expect(validateSignUp({ ...GOOD, location: null }, true)).toHaveProperty('location');
  });

  it('refuses a bad phone, a short area, and an area with #', () => {
    expect(validateSignUp({ ...GOOD, phone: 'call me' }, true)).toHaveProperty('phone');
    expect(validateSignUp({ ...GOOD, area: 'O' }, true)).toHaveProperty('area');
    expect(validateSignUp({ ...GOOD, area: 'Okhla#2' }, true)).toHaveProperty('area');
  });

  it('applies Cognito\'s password policy, and the two must match', () => {
    expect(passwordProblem('Short1a')).toBe('signup.errors.passwordLength');
    expect(passwordProblem('alllowercase-2026')).toBe('signup.errors.passwordMix');
    expect(passwordProblem('Winter-Relief-2026')).toBeUndefined();
    expect(validateSignUp({ ...GOOD, confirm: 'Winter-Relief-2027' }, true)).toHaveProperty('confirm');
  });

  it('does not ask a signed-in person for an email or password again', () => {
    const noAccount = { ...GOOD, email: '', password: '', confirm: '' };
    expect(validateSignUp(noAccount, false)).toEqual({});
    expect(validateSignUp(noAccount, true)).toHaveProperty('email');
  });
});

describe('toRegistrationInput', () => {
  it('sends only the details, never who the person is', () => {
    const input = toRegistrationInput({ ...GOOD, name: '  Asha Verma  ' });
    expect(input).toEqual({
      role: 'shelter',
      name: 'Asha Verma',
      phone: '+91 98100 12345',
      area: 'Mayur Vihar',
      lat: 28.6077,
      lng: 77.2936,
      orgName: 'Mayur Vihar Night Shelter',
      address: 'Pocket 2, Mayur Vihar Phase 1',
    });
    expect(input).not.toHaveProperty('email');
    expect(input).not.toHaveProperty('password');
  });

  it('leaves out an empty optional address for a volunteer', () => {
    const input = toRegistrationInput({ ...GOOD, role: 'volunteer', address: '', orgName: '' });
    expect(input).not.toHaveProperty('address');
    expect(input).not.toHaveProperty('orgName');
  });
});

describe('the draft', () => {
  beforeEach(() => clearDraft());

  it('survives a reload without ever storing the password', () => {
    saveDraft(GOOD);
    const raw = window.sessionStorage.getItem('winterrelief.signupDraft') ?? '';
    expect(raw).not.toContain('Winter-Relief-2026');
    expect(readDraft()).toEqual({ ...GOOD, password: '', confirm: '' });
    clearDraft();
    expect(readDraft()).toBeNull();
  });

  it('a rejected sign-up comes back into the form to correct', () => {
    const form = formFromRegistration({
      ...toRegistrationInput(GOOD),
      role: 'shelter',
      userId: 'u-1',
      loginName: 'asha@example.test',
      email: 'asha@example.test',
      status: 'REJECTED',
      createdAt: '2026-12-19T10:00:00.000Z',
      updatedAt: '2026-12-19T11:00:00.000Z',
      rejectReason: 'Phone did not answer',
    });
    expect(form).toMatchObject({ orgName: GOOD.orgName, location: GOOD.location, password: '' });
  });
});
