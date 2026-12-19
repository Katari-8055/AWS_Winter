/**
 * Shared by the scripts that talk to the DEPLOYED API (Phase 9):
 * Cognito sign-in (USER_PASSWORD_AUTH, the SPA client has no secret) and a
 * small fetch wrapper. Never prints a token or a password.
 */

import {
  InitiateAuthCommand,
  type CognitoIdentityProviderClient,
} from '@aws-sdk/client-cognito-identity-provider';

export interface LiveResponse {
  status: number;
  text: string;
  headers: Headers;
  ms: number;
}

export async function idToken(
  cognito: CognitoIdentityProviderClient,
  clientId: string,
  username: string,
  password: string,
): Promise<string> {
  const res = await cognito.send(
    new InitiateAuthCommand({
      ClientId: clientId,
      AuthFlow: 'USER_PASSWORD_AUTH',
      AuthParameters: { USERNAME: username, PASSWORD: password },
    }),
  );
  const token = res.AuthenticationResult?.IdToken;
  if (!token) throw new Error(`No ID token for ${username} (challenge: ${res.ChallengeName ?? 'none'})`);
  return token;
}

/** One HTTP call. `token` undefined = no Authorization header at all. */
export async function call(
  api: string,
  token: string | undefined,
  method: string,
  path: string,
  body?: unknown,
  extraHeaders: Record<string, string> = {},
): Promise<LiveResponse> {
  const started = performance.now();
  const res = await fetch(`${api}${path}`, {
    method,
    headers: {
      ...(token !== undefined ? { authorization: `Bearer ${token}` } : {}),
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...extraHeaders,
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const text = await res.text();
  return { status: res.status, text, headers: res.headers, ms: Math.round(performance.now() - started) };
}

/** `{201: 1, 409: 19}` -> "201=1 409=19", sorted by status. */
export function formatTally(statuses: number[]): string {
  const tally = new Map<number, number>();
  for (const s of statuses) tally.set(s, (tally.get(s) ?? 0) + 1);
  return [...tally.entries()]
    .sort(([a], [b]) => a - b)
    .map(([s, n]) => `${s}=${n}`)
    .join(' ');
}

/**
 * Query parameters of a presigned URL that must NOT be there (P8-6): a
 * checksum computed by the signer over an empty body would make S3 refuse
 * the browser's real upload.
 */
export function checksumParams(url: string): string[] {
  return [...new URL(url).searchParams.keys()].filter((k) =>
    /^x-amz-(checksum|sdk-checksum)/i.test(k),
  );
}

/**
 * A JPEG S3 and core will accept: the FF D8 FF magic (what head() sniffs),
 * padded to `size` bytes. Labelled sample data in the key by the API.
 */
export function sampleJpeg(size = 2048): Buffer {
  const body = Buffer.alloc(Math.max(size, 3), 0x20);
  body[0] = 0xff;
  body[1] = 0xd8;
  body[2] = 0xff;
  return body;
}
