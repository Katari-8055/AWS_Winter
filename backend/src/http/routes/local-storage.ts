/**
 * The local stand-in for S3: PUT and GET on a signed URL, no auth header.
 *
 * These routes are deliberately UNAUTHENTICATED. The signature IS the
 * authorisation, exactly as with an S3 presigned URL, which is what lets the
 * browser upload straight to storage. Only mounted when a file server is wired
 * in, so the AWS build never exposes them.
 *
 * The interface below is declared here rather than imported from the adapter:
 * TypeScript is structural, so the local adapter satisfies it without the HTTP
 * layer depending on adapters/local.
 */

import type { FastifyInstance } from 'fastify';
import { MAX_PROOF_BYTES } from '../../core/proof.js';

export const LOCAL_STORAGE_PREFIX = '/local-storage';

export type SignatureFailure = 'BAD_KEY' | 'EXPIRED' | 'BAD_SIGNATURE' | 'CONTENT_TYPE_MISMATCH';
export type WriteFailure = 'TOO_LARGE' | 'EMPTY' | 'NOT_AN_IMAGE';

export interface SignedFileServer {
  verify(
    method: 'PUT' | 'GET',
    key: string,
    query: { expires?: string; signature?: string; contentType?: string },
    actualContentType?: string,
  ): SignatureFailure | undefined;
  write(key: string, body: Buffer, contentType: string): Promise<WriteFailure | undefined>;
  read(key: string): Promise<{ body: Buffer; contentType: string } | undefined>;
}

/** Headroom over the 5 MB rule, so an oversized file gets our 422 and not Fastify's 413. */
const BODY_LIMIT = MAX_PROOF_BYTES + 3 * 1024 * 1024;

const SIGNATURE_STATUS: Record<SignatureFailure, number> = {
  BAD_KEY: 400,
  EXPIRED: 403,
  BAD_SIGNATURE: 403,
  CONTENT_TYPE_MISMATCH: 400,
};

const SIGNATURE_MESSAGE: Record<SignatureFailure, string> = {
  BAD_KEY: 'That is not a valid storage key.',
  EXPIRED: 'This upload link has expired. Ask for a new one.',
  BAD_SIGNATURE: 'This link is not valid.',
  CONTENT_TYPE_MISMATCH: 'The file type does not match the one this link was issued for.',
};

const WRITE_MESSAGE: Record<WriteFailure, string> = {
  TOO_LARGE: `That photo is larger than ${Math.floor(MAX_PROOF_BYTES / (1024 * 1024))} MB.`,
  EMPTY: 'That file is empty.',
  NOT_AN_IMAGE: 'That file is not a JPEG or PNG image.',
};

interface Query {
  expires?: string;
  signature?: string;
  contentType?: string;
}

export async function localStorageRoutes(
  app: FastifyInstance,
  opts: { files: SignedFileServer },
): Promise<void> {
  // Scoped to this plugin: the rest of the API still only speaks JSON.
  const asBuffer = (
    _req: unknown,
    payload: NodeJS.ReadableStream,
    done: (err: Error | null, body?: Buffer) => void,
  ): void => {
    const chunks: Buffer[] = [];
    payload.on('data', (chunk: Buffer) => chunks.push(chunk));
    payload.on('end', () => done(null, Buffer.concat(chunks)));
    payload.on('error', (err: Error) => done(err));
  };

  app.addContentTypeParser('image/jpeg', { bodyLimit: BODY_LIMIT }, asBuffer);
  app.addContentTypeParser('image/png', { bodyLimit: BODY_LIMIT }, asBuffer);
  app.addContentTypeParser('application/octet-stream', { bodyLimit: BODY_LIMIT }, asBuffer);

  app.put<{ Params: { '*': string }; Querystring: Query }>(
    `${LOCAL_STORAGE_PREFIX}/*`,
    { bodyLimit: BODY_LIMIT },
    async (request, reply) => {
      const key = request.params['*'];
      const declared = request.query.contentType ?? '';
      const headerType = (request.headers['content-type'] ?? '').split(';')[0]?.trim();

      const failure = opts.files.verify('PUT', key, request.query, headerType);
      if (failure) {
        return reply
          .code(SIGNATURE_STATUS[failure])
          .send({ error: failure, message: SIGNATURE_MESSAGE[failure] });
      }

      const body = request.body;
      if (!Buffer.isBuffer(body)) {
        return reply
          .code(400)
          .send({ error: 'INVALID_BODY', message: 'Upload the file as raw bytes.' });
      }

      const writeFailure = await opts.files.write(key, body, declared);
      if (writeFailure) {
        // 422: the link was fine, the file is not.
        return reply.code(422).send({ error: writeFailure, message: WRITE_MESSAGE[writeFailure] });
      }

      return reply.code(200).send({ ok: true, key, size: body.length });
    },
  );

  app.get<{ Params: { '*': string }; Querystring: Query }>(
    `${LOCAL_STORAGE_PREFIX}/*`,
    async (request, reply) => {
      const key = request.params['*'];

      const failure = opts.files.verify('GET', key, request.query);
      if (failure) {
        return reply
          .code(SIGNATURE_STATUS[failure])
          .send({ error: failure, message: SIGNATURE_MESSAGE[failure] });
      }

      const object = await opts.files.read(key);
      if (!object) {
        return reply.code(404).send({ error: 'NOT_FOUND', message: 'No such file.' });
      }

      return reply
        .code(200)
        .header('content-type', object.contentType)
        .header('cache-control', 'private, max-age=60')
        .send(object.body);
    },
  );
}
