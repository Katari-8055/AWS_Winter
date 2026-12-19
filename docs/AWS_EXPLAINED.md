# AWS, explained simply

Every resource in `template.yaml`, in plain words: **what** it is, **why** WinterRelief
needs it, and **what breaks** without it. The app is the same Fastify app as
`npm run dev`. Only the adapters change: `src/composition.ts` picks them by `APP_ENV`.

```
Browser (Amplify)  ──HTTPS──▶  HTTP API ──▶ API Lambda (Fastify) ──▶ DynamoDB table
     │  sign-in                 │ JWT check        │   │   │
     ▼                          │                  │   │   └──▶ SNS topic ──▶ email
  Cognito user pool ◀───────────┘                  │   └──────▶ S3 proof bucket
     ▲                                             ▼
     └─ demo users (seed-aws)        CloudWatch logs, EMF metrics, dashboard, alarm
EventBridge Scheduler ──▶ expiry / weather / shortage Lambdas ──▶ same table
```

## Data

### DynamoDB table (`Table`)
- **What:** one table with keys `PK`/`SK`, four indexes (GSI1 to GSI4, every attribute
  copied), on-demand billing, point-in-time recovery, and a `ttl` attribute. Encrypted at
  rest by DynamoDB's default (AWS-owned key); the template sets nothing for it.
- **Why:** it holds everything: orgs, stock, requests, claims, the ledger,
  notifications and the weather override. A claim is ONE `TransactWriteItems` with
  conditions (AGENTS.md rule 3). That transaction is what makes double-booking impossible.
- **On-demand:** you pay per request and there is nothing to size. A quiet demo costs cents.
- **PITR:** any second of the last 35 days can be restored to a new table if a reset
  goes wrong.
- **`ttl`:** DynamoDB deletes old activity rows and expired weather overrides by itself,
  usually within a few days. The app never trusts `ttl` for correctness: it checks
  expiry in code.
- **DeletionPolicy Delete:** `sam delete` removes the table. This is a hackathon stack
  with sample data only.
- **Without it:** nothing works. There is no other store.

## Files

### S3 proof bucket (`ProofBucket` + `ProofBucketPolicy`)
- **What:** a private bucket for delivery proof photos, under `proofs/<claimId>/`.
- **Why:** a volunteer uploads straight from the phone to S3 with a **presigned PUT**
  (a URL valid for 5 minutes, for one key and one content type). The photo never passes
  through Lambda, so there are no 6 MB payload limits and no Lambda time spent on it.
- **Public access blocked, owner-enforced, AES-256:** nobody reaches a photo without a
  signed URL.
- **TLS-only policy:** plain-HTTP requests are refused.
- **CORS limited to `CorsOrigin`:** only the Amplify site can PUT or GET from a browser.
- **Lifecycle, 30 days:** photos and unfinished multipart uploads are deleted after a
  month. Proofs are evidence for a demo, not an archive.
- **The 5 MB, JPEG/PNG rule (pre-flight S7):** a presigned PUT cannot cap the size. So
  at the **DELIVERED** transition the API asks S3 for the size (HeadObject) and reads the
  first 8 bytes (a ranged GET) to check the JPEG/PNG signature. A 6 MB file, an empty
  file, or a "photo" that is really a script is refused there, and the claim stays
  IN_TRANSIT.
- **Without it:** a volunteer cannot finish a delivery: DELIVERED needs a proof.

## Sign-in

### Cognito user pool, app client, 4 groups
- **What:** the user directory. Groups `volunteer`, `shelter`, `centre` and `admin` are
  the roles. A custom attribute `orgId` says which centre or shelter a user belongs to.
- **Why:** the API trusts only a verified token. It reads `sub` (user id),
  `cognito:groups` (role: exactly one, or 403) and `custom:orgId`. These come from the
  token, never from the request body (AGENTS.md rule 11).
- **Self-sign-up is off:** only `npm run seed:aws` creates users. Those are 4 demo
  accounts plus `lab-runner`, all labelled sample data.
- **`orgId` is not user-writable:** the app client may read it but not change it. A
  shelter user cannot move themselves into another shelter.
- **App client without a secret:** a browser cannot keep a secret. The client allows
  SRP and USER_PASSWORD_AUTH sign-in plus refresh. Access and ID tokens last 1 hour,
  refresh tokens 30 days. The frontend refreshes 5 minutes before expiry.
- **Password policy:** 12+ characters with upper case, lower case and a digit.
- **Without it:** nobody can sign in. The API refuses to start on AWS without a
  Cognito verifier, and it never falls back to the demo tokens (pre-flight B1).

### The demo password (`VITE_DEMO_PASSWORD`)
The "Try as ..." buttons sign in to the seeded demo users, so the password is compiled
into the public frontend bundle **on purpose**. Anyone can sign in as the demo accounts,
which hold sample data only. **It is a throwaway: never reuse it for anything else.**

## API

### HTTP API (`HttpApi`)
- **What:** API Gateway's lightweight HTTP API in front of the API Lambda.
- **Why:**
  - **JWT authorizer:** API Gateway rejects a missing, expired or foreign-pool token
    before Lambda runs, so you don't pay for junk traffic. The app then verifies the
    token again and reads the groups. That is defence in depth: the app stays safe even
    if a route is ever wired without the authorizer.
  - **`/health` is public:** a quick "is it up?" check.
  - **CORS from `CorsOrigin`:** only the Amplify site's JavaScript may call the API.
  - **Throttle, burst 100 / rate 50:** a runaway script gets 429 instead of a surprise bill.
- **Note:** API Gateway's own 401 body differs from the app's 401 body. The status is the
  same, and the frontend only looks at the status.
- **Without it:** the Lambda has no URL.

