/**
 * Tokens shaped exactly like Cognito's, signed with a key pair only this test holds.
 *
 * The real `aws-jwt-verify` verifier is used against them; the only thing a test
 * changes is where the JWKS comes from (`cacheJwks` instead of an HTTPS fetch),
 * so issuer, audience, token_use, expiry and signature are all checked for real.
 */

import { SignJWT, exportJWK, generateKeyPair, type JWK } from 'jose';
import { makeCognitoAuth, type CognitoAuth } from '../src/adapters/aws/cognito-auth.js';

export const TEST_POOL_ID = 'ap-south-1_AbCdEf123';
export const TEST_CLIENT_ID = '1example23456789abcdefghij';
export const TEST_ISSUER = `https://cognito-idp.ap-south-1.amazonaws.com/${TEST_POOL_ID}`;
const KID = 'test-key-1';

export interface CognitoClaims {
  sub: string;
  groups?: string[];
  orgId?: string;
  /** Cognito puts these in the ID token once the user has an email. */
  email?: string;
  emailVerified?: boolean;
  tokenUse?: 'id' | 'access';
  audience?: string;
  issuer?: string;
  /** Seconds from now; negative for an expired token. */
  expiresInSeconds?: number;
}

export interface CognitoTestKit {
  auth: CognitoAuth;
  jwks: { keys: JWK[] };
  mint: (claims: CognitoClaims) => Promise<string>;
}

export async function makeCognitoTestKit(): Promise<CognitoTestKit> {
  const { publicKey, privateKey } = await generateKeyPair('RS256', { extractable: true });
  const jwk = { ...(await exportJWK(publicKey)), kid: KID, alg: 'RS256', use: 'sig' };
  const jwks = { keys: [jwk] };

  const auth = makeCognitoAuth({
    userPoolId: TEST_POOL_ID,
    clientId: TEST_CLIENT_ID,
    jwks,
  });

  const mint = async (c: CognitoClaims): Promise<string> => {
    const now = Math.floor(Date.now() / 1000);
    const tokenUse = c.tokenUse ?? 'id';
    const payload: Record<string, unknown> = {
      token_use: tokenUse,
      auth_time: now,
      'cognito:username': `user-${c.sub.slice(0, 8)}`,
      ...(c.groups ? { 'cognito:groups': c.groups } : {}),
      ...(c.orgId ? { 'custom:orgId': c.orgId } : {}),
      ...(c.email ? { email: c.email, email_verified: c.emailVerified ?? true } : {}),
    };
    // An access token carries client_id instead of aud, as Cognito's does.
    if (tokenUse === 'access') payload.client_id = c.audience ?? TEST_CLIENT_ID;

    let jwt = new SignJWT(payload)
      .setProtectedHeader({ alg: 'RS256', kid: KID })
      .setSubject(c.sub)
      .setIssuer(c.issuer ?? TEST_ISSUER)
      .setIssuedAt(now - 5)
      .setExpirationTime(now + (c.expiresInSeconds ?? 3600));
    if (tokenUse === 'id') jwt = jwt.setAudience(c.audience ?? TEST_CLIENT_ID);
    return jwt.sign(privateKey);
  };

  return { auth, jwks, mint };
}
