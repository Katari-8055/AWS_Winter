/**
 * Email + password accounts for APP_ENV=local: the stand-in for Cognito's
 * sign-up, so the whole flow (sign up > emailed code > sign in > wait for an
 * admin) runs and is tested on a laptop before AWS (AGENTS.md: local first).
 *
 * "Email" here is the console: the 6-digit code is logged, and the local-only
 * route also returns it so the sign-up screen can show it. On AWS none of this
 * exists; Cognito sends a real email.
 *
 * Passwords are scrypt-hashed with a per-account salt; codes are stored as a
 * SHA-256 hash, expire after 10 minutes, and allow 5 wrong tries.
 */

import { createHash, randomBytes, randomInt, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import type { Clock } from '../../ports/clock.js';
import { ConditionFailedError, type Db } from '../../ports/db.js';
import type { IdGen } from '../../ports/id-gen.js';
import * as k from '../../core/keys.js';

const scryptAsync = promisify(scrypt) as (
  password: string,
  salt: Buffer,
  keylen: number,
) => Promise<Buffer>;

const CODE_TTL_MS = 10 * 60 * 1000;
const MAX_CODE_ATTEMPTS = 5;

export type LocalAccountErrorCode =
  | 'EMAIL_TAKEN'
  | 'NO_SUCH_ACCOUNT'
  | 'ALREADY_CONFIRMED'
  | 'BAD_CODE'
  | 'CODE_EXPIRED'
  | 'TOO_MANY_ATTEMPTS'
  | 'NOT_CONFIRMED'
  | 'BAD_CREDENTIALS';

export class LocalAccountError extends Error {
  constructor(
    readonly code: LocalAccountErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'LocalAccountError';
  }
}

interface AccountRow {
  email: string;
  userId: string;
  name: string;
  passwordHash: string;
  confirmed: boolean;
  codeHash?: string;
  codeExpiresAt?: string;
  codeAttempts: number;
  createdAt: string;
}

export interface SignedInAccount {
  userId: string;
  email: string;
  name: string;
}

export interface LocalAccountsOptions {
  db: Db;
  clock: Clock;
  idGen: IdGen;
  /** Where the "email" goes. Default console. */
  log?: (message: string) => void;
}

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await scryptAsync(password, salt, 32);
  return `${salt.toString('hex')}:${hash.toString('hex')}`;
}

async function passwordMatches(password: string, stored: string): Promise<boolean> {
  const [saltHex, hashHex] = stored.split(':');
  if (!saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, 'hex');
  const actual = await scryptAsync(password, Buffer.from(saltHex, 'hex'), expected.length);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

function newCode(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, '0');
}

export class LocalAccounts {
  private readonly log: (message: string) => void;

  constructor(private readonly opts: LocalAccountsOptions) {
    this.log = opts.log ?? ((m) => console.log(m));
  }

  private row(account: AccountRow) {
    return { ...k.localAccountKey(account.email), ...k.localAccountGsi2(account.email), entity: 'LOCAL_ACCOUNT', ...account };
  }

  private async read(email: string): Promise<AccountRow | undefined> {
    return this.opts.db.get<AccountRow>(k.localAccountKey(email));
  }

  private expiry(): string {
    return new Date(Date.parse(this.opts.clock.nowIso()) + CODE_TTL_MS).toISOString();
  }

  private send(email: string, code: string): void {
    this.log(`[local email] to ${email}: your WinterRelief code is ${code} (valid 10 minutes)`);
  }

  /**
   * Creates the account, unconfirmed, and "emails" a code. Signing up again
   * with an email that never confirmed replaces the attempt (same user id);
   * a confirmed email is taken.
   */
  async signUp(input: { email: string; password: string; name: string }): Promise<{ userId: string; code: string }> {
    const existing = await this.read(input.email);
    if (existing?.confirmed) {
      throw new LocalAccountError('EMAIL_TAKEN', 'An account with this email already exists. Sign in instead.');
    }
    const code = newCode();
    const account: AccountRow = {
      email: input.email,
      userId: existing?.userId ?? this.opts.idGen.next().toLowerCase(),
      name: input.name,
      passwordHash: await hashPassword(input.password),
      confirmed: false,
      codeHash: sha256(code),
      codeExpiresAt: this.expiry(),
      codeAttempts: 0,
      createdAt: existing?.createdAt ?? this.opts.clock.nowIso(),
    };
    try {
      await this.opts.db.put(this.row(account), {
        op: 'or',
        conditions: [
          { op: 'attributeNotExists', path: 'PK' },
          { op: 'eq', path: 'confirmed', value: false },
        ],
      });
    } catch (err) {
      if (err instanceof ConditionFailedError) {
        throw new LocalAccountError('EMAIL_TAKEN', 'An account with this email already exists. Sign in instead.');
      }
      throw err;
    }
    this.send(input.email, code);
    return { userId: account.userId, code };
  }

  async resendCode(email: string): Promise<{ code: string }> {
    const account = await this.read(email);
    if (!account) throw new LocalAccountError('NO_SUCH_ACCOUNT', 'No sign-up for this email.');
    if (account.confirmed) {
      throw new LocalAccountError('ALREADY_CONFIRMED', 'This email is already confirmed. Sign in instead.');
    }
    const code = newCode();
    await this.opts.db.update(k.localAccountKey(email), {
      set: { codeHash: sha256(code), codeExpiresAt: this.expiry(), codeAttempts: 0 },
    });
    this.send(email, code);
    return { code };
  }

  async confirm(email: string, code: string): Promise<void> {
    const account = await this.read(email);
    if (!account) throw new LocalAccountError('NO_SUCH_ACCOUNT', 'No sign-up for this email.');
    if (account.confirmed) return; // idempotent
    if (account.codeAttempts >= MAX_CODE_ATTEMPTS) {
      throw new LocalAccountError('TOO_MANY_ATTEMPTS', 'Too many wrong codes. Ask for a new code.');
    }
    if (!account.codeExpiresAt || Date.parse(account.codeExpiresAt) < Date.parse(this.opts.clock.nowIso())) {
      throw new LocalAccountError('CODE_EXPIRED', 'That code has expired. Ask for a new code.');
    }
    if (!account.codeHash || sha256(code) !== account.codeHash) {
      await this.opts.db.update(k.localAccountKey(email), { add: { codeAttempts: 1 } });
      throw new LocalAccountError('BAD_CODE', 'That code is not right. Check the email and try again.');
    }
    await this.opts.db.update(
      k.localAccountKey(email),
      { set: { confirmed: true }, remove: ['codeHash', 'codeExpiresAt'] },
    );
  }

  /** Checks the password. The same answer for a wrong email and a wrong password. */
  async signIn(email: string, password: string): Promise<SignedInAccount> {
    const account = await this.read(email);
    const ok = account ? await passwordMatches(password, account.passwordHash) : false;
    if (!account || !ok) {
      throw new LocalAccountError('BAD_CREDENTIALS', 'Email or password is not right.');
    }
    if (!account.confirmed) {
      throw new LocalAccountError('NOT_CONFIRMED', 'Confirm your email with the code we sent first.');
    }
    return { userId: account.userId, email: account.email, name: account.name };
  }
}

export function makeLocalAccounts(opts: LocalAccountsOptions): LocalAccounts {
  return new LocalAccounts(opts);
}
