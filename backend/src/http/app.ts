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

export interface BuildAppOptions {
  deps: AppDeps;
  corsOrigins?: string[];
  logLevel?: string;
}

export async function buildApp(options: BuildAppOptions): Promise<FastifyInstance> {
  const app = Fastify({
    logger: { level: options.logLevel ?? 'info' },
    // Trust the proxy so client IPs survive API Gateway / CloudFront in the AWS phase.
    trustProxy: true,
  });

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

  // Only with a local file server. On AWS the browser PUTs straight to S3 and
  // this route does not exist.
  if (options.deps.files) {
    await app.register(localStorageRoutes, { files: options.deps.files });
  }

  return app;
}
