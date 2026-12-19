/**
 * Self-registration: sign up > confirm email > wait > admin approves or rejects.
 *
 * Who the person is (user id, login name, email) comes from the verified token,
 * never from the body (AGENTS.md rule 11). The body only describes the person
 * and, for a centre or shelter, the organisation.
 *
 * Approval is one transaction: the registration flips PENDING -> APPROVED (on
 * condition it is still PENDING), the USER row is created (on condition it does
 * not exist), and for a centre or shelter the ORG row too. Only then is the role
 * granted at the identity provider, which is idempotent: if that step fails the
 * admin approves again and only the grant is repeated.
 */

import { z } from 'zod';
import type { Clock } from '../ports/clock.js';
import { ConditionFailedError, type Db, type TransactOp } from '../ports/db.js';
import type { Directory } from '../ports/directory.js';
import type { IdGen } from '../ports/id-gen.js';
import type { Notifier } from '../ports/notifier.js';
import { idsOf, usersWithRole } from './audience.js';
import { DomainError } from './errors.js';
import * as k from './keys.js';
import { orgToRow, registrationToRow, rowToRegistration, userToRow } from './rows.js';
import { areaSchema, latSchema, lngSchema, phoneSchema } from './schemas.js';
import type { Org, Registration, RegistrationStatus, User } from './types.js';

/* ---------------------------------------------------------------- input */

const personName = z.string().trim().min(2, 'name is too short').max(120, 'name is too long');

const common = {
  name: personName,
  phone: phoneSchema,
  area: areaSchema,
  lat: latSchema,
  lng: lngSchema,
};

/**
 * What the sign-up form sends. Strict: an unknown key (a `role: 'admin'`, a
 * `userId`, an `orgId`) is a 400, not silently dropped.
 */
export const registrationInputSchema = z.discriminatedUnion('role', [
  z
    .object({
      role: z.literal('volunteer'),
      ...common,
      address: z.string().trim().min(5).max(300).optional(),
    })
    .strict(),
  z
    .object({
      role: z.literal('shelter'),
      ...common,
      orgName: personName,
      address: z.string().trim().min(5, 'address is too short').max(300, 'address is too long'),
    })
    .strict(),
  z
    .object({
      role: z.literal('centre'),
      ...common,
      orgName: personName,
      address: z.string().trim().min(5, 'address is too short').max(300, 'address is too long'),
    })
    .strict(),
]);

export type RegistrationInput = z.infer<typeof registrationInputSchema>;

/** The caller, from the verified token. */
export interface Registrant {
  userId: string;
  loginName: string;
  /** Verified by the identity provider. Required to sign up. */
  email?: string;
}

export interface RegistrationDeps {
  db: Db;
  clock: Clock;
  idGen: IdGen;
  notifier: Notifier;
}

export interface ApprovalDeps extends RegistrationDeps {
  directory: Directory;
}

const ROLE_LABEL: Record<Registration['role'], string> = {
  volunteer: 'volunteer',
  shelter: 'shelter',
  centre: 'donation centre',
};

/* --------------------------------------------------------------- reads */

export async function getRegistration(db: Db, userId: string): Promise<Registration | undefined> {
  const row = await db.get(k.registrationKey(userId));
  return row ? rowToRegistration(row) : undefined;
}

/** The admin's queue for one status, oldest first. */
export async function listRegistrations(
  db: Db,
  status: RegistrationStatus,
): Promise<Registration[]> {
  const rows = await db.queryAll({ index: 'GSI2', pk: k.registrationsPartition(status) });
  return rows.map(rowToRegistration);
}

/* -------------------------------------------------------------- submit */

/**
 * Records a sign-up as PENDING and tells the admins.
 *
 * Allowed when there is no sign-up yet, or the last one was REJECTED (the
 * person may correct it and apply again). A PENDING or APPROVED one is a 409.
 * The condition is in the write itself, so two tabs racing cannot both win.
 */
export async function submitRegistration(
  deps: RegistrationDeps,
  who: Registrant,
  input: RegistrationInput,
): Promise<Registration> {
  if (!who.email) {
    throw new DomainError(
      'EMAIL_NOT_VERIFIED',
      'Confirm your email address with the code we sent before completing sign-up.',
    );
  }
  if (await deps.db.get(k.userKey(who.userId))) {
    throw new DomainError('ALREADY_HAS_ROLE', 'This account is already approved.');
  }

  const now = deps.clock.nowIso();
  const registration: Registration = {
    userId: who.userId,
    loginName: who.loginName,
    email: who.email,
    role: input.role,
    name: input.name,
    phone: input.phone,
    area: input.area,
    lat: input.lat,
    lng: input.lng,
    ...('orgName' in input ? { orgName: input.orgName } : {}),
    ...(input.address ? { address: input.address } : {}),
    status: 'PENDING',
    createdAt: now,
    updatedAt: now,
  };

  try {
    await deps.db.put(registrationToRow(registration), {
      op: 'or',
      conditions: [
        { op: 'attributeNotExists', path: 'PK' },
        { op: 'eq', path: 'status', value: 'REJECTED' },
      ],
    });
  } catch (err) {
    if (!(err instanceof ConditionFailedError)) throw err;
    const existing = await getRegistration(deps.db, who.userId);
    throw new DomainError(
      'REGISTRATION_EXISTS',
      existing?.status === 'APPROVED'
        ? 'This account is already approved.'
        : 'Your sign-up is already waiting for an admin.',
      { status: existing?.status ?? 'PENDING' },
    );
  }

  const admins = idsOf(await usersWithRole(deps.db, 'admin'));
  const who_ = registration.orgName ?? registration.name;
  await deps.notifier.sendMany(
    admins.map((userId) => ({
      userId,
      kind: 'REGISTRATION' as const,
      message: `New ${ROLE_LABEL[registration.role]} sign-up: ${who_} (${registration.area}) is waiting for approval.`,
      email: true,
    })),
  );

  return registration;
}