### API Lambda (`ApiFunction`)
- **What:** Node 22 on arm64 (Graviton is cheaper for the same work), 512 MB, 25 s
  timeout. It is bundled by esbuild into one file, so no `node_modules` is uploaded.
- **Why:** it runs the **same** Fastify app, routes and core as local, wrapped by
  `@fastify/aws-lambda`. The app is built once per warm instance and reused.
- **Without it:** no API.

## Jobs

### Three scheduled Lambdas + EventBridge Scheduler
| Function | Schedule | Calls (same core code as local cron) |
| --- | --- | --- |
| `ExpireClaimsFunction` | every 1 minute | `expireClaims`: CLAIMED past its TTL → EXPIRED, stock returned |
| `UpdateWeatherFunction` | every 30 minutes | `updateWeather`: Open-Meteo (or mock) → area cold boost |
| `CheckShortagesFunction` | every 15 minutes | `checkShortages`: alerts admins about uncovered CRITICAL/HIGH requests |

- **Timeout 60 s.** **No reserved concurrency:** a new account may have a total limit of
  10, and AWS keeps 10 unreserved, so any reservation fails the deploy.
- **Overlapping runs are safe:** every expiry is a conditional transaction pinned to the
  claim's status and quantity. A second runner's write for the same claim is refused,
  never applied twice.
- **Without them:** abandoned claims hold stock forever, the cold factor never changes,
  and nobody hears about shortages.

### Weather override (pre-flight S6)
- **What:** an admin can force an area's temperature (`POST /admin/weather/override`).
- **How:** it is stored as a row `WXOVR#<area>` in DynamoDB for 2 hours, so every Lambda
  instance sees it.
- **Why not memory:** on Lambda, process memory exists in one warm instance only. The
  override would apply randomly.
- **`WeatherMode`:** a parameter, default `live`.

## Alerts

### SNS topic + email subscription (`AlertTopic`)
- **What:** a topic that emails `AlertEmail`.
- **Why:** SHORTAGE and CLAIM_EXPIRED notifications are always written in-app first.
  The same two kinds are then also published here, as event-driven alerts; the app
  still polls every 5 seconds for in-app ones. The API error alarm also uses it.
- **A failed publish:** it is logged and ignored. The in-app row already exists.
- **Confirmation:** AWS emails a confirmation link first. Click it, or nothing arrives.
- **Without it:** alerts are in-app only.

## Secrets

### `StorageSigningSecret` (Secrets Manager)
- **What:** a random 48-character value, generated by CloudFormation, never in the repo.
- **Why:** config keeps the pre-flight rule that `STORAGE_SIGNING_SECRET` must be a real
  secret when `APP_ENV=aws`. S3 doesn't use it (S3 URLs are signed with the role), but
  generating it is simpler than weakening the rule.
- **Cost:** about USD 0.40 a month.
- **Visibility:** CloudFormation resolves it into the API Lambda's environment, so anyone
  with console access to that function can read it. It protects nothing on AWS.

## Observability

### Log groups (14 days)
One per function, created by the template, so retention is set and `sam delete`
removes them.

### EMF metrics (namespace `WinterRelief`)
- **How:** the app prints one JSON line per metric in CloudWatch Embedded Metric Format.
  CloudWatch turns those lines into metrics with no extra API calls and no extra IAM.
- **Metrics:**
  - `ClaimSuccess`: claim won.
  - `ClaimConflict`: lost race, 409.
  - `ClaimRetries`: DynamoDB transaction conflict, retried.
  - `ClaimsExpired`: shown as "Expired claims".

### Dashboard (`Dashboard`, output `DashboardUrl`)
- **Panels:**
  - claims won vs lost, with retries and expiries;
  - Lambda errors;
  - API 4xx/5xx and request count;
  - latency (p50, p90, p99);
  - DynamoDB throttles.
- **Proof Lab:** during a Proof Lab run you should see 1 ClaimSuccess and 19
  ClaimConflict.

### Alarm (`ApiErrorsAlarm`)
- **What:** emails the topic when the API Lambda reports errors (unhandled crashes, not
  4xx answers).

## IAM: least privilege, per function

| Function | DynamoDB | S3 | SNS |
| --- | --- | --- | --- |
| API | Get, BatchGet, Query, Put, Update, Delete, ConditionCheck on the table and its indexes. **Scan and BatchWrite only if `AllowDemoReset=true`.** | Put/Get on `proofs/*`; ListBucket limited to prefix `proofs/` | Publish |
| Expire claims | Get, BatchGet, Query, Put, Update, ConditionCheck | none | Publish |
| Weather | Get, Query, Put | none | none |
| Shortages | Get, BatchGet, Query, Put, Update | none | Publish |

- **Proof Lab works with `AllowDemoReset=false`:** the lab reset (`POST /lab/reset`) and
  the server-side burst (`POST /admin/lab/burst`) use only GetItem, Query and
  TransactWriteItems.
- **Full reset:** only the whole-table wipe (`POST /admin/reset-demo`) needs Scan and
  BatchWrite, so only with `AllowDemoReset=true` (meant for the judged demo stack). It
  reads the demo users' ids first and reseeds with them, so the Cognito demo accounts
  keep working. `npm run reset:aws -- --yes` does the same from your laptop.
- **Missing photo:** the API role has `s3:ListBucket` on the `proofs/` prefix, so S3 can
  answer 404 for a missing photo. HeadObject carries no prefix, so S3 may still answer
  403; the adapter treats 403 and 404 alike as "no photo".

## Outputs
`ApiUrl`, `UserPoolId`, `UserPoolClientId`, `BucketName`, `TableName`, `AlertTopicArn`,
`DashboardUrl` and `Region`. `npm run outputs:env` turns them into `.env.aws` and
`frontend/.env.production`. Both files are gitignored.
