/// <reference types="vite/client" />

/** Every VITE_* variable the app reads. All are public: they end up in the bundle. */
interface ImportMetaEnv {
  readonly VITE_API_URL?: string;
  /** local (default) or cognito. */
  readonly VITE_AUTH_MODE?: 'local' | 'cognito';
  readonly VITE_AWS_REGION?: string;
  readonly VITE_COGNITO_USER_POOL_ID?: string;
  readonly VITE_COGNITO_CLIENT_ID?: string;
  /** Throwaway demo password for the seeded demo users. Public by design; never reuse it. */
  readonly VITE_DEMO_PASSWORD?: string;
}
