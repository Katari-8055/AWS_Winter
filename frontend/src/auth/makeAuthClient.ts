/**
 * Picks the AuthClient for this build (AGENTS.md rule 6):
 *
 *   VITE_AUTH_MODE=local    (default) POST /auth/demo-login, APP_ENV=local API only
 *   VITE_AUTH_MODE=cognito  the Cognito user pool, for the deployed API
 */

import {
  CognitoAuth,
  createNamespacedStorage,
  sessionStorageAdapter,
  type StorageAdapter,
} from 'amazon-cognito-identity-js';
import type { AuthClient } from './AuthClient.js';
import { CognitoAuthClient } from './CognitoAuthClient.js';
import { LocalAuthClient } from './LocalAuthClient.js';

/** A store only this object can see: the lab session never touches the user's. */
function privateMemoryStorage(): StorageAdapter {
  const map = new Map<string, string>();
  return {
    getItem: async (k) => map.get(k) ?? null,
    setItem: async (k, v) => {
      map.set(k, v);
    },
    removeItem: async (k) => {
      map.delete(k);
    },
  };
}

export function makeAuthClient(env: ImportMetaEnv = import.meta.env): AuthClient {
  if (env.VITE_AUTH_MODE !== 'cognito') return new LocalAuthClient();

  const userPoolId = env.VITE_COGNITO_USER_POOL_ID;
  const clientId = env.VITE_COGNITO_CLIENT_ID;
  if (!userPoolId || !clientId) {
    throw new Error(
      'VITE_AUTH_MODE=cognito needs VITE_COGNITO_USER_POOL_ID and VITE_COGNITO_CLIENT_ID (see frontend/.env.example).',
    );
  }
  const config = {
    userPoolId,
    clientId,
    ...(env.VITE_AWS_REGION ? { region: env.VITE_AWS_REGION } : {}),
    tokenRefreshThreshold: 300,
  };

  return new CognitoAuthClient({
    auth: new CognitoAuth({
      ...config,
      tokenStorage: createNamespacedStorage(sessionStorageAdapter, 'winterrelief'),
    }),
    labAuth: () => new CognitoAuth({ ...config, tokenStorage: privateMemoryStorage() }),
    demoPassword: env.VITE_DEMO_PASSWORD,
  });
}
