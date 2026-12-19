/**
 * Local email + password sign-up and sign-in: what Cognito does on AWS.
 * Registered ONLY when the composition provides `localAccounts` (APP_ENV=local);
 * on AWS these routes do not exist (Fastify's own 404).
 *
 *   POST /auth/local/signup   {email, password, name}  -> 201, code "emailed" (logged, and returned as devCode)
 *   POST /auth/local/resend   {email}                  -> a new code
 *   POST /auth/local/confirm  {email, code}            -> email confirmed
 *   POST /auth/local/login    {email, password}        -> a token
 *   POST /auth/local/refresh  (bearer)                 -> a fresh token (role once approved)
 *
 * The login token carries the role only if an admin approved the account (a
 * USER row exists); otherwise it is an identity token, accepted by the
 * registration routes alone, exactly like a Cognito user in no group.
 */

import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppDeps } from '../deps.js';
import { emailSchema } from '../../core/schemas.js';
import { identityOf } from '../plugins/auth.js';
import * as k from '../../core/keys.js';
import { rowToUser } from '../../core/rows.js';
import { LocalAccountError, type LocalAccountErrorCode } from '../../adapters/local/local-accounts.js';

/** Cognito's policy in template.yaml, so local and AWS refuse the same passwords. */
export const passwordSchema = z
  .string()
  .min(12, 'password must be at least 12 characters')
  .max(128, 'password is too long')
  .regex(/[a-z]/, 'password needs a lowercase letter')
  .regex(/[A-Z]/, 'password needs an uppercase letter')
  .regex(/\d/, 'password needs a digit');

const signUpBody = z
  .object({
    email: emailSchema,
    password: passwordSchema,
    name: z.string().trim().min(2).max(120),
  })
  .strict();
const emailBody = z.object({ email: emailSchema }).strict();
const confirmBody = z
  .object({ email: emailSchema, code: z.string().regex(/^\d{6}$/, 'code must be 6 digits') })
  .strict();
const loginBody = z.object({ email: emailSchema, password: z.string().min(1).max(128) }).strict();

const STATUS: Record<LocalAccountErrorCode, number> = {
  EMAIL_TAKEN: 409,
  NO_SUCH_ACCOUNT: 404,
  ALREADY_CONFIRMED: 409,
  BAD_CODE: 400,
  CODE_EXPIRED: 400,
  TOO_MANY_ATTEMPTS: 429,
  NOT_CONFIRMED: 403,
  BAD_CREDENTIALS: 401,
};

function invalid(error: z.ZodError): { error: string; message: string } {
  return {
    error: 'INVALID_INPUT',
    message: error.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; '),
  };
}

export async function localAccountRoutes(app: FastifyInstance, deps: AppDeps): Promise<void> {
  const accounts = deps.localAccounts;
  if (!accounts) return;
  const auth = deps.auth;

  app.setErrorHandler(async (err, _request, reply) => {
    if (err instanceof LocalAccountError) {
      return reply.code(STATUS[err.code]).send({ error: err.code, message: err.message });
    }
    throw err;
  });

  app.post('/auth/local/signup', async (request, reply) => {
    const parsed = signUpBody.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send(invalid(parsed.error));
    const { code } = await accounts.signUp(parsed.data);
    return reply.code(201).send({
      email: parsed.data.email,
      // Local only: there is no mail server, so the screen shows the code.
      devCode: code,
      message: 'We sent a 6-digit code to your email (locally: printed in the API console).',
    });
  });

  app.post('/auth/local/resend', async (request, reply) => {
    const parsed = emailBody.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send(invalid(parsed.error));
    const { code } = await accounts.resendCode(parsed.data.email);
    return reply.send({ email: parsed.data.email, devCode: code });
  });

  app.post('/auth/local/confirm', async (request, reply) => {
    const parsed = confirmBody.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send(invalid(parsed.error));
    await accounts.confirm(parsed.data.email, parsed.data.code);
    return reply.send({ confirmed: true });
  });

  /**
   * The token for an account: with the role once an admin approved it (a USER
   * row exists), else an identity token only the registration routes accept.
   */
  async function tokenFor(account: { userId: string; email?: string; name: string }) {
    const claims = account.email
      ? { email: account.email, loginName: account.email, name: account.name }
      : undefined;
    const row = await deps.db.get(k.userKey(account.userId));
    if (!row) {
      if (!auth.issueIdentityToken || !claims) return undefined;
      const token = await auth.issueIdentityToken(account.userId, claims);
      return {
        token,
        user: { userId: account.userId, role: null, name: account.name, orgId: null, lat: null, lng: null },
        approved: false,
      };
    }
    const user = rowToUser(row);
    if (!auth.issueDemoToken) return undefined;
    const token = await auth.issueDemoToken(
      {
        userId: user.userId,
        role: user.role,
        ...(user.orgId ? { orgId: user.orgId } : {}),
        name: user.name,
      },
      claims,
    );
    return {
      token,
      user: {
        userId: user.userId,
        role: user.role,
        name: user.name,
        orgId: user.orgId ?? null,
        lat: user.lat ?? null,
        lng: user.lng ?? null,
      },
      approved: true,
    };
  }

  app.post('/auth/local/login', async (request, reply) => {
    const parsed = loginBody.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send(invalid(parsed.error));
    const account = await accounts.signIn(parsed.data.email, parsed.data.password);
    const out = await tokenFor(account);
    if (!out) return reply.code(404).send({ error: 'NOT_FOUND', message: 'Not available.' });
    return reply.send(out);
  });

  /**
   * A fresh token for the caller, read from the table NOW: how a person who
   * was waiting picks up their role once an admin approves (Cognito's
   * refresh-token flow does the same on AWS). Identity from the token only.
   */
  app.post('/auth/local/refresh', { preHandler: [app.identify] }, async (request, reply) => {
    const identity = identityOf(request);
    const name = identity.principal?.name ?? identity.email ?? identity.userId;
    const out = await tokenFor({
      userId: identity.userId,
      ...(identity.email ? { email: identity.email } : {}),
      name,
    });
    if (!out) {
      return reply.code(403).send({ error: 'NO_ROLE', message: 'This account has no role yet.' });
    }
    return reply.send(out);
  });
}
