/**
 * Zod schemas for every domain entity (AGENTS.md rule 11).
 *
 * These validate both inbound HTTP payloads and rows read back from the database,
 * so a malformed row fails loudly at the boundary instead of corrupting a transaction.
 */

import { z } from 'zod';
import type { ActivityType, ClaimStatus, LedgerReason, Urgency } from './types.js';

/**
 * Opaque id: never parsed for meaning (AGENTS.md rule 8), but it must be SAFE to
 * interpolate, because ids end up in two places that give them structure.
 *
 *   1. Composite keys, `CLAIM#<id>`, where a `#` would make the key ambiguous.
 *   2. Storage keys, `proofs/<claimId>/<ulid>.jpg`, where a `/` or a `..` is a
 *      path. A claimId is chosen by the CLIENT (rule 4), so `../../evil` used to
 *      be a perfectly valid id that built a key pointing out of the proof tree.
 *      The disk adapter refused it, but only by throwing - a 500 where the
 *      honest answer is a 400, and a bad id that had already been written to a
 *      claim row.
 *
 * So: letters, digits, dot, underscore and hyphen, starting with an alphanumeric.
 * That covers every id the app uses - `centre-north`, `JACKET-L`, a ULID and a
 * Cognito `sub` UUID - and nothing that means something to a file system.
 */
export const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

export const idSchema = z
  .string()
  .min(1, 'id must not be empty')
  .max(128, 'id too long')
  .regex(ID_PATTERN, 'id may contain only letters, digits, dot, underscore and hyphen');

/** The same rule as a predicate, for pure code that has no zod to hand. */
export function isSafeId(value: string): boolean {
  return value.length > 0 && value.length <= 128 && ID_PATTERN.test(value);
}

export const isoSchema = z.iso.datetime({ message: 'must be an ISO-8601 UTC timestamp' });

export const latSchema = z.number().min(-90).max(90);
export const lngSchema = z.number().min(-180).max(180);

export const orgTypeSchema = z.enum(['centre', 'shelter']);
export const roleSchema = z.enum(['volunteer', 'shelter', 'centre', 'admin']);
export const urgencySchema = z.enum(['CRITICAL', 'HIGH', 'NORMAL', 'LOW']);

export const claimStatusSchema = z.enum([
  'CLAIMED',
  'PICKED_UP',
  'IN_TRANSIT',
  'DELIVERED',
  'CONFIRMED',
  'EXPIRED',
  'TRIMMED',
]);

export const ledgerReasonSchema = z.enum([
  'DONATION',
  'CLAIMED',
  'PICKUP',
  'EXPIRY',
  'TRIM',
  'TRIM_AFTER_PICKUP',
  'ADJUSTMENT',
]);

export const activityTypeSchema = z.enum([
  'CLAIM',
  'DELIVERY',
  'CONFIRM',
  'REQUEST',
  'EXPIRY',
  'TRIM',
  'WEATHER',
  'SHORTAGE',
  'SEED',
]);

/**
 * Compile-time guard: a zod enum that drifts from its domain union is a type error,
 * not a runtime surprise in a transaction.
 */
type Assert<T extends true> = T;
type Eq<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;

export type _UrgencyInSync = Assert<Eq<z.infer<typeof urgencySchema>, Urgency>>;
export type _ClaimStatusInSync = Assert<Eq<z.infer<typeof claimStatusSchema>, ClaimStatus>>;
export type _LedgerReasonInSync = Assert<Eq<z.infer<typeof ledgerReasonSchema>, LedgerReason>>;
export type _ActivityTypeInSync = Assert<Eq<z.infer<typeof activityTypeSchema>, ActivityType>>;

export const orgSchema = z.object({
  orgId: idSchema,
  type: orgTypeSchema,
  name: z.string().min(1).max(120),
  lat: latSchema,
  lng: lngSchema,
  area: z
    .string()
    .min(1)
    .max(60)
    .refine((v) => !v.includes('#'), 'area must not contain "#"'),
  verified: z.boolean(),
  lab: z.boolean().optional(),
  sample: z.boolean().optional(),
});

export const userSchema = z.object({
  userId: idSchema,
  role: roleSchema,
  name: z.string().min(1).max(120),
  orgId: idSchema.optional(),
  lat: latSchema.optional(),
  lng: lngSchema.optional(),
  lab: z.boolean().optional(),
  sample: z.boolean().optional(),
});

export const catalogItemSchema = z.object({
  itemId: idSchema,
  nameEn: z.string().min(1).max(60),
  nameHi: z.string().min(1).max(60),
  /** Names in further languages, keyed by a two-letter code (bn, mr, te, ta, gu). */
  names: z.record(z.string().regex(/^[a-z]{2}$/), z.string().min(1).max(60)).optional(),
});

