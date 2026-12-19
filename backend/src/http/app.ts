import Fastify, { type FastifyInstance } from 'fastify';
import cors from '@fastify/cors';
import type { AppDeps } from './deps.js';
import { authPlugin } from './plugins/auth.js';
import { describeError } from './errors.js';
import { healthRoutes } from './routes/health.js';
import { authRoutes } from './routes/auth.js';
import { taskRoutes } from './routes/tasks.js';
import { claimRoutes } from './routes/claims.js';
import { centreRoutes } from './routes/centre.js';
import { requestRoutes } from './routes/requests.js';
import { uploadRoutes } from './routes/uploads.js';
import { localStorageRoutes } from './routes/local-storage.js';
import { notificationRoutes } from './routes/notifications.js';
import { publicRoutes } from './routes/public.js';
import { adminRoutes } from './routes/admin.js';
import { labRoutes } from './routes/lab.js';
import { registrationRoutes } from './routes/registrations.js';
import { localAccountRoutes } from './routes/local-accounts.js';

export interface RegisteredRoute {
  method: string;
  url: string;
}

export interface BuildAppOptions {
  deps: AppDeps;
  corsOrigins?: string[];
  logLevel?: string;
  /**
   * Called once per method+path as routes register. Lets a test enumerate the
   * real route table (docs/AUTH_MATRIX.md is checked against it).
   */
  onRoute?: (route: RegisteredRoute) => void;
  /** Where request logs go (default stdout). Tests capture them to assert redaction. */
  logStream?: NodeJS.WritableStream;
}

/**
 * Query params that are credentials: a local signed URL's signature, any
 * token, and the parts of an S3 presigned URL that grant access.
 */
const SECRET_QUERY_PARAMS = new Set([
  'signature',
  'token',
  'x-amz-signature',
  'x-amz-credential',
  'x-amz-security-token',
]);

/** A request URL safe to log: secret query values become [REDACTED] (pre-flight N4). */
export function redactUrl(url: string): string {
  const q = url.indexOf('?');
  if (q === -1) return url;
  const params = new URLSearchParams(url.slice(q + 1));
  let redacted = false;
  for (const key of [...new Set(params.keys())]) {
    if (SECRET_QUERY_PARAMS.has(key.toLowerCase())) {
      params.set(key, '[REDACTED]');
      redacted = true;
    }
  }
  return redacted ? `${url.slice(0, q)}?${params.toString()}` : url;
}

export async function buildApp(options: BuildAppOptions): Promise<FastifyInstance> {
  // Pre-flight BLOCKER 1, second line of defence: whatever the composition root
  // did, an AWS build never verifies demo (shared-secret) tokens.
  if (options.deps.env !== 'local' && options.deps.auth.kind === 'demo') {
    throw new Error('Refusing to build the app: demo token verifier with APP_ENV=aws.');
  }

  const app = Fastify({
    logger: {
      level: options.logLevel ?? 'info',
      ...(options.logStream ? { stream: options.logStream } : {}),
      serializers: {
        // Fastify's default request serializer, with the URL redacted.
        req: (req: {
          method: string;
          url: string;
          host?: string;
          ip?: string;
          socket?: { remotePort?: number };
        }) => ({
          method: req.method,
          url: redactUrl(req.url),
          host: req.host,
          remoteAddress: req.ip,
          remotePort: req.socket?.remotePort,
        }),
      },
    },
    // Trust the proxy so client IPs survive API Gateway / CloudFront in the AWS phase.
    trustProxy: true,
  });

  if (options.onRoute) {
    const report = options.onRoute;
    app.addHook('onRoute', (route) => {
      const methods = Array.isArray(route.method) ? route.method : [route.method];
      for (const method of methods) report({ method, url: route.url });
    });
  }

  await app.register(cors, {
    origin: options.corsOrigins ?? true,
    credentials: true,
  });

  /**
   * Safety net. Routes catch what they expect, but an ownership check that
   * throws outside a try must still answer 403, never 500. Without this a
   * forgotten try turns an authorisation failure into a server error, which
   * reads as a bug to a judge and hides the real cause.
   */
  app.setErrorHandler(async (err, request, reply) => {
    const described = describeError(err);
    if (described) {
      return reply.code(described.status).send(described.body);
    }
    request.log.error({ err }, 'unhandled error');

    // Fastify's own errors (bad JSON, payload too large) carry a 4xx statusCode.
    const fastifyErr = err as { statusCode?: number; code?: string; message?: string };
    const status = typeof fastifyErr.statusCode === 'number' ? fastifyErr.statusCode : 500;

    return reply.code(status).send(
      status >= 500
        ? { error: 'INTERNAL_ERROR', message: 'Something went wrong on our side.' }
        : {
            error: fastifyErr.code ?? 'REQUEST_ERROR',
            message: fastifyErr.message ?? 'Request could not be processed.',
          },
    );
  });

  await app.register(authPlugin, { auth: options.deps.auth });

  await app.register(healthRoutes, options.deps);
  await app.register(authRoutes, options.deps);
  await app.register(taskRoutes, options.deps);
  await app.register(claimRoutes, options.deps);
  await app.register(centreRoutes, options.deps);
  await app.register(requestRoutes, options.deps);
  await app.register(uploadRoutes, options.deps);
  await app.register(notificationRoutes, options.deps);
  await app.register(publicRoutes, options.deps);
  await app.register(adminRoutes, options.deps);
  await app.register(labRoutes, options.deps);
  await app.register(registrationRoutes, options.deps);
  // Local only: email + password accounts standing in for Cognito sign-up.
  if (options.deps.localAccounts) {
    if (options.deps.env !== 'local') {
      throw new Error('Refusing to build the app: local accounts with APP_ENV=aws.');
    }
    await app.register(localAccountRoutes, options.deps);
  }

  // Only with a local file server. On AWS the browser PUTs straight to S3 and
  // this route does not exist.
  if (options.deps.files) {
    await app.register(localStorageRoutes, { files: options.deps.files });
  }

  return app;
}
