/**
 * Domain error -> HTTP. Core never names a status code; this is the only place
 * that decides one.
 */

import type { FastifyReply } from 'fastify';
import { DomainError, type DomainErrorCode } from '../core/errors.js';
import { AuthError } from '../adapters/local/demo-auth.js';

const STATUS: Record<DomainErrorCode, number> = {
  INSUFFICIENT_STOCK: 409,
  REQUEST_FULL_OR_CANCELLED: 409,
  CLAIM_OWNED_BY_ANOTHER_VOLUNTEER: 409,
  TRANSACTION_CONFLICT: 409,
  REQUEST_NOT_FOUND: 404,
  CLAIM_NOT_FOUND: 404,
  CENTRE_NOT_FOUND: 404,
  SHELTER_NOT_FOUND: 404,
  STOCK_NOT_FOUND: 404,
  ITEM_NOT_FOUND: 404,
  INVALID_TRANSITION: 409,
  BELOW_DELIVERED_QTY: 409,
  REQUEST_CANCELLED: 409,
  // 422: the request was well formed and authorised, but the uploaded file is not
  // something we can accept as proof.
  PROOF_REQUIRED: 422,
  PROOF_INVALID: 422,
  FORBIDDEN: 403,
  INVALID_INPUT: 400,
  LAB_NOT_SEEDED: 409,
  REGISTRATION_NOT_FOUND: 404,
  REGISTRATION_EXISTS: 409,
  REGISTRATION_DECIDED: 409,
  ALREADY_HAS_ROLE: 409,
  EMAIL_NOT_VERIFIED: 403,
  // The table is right; the identity provider is not reachable or refused.
  // Retrying the approval is safe and finishes the job.
  DIRECTORY_FAILED: 502,
};

export function statusFor(code: DomainErrorCode): number {
  return STATUS[code] ?? 500;
}

export interface ErrorBody {
  error: string;
  message: string;
  [key: string]: unknown;
}

/**
 * Maps a thrown error to a status and body, or undefined if it is not one we
 * recognise (which must become a 500, not a misleading 4xx).
 */
export function describeError(err: unknown): { status: number; body: ErrorBody } | undefined {
  if (err instanceof DomainError) {
    return {
      status: statusFor(err.code),
      body: { error: err.code, message: err.message, ...err.details },
    };
  }
  if (err instanceof AuthError) {
    return { status: 401, body: { error: 'UNAUTHENTICATED', message: err.message } };
  }
  if (err instanceof Error && err.name === 'ForbiddenError') {
    return { status: 403, body: { error: 'FORBIDDEN', message: err.message } };
  }
  return undefined;
}

/** Sends the right status and body for any error a route can raise. */
export async function sendError(
  reply: FastifyReply,
  err: unknown,
  extra: Record<string, unknown> = {},
): Promise<void> {
  if (err instanceof DomainError) {
    await reply
      .code(statusFor(err.code))
      .send({ error: err.code, message: err.message, ...err.details, ...extra });
    return;
  }
  if (err instanceof AuthError) {
    await reply.code(401).send({ error: 'UNAUTHENTICATED', message: err.message });
    return;
  }
  if (err instanceof Error && err.name === 'ForbiddenError') {
    await reply.code(403).send({ error: 'FORBIDDEN', message: err.message });
    return;
  }
  throw err;
}
