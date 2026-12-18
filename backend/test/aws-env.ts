/** A complete, valid APP_ENV=aws environment. Tests remove or change one key at a time. */
export const AWS_ENV = {
  APP_ENV: 'aws',
  AWS_REGION: 'ap-south-1',
  STORAGE_SIGNING_SECRET: 'a-real-secret-from-secrets-manager',
  CORS_ORIGIN: 'https://main.d1abcdef.amplifyapp.com',
  COGNITO_USER_POOL_ID: 'ap-south-1_AbCdEf123',
  COGNITO_CLIENT_ID: '1example23456789abcdefghij',
  PROOF_BUCKET: 'winterrelief-proofs-123456789012',
  ALERT_TOPIC_ARN: 'arn:aws:sns:ap-south-1:123456789012:winterrelief-alerts',
} as NodeJS.ProcessEnv;