export const stockSchema = z.object({
  centreId: idSchema,
  itemId: idSchema,
  available: z.number().int().min(0),
  reserved: z.number().int().min(0),
  lab: z.boolean().optional(),
});

export const requestSchema = z.object({
  reqId: idSchema,
  shelterId: idSchema,
  itemId: idSchema,
  qtyNeeded: z.number().int().positive(),
  remaining: z.number().int().min(0),
  confirmedQty: z.number().int().min(0),
  urgency: urgencySchema,
  peopleCount: z.number().int().min(0),
  note: z.string().max(500).optional(),
  createdAt: isoSchema,
  cancelledAt: isoSchema.optional(),
  shortageAlertedAt: isoSchema.optional(),
  lab: z.boolean().optional(),
  sample: z.boolean().optional(),
});

export const claimSchema = z.object({
  claimId: idSchema,
  requestId: idSchema,
  centreId: idSchema,
  itemId: idSchema,
  qty: z.number().int().min(0),
  trimmedQty: z.number().int().min(0),
  volunteerId: idSchema,
  status: claimStatusSchema,
  createdAt: isoSchema,
  expiresAt: isoSchema,
  proofKey: z.string().max(400).optional(),
  deliveredAt: isoSchema.optional(),
  confirmedAt: isoSchema.optional(),
  lab: z.boolean().optional(),
});

export const ledgerRowSchema = z.object({
  ledgerId: idSchema,
  centreId: idSchema,
  itemId: idSchema,
  deltaAvailable: z.number().int(),
  deltaReserved: z.number().int(),
  reason: ledgerReasonSchema,
  refId: idSchema,
  ts: isoSchema,
  sample: z.boolean().optional(),
});

export const notificationSchema = z.object({
  notifId: idSchema,
  userId: idSchema,
  message: z.string().min(1).max(500),
  kind: z.string().min(1).max(40),
  read: z.boolean(),
  ts: isoSchema,
});

export const registrationRoleSchema = z.enum(['volunteer', 'shelter', 'centre']);
export const registrationStatusSchema = z.enum(['PENDING', 'APPROVED', 'REJECTED']);

/** A place name: also a key segment (AREA#<area>), so no "#". */
export const areaSchema = z
  .string()
  .trim()
  .min(2, 'area is too short')
  .max(60, 'area is too long')
  .refine((v) => !v.includes('#'), 'area must not contain "#"');

/** Lenient on format (+, spaces, dashes), strict on length and characters. */
export const phoneSchema = z
  .string()
  .trim()
  .regex(/^\+?[0-9][0-9 -]{6,18}[0-9]$/, 'phone must be 8-20 digits, optionally starting with +');

/** Lower-cased; "#" refused because the local account key is built from it. */
export const emailSchema = z
  .email('must be a valid email address')
  .max(254)
  .transform((v) => v.trim().toLowerCase())
  .refine((v) => !v.includes('#'), 'email must not contain "#"');

export const registrationSchema = z.object({
  userId: idSchema,
  loginName: z.string().min(1).max(254),
  email: z.string().min(3).max(254),
  role: registrationRoleSchema,
  name: z.string().min(1).max(120),
  phone: z.string().min(1).max(30),
  area: z.string().min(1).max(60),
  lat: latSchema,
  lng: lngSchema,
  orgName: z.string().min(1).max(120).optional(),
  address: z.string().min(1).max(300).optional(),
  status: registrationStatusSchema,
  createdAt: isoSchema,
  updatedAt: isoSchema,
  decidedAt: isoSchema.optional(),
  decidedBy: idSchema.optional(),
  rejectReason: z.string().min(1).max(300).optional(),
  orgId: idSchema.optional(),
});

export const activityEntrySchema = z.object({
  activityId: idSchema,
  text: z.string().min(1).max(300),
  type: activityTypeSchema,
  ts: isoSchema,
  ttl: z.number().int().positive(),
  lab: z.boolean().optional(),
});

export const areaWeatherSchema = z.object({
  area: z.string().min(1).max(60),
  coldBoost: z.number().int().min(0).max(20),
  reason: z.string().min(1).max(200),
  tempC: z.number().optional(),
  updatedAt: isoSchema,
});

export const statsSchema = z.object({
  conflictsPrevented: z.number().int().min(0),
  itemsDelivered: z.number().int().min(0),
});

/**
 * Parses a row read from the database, naming the entity in the error so a bad
 * row is traceable. Reads go through this rather than a bare cast.
 */
export function parseRow<T>(schema: z.ZodType<T>, row: unknown, entity: string): T {
  const result = schema.safeParse(row);
  if (!result.success) {
    throw new Error(
      `Invalid ${entity} row: ${result.error.issues.map((i) => `${i.path.join('.')} ${i.message}`).join('; ')}`,
    );
  }
  return result.data;
}