/* ------------------------------------------------------------- decide */

async function pendingOrThrow(db: Db, userId: string): Promise<Registration> {
  const found = await getRegistration(db, userId);
  if (!found) throw new DomainError('REGISTRATION_NOT_FOUND', 'No such sign-up.');
  return found;
}

function decidedError(reg: Registration): DomainError {
  return new DomainError(
    'REGISTRATION_DECIDED',
    reg.status === 'APPROVED'
      ? 'This sign-up was already approved.'
      : 'This sign-up was already rejected.',
    { status: reg.status },
  );
}

/**
 * Approves a PENDING sign-up. Approving one that is already APPROVED repeats
 * only the identity-provider grant (the retry path); REJECTED is a 409.
 */
export async function approveRegistration(
  deps: ApprovalDeps,
  adminId: string,
  userId: string,
): Promise<Registration> {
  let reg = await pendingOrThrow(deps.db, userId);
  if (reg.status === 'REJECTED') throw decidedError(reg);

  let firstApproval = false;
  if (reg.status === 'PENDING') {
    const now = deps.clock.nowIso();
    const orgId = reg.role === 'volunteer' ? undefined : `org-${deps.idGen.next().toLowerCase()}`;
    const approved: Registration = {
      ...reg,
      status: 'APPROVED',
      updatedAt: now,
      decidedAt: now,
      decidedBy: adminId,
      ...(orgId ? { orgId } : {}),
    };
    const user: User = {
      userId: reg.userId,
      role: reg.role,
      name: reg.name,
      ...(orgId ? { orgId } : {}),
      lat: reg.lat,
      lng: reg.lng,
    };
    const ops: TransactOp[] = [
      {
        kind: 'put',
        item: registrationToRow(approved),
        condition: { op: 'eq', path: 'status', value: 'PENDING' },
      },
      {
        kind: 'put',
        item: userToRow(user),
        condition: { op: 'attributeNotExists', path: 'PK' },
      },
    ];
    if (orgId && reg.orgName && reg.role !== 'volunteer') {
      const org: Org = {
        orgId,
        type: reg.role,
        name: reg.orgName,
        lat: reg.lat,
        lng: reg.lng,
        area: reg.area,
        // An admin just checked it: that is what verified means here.
        verified: true,
      };
      ops.push({
        kind: 'put',
        item: orgToRow(org),
        condition: { op: 'attributeNotExists', path: 'PK' },
      });
    }

    try {
      await deps.db.transactWrite(ops);
      reg = approved;
      firstApproval = true;
    } catch (err) {
      if (!(err instanceof ConditionFailedError)) throw err;
      // Another admin decided first, or the account already has a USER row.
      const now_ = await pendingOrThrow(deps.db, userId);
      if (now_.status !== 'APPROVED') {
        if (now_.status === 'PENDING') {
          throw new DomainError('ALREADY_HAS_ROLE', 'This account already has a role.');
        }
        throw decidedError(now_);
      }
      reg = now_;
    }
  }

  try {
    await deps.directory.grantRole({
      userId: reg.userId,
      loginName: reg.loginName,
      role: reg.role,
      ...(reg.orgId ? { orgId: reg.orgId } : {}),
    });
  } catch {
    throw new DomainError(
      'DIRECTORY_FAILED',
      'Approved, but the sign-in permission could not be set. Approve again to retry.',
    );
  }

  if (firstApproval) {
    await deps.notifier.send({
      userId: reg.userId,
      kind: 'SYSTEM',
      message: `Welcome to WinterRelief, ${reg.name}. Your ${ROLE_LABEL[reg.role]} account was approved.`,
    });
  }
  return reg;
}

export async function rejectRegistration(
  deps: RegistrationDeps,
  adminId: string,
  userId: string,
  reason?: string,
): Promise<Registration> {
  const reg = await pendingOrThrow(deps.db, userId);
  if (reg.status !== 'PENDING') throw decidedError(reg);

  const now = deps.clock.nowIso();
  const rejected: Registration = {
    ...reg,
    status: 'REJECTED',
    updatedAt: now,
    decidedAt: now,
    decidedBy: adminId,
    ...(reason ? { rejectReason: reason } : {}),
  };
  try {
    await deps.db.put(registrationToRow(rejected), {
      op: 'eq',
      path: 'status',
      value: 'PENDING',
    });
  } catch (err) {
    if (!(err instanceof ConditionFailedError)) throw err;
    throw decidedError(await pendingOrThrow(deps.db, userId));
  }
  return rejected;
}
