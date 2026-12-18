/**
 * The API Lambda, as a factory so it can be tested without AWS.
 *
 * The SAME Fastify app as `npm run dev`, behind @fastify/aws-lambda (API Gateway
 * HTTP API, payload format 2.0). The app is built on the first invocation and
 * reused by every warm invocation after it; concurrent first invocations share
 * one build.
 */

import awsLambdaFastify from '@fastify/aws-lambda';
import type { APIGatewayProxyEventV2, Context } from 'aws-lambda';
import type { FastifyInstance } from 'fastify';

export interface ApiResult {
  statusCode: number;
  headers: Record<string, string>;
  body?: string;
  isBase64Encoded?: boolean;
  cookies?: string[];
}

export type ApiHandler = (event: APIGatewayProxyEventV2, context: Context) => Promise<ApiResult>;

export function makeApiHandler(build: () => Promise<FastifyInstance>): ApiHandler {
  let proxy: Promise<ApiHandler> | undefined;

  const init = async (): Promise<ApiHandler> => {
    const app = await build();
    const handler = awsLambdaFastify<APIGatewayProxyEventV2>(app, {
      // Same as the local server: `?a=x,y` stays the string "x,y".
      parseCommaSeparatedQueryParams: false,
      // Requests are small JSON; the photos never pass through the API.
      decorateRequest: false,
    });
    await app.ready();
    return handler as unknown as ApiHandler;
  };

  return async (event, context) => {
    proxy ??= init().catch((err: unknown) => {
      // A failed cold start must not poison every later invocation.
      proxy = undefined;
      throw err;
    });
    return (await proxy)(event, context);
  };
}
