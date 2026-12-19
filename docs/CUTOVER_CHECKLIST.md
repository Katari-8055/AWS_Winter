# Cut-over checklist (Phase 9): live AWS

Stack `winterrelief`, region **ap-southeast-2** (the project account's SCP allows only this
region), account `607118685967`. Frontend: Amplify, `https://aws-winter-eqfum9.amplify.app`.
API: `https://k2sppiflbb.execute-api.ap-southeast-2.amazonaws.com`. Everything in the table
is sample data. Run on 2026-12-19.

**PASS** = checked on the live stack, with the evidence named. **FAIL** = checked, did not
meet the requirement (what was done about it is in the row). **NOT RUN** = not checked, and
why. **OPEN (owner)** = a console or inbox step only the owner can do or see.

## Summary

| # | Item | Result |
| - | ---- | ------ |
| 1 | Env files from stack outputs, gitignored | PASS |
| 2 | Seed: 5 Cognito users, groups, `custom:orgId`, sample rows; refuses over claims | PASS |
| 3 | S3 client regional, no 307, no checksum params | PASS |
| 4 | Live smoke: full flow + 401/403/404 + demo-login absent | PASS (30/30), after fix P9-1 |
| 5a | Proof Lab path (a): 20 parallel `POST /claims` through API Gateway | FAIL 4/5 runs (Lambda throttling, quota 10); never a double-booking |
| 5b | Proof Lab path (b): `POST /admin/lab/burst` | PASS 5/5 |
| 6 | Scheduled Lambdas invoked, logs read, no AccessDenied | PASS |
| 7 | EMF metrics in `WinterRelief`, dashboard widgets match | PASS, no template change |
| 8 | `RUN_AWS_TESTS=1` contract tests (Db, Storage), cleanup | PASS (36/36) |
| 9a | Bucket not public | PASS |
| 9b | S3 and API CORS list only CorsOrigin | PASS |
| 9c | Claim expiry fires with a short TTL | PASS |
| 9d | SNS email for a shortage | PASS on AWS (published = delivered, 0 failed); inbox OPEN (owner) |
| 10a | Amplify build | PASS (after the Phase 9.1 EMFILE fix) |
| 10b | Amplify uses the repo's `amplify.yml` | FAIL: console build spec used; OPEN (owner) |
| 10c | SPA rewrite (deep links) | FAIL: `/proof-lab`, `/login` = 404; OPEN (owner) |
| 10d | CorsOrigin = Amplify URL; preflight + proof upload from it | PASS (30/30 from the Amplify origin) |
| 10e | Click-through in a real browser on the Amplify URL | NOT RUN |
| 11 | `npm run verify` | PASS |

## Details

### 1. Env files: PASS
- `npm run outputs:env` (DescribeStacks only) wrote `.env.aws` and `frontend/.env.production`.
  Region came from `samconfig.toml` (P9-2: no hardcoded region any more).
- `git check-ignore`: `.gitignore:24 .env.aws`, `.gitignore:23 frontend/.env.production`.
  `samconfig.toml` is now ignored too; `samconfig.toml.example` holds placeholders.
- `DEMO_PASSWORD` was missing at first (no `.env.aws` existed); the owner set it, checked by
  length and character classes only, never printed. Re-run copied it into
  `frontend/.env.production` (equal, checked without printing).
- Final run with `--cors-origin https://aws-winter-eqfum9.amplify.app`.

### 2. Seed: PASS
- `npm run seed:aws`: `wrote 49 rows to winterrelief-Table-N2THFGGMKCE2 (all sample data)`,
  `created demo-volunteer, demo-shelter, demo-centre, demo-admin, lab-runner`.
- Cognito (read-only): pool holds exactly 5 users, all `CONFIRMED`, enabled, one group each:

  | User | Group | custom:orgId |
  | ---- | ----- | ------------ |
  | demo-volunteer | volunteer | - |
  | demo-shelter | shelter | shelter-a |
  | demo-centre | centre | centre-north |
  | demo-admin | admin | - |
  | lab-runner | volunteer | - |
- Table (read-only scan of keys): 49 rows = ORG/PROFILE 8, ORG/STOCK 9, ORG/LEDGER 9,
  REQ/META 5, USER/PROFILE 6, AREA/WEATHER 6, CATALOG/ITEM 4, STATS 1, ACTIVITY 1; 5 `lab=true`.
- Re-run after the first smoke claim: `REFUSED: ... already holds claims`, **exit 2**; rows 57
  before and after; Cognito `UserLastModifiedDate` unchanged.

### 3. S3 client: PASS
- `createS3Client({ region })` from config, checksums `WHEN_REQUIRED`.
- Live presigned PUT: host `winterrelief-proofbucket-ol4wgwzl78sj.s3.ap-southeast-2.amazonaws.com`,
  `X-Amz-SignedHeaders=content-type;host`, no `x-amz-checksum*` / `x-amz-sdk-checksum*`;
  `PUT` with `redirect: manual` answered **200** (no 307); another content type **403**.

### 4. Live smoke (`scripts/smoke-aws.ts`): PASS
- Run 1: 29/30. **FAIL `API preflight` = 401** (P9-1: `ANY /{proxy+}` carries the JWT
  authorizer, ANY matches OPTIONS). Fixed with an unauthenticated `OPTIONS /{proxy+}` route.
- Run 2 (after redeploy): 30/30. Run 3 (from the Amplify origin): 30/30.
- Covered: Cognito sign-in ×5; no token / garbage / tampered token = 401; wrong role
  (shelter `POST /claims`) = 403; another org's stock = 404; another volunteer's claim
  (transition and upload URL) = 404; `POST /auth/demo-login` = 404 with a valid token (401
  without, from the authorizer); request > claim (replay = 200, not re-applied) > PICKED_UP >
  IN_TRANSIT > DELIVERED refused without photo (422 `PROOF_REQUIRED`) > real S3 PUT >
  DELIVERED (200) > shelter downloads identical bytes > CONFIRMED (request Completed).
- "Photo missing although the upload succeeded" did not happen: no IAM/S3 problem.

### 5. Proof Lab (`scripts/proof-lab-aws.ts --runs 5`, lab reset before each run)
**(a) 20 parallel POST /claims through API Gateway: FAIL 4 of 5 runs**

| Run | 201 | 409 | other | Stock after | Remaining | conflictsPrevented |
| --- | --- | --- | ----- | ----------- | --------- | ------------------ |
| 1 | 1 | 10 | 503 ×9 | 0 / 10 | 10/20 | +10 |
| 2 | 1 | 19 | 0 | 0 / 10 | 10/20 | +19 |
| 3 | 1 | 9 | 503 ×10 | 0 / 10 | 10/20 | +9 |
| 4 | 1 | 10 | 503 ×9 | 0 / 10 | 10/20 | +10 |
| 5 | 1 | 9 | 503 ×10 | 0 / 10 | 10/20 | +9 |

- Cause: account Lambda concurrency quota **10** (`get-account-settings`). The 38 × 503 equal
  CloudWatch `AWS/Lambda Throttles` for `winterrelief-api` (9 + 29) and API Gateway `5xx`
  (38); peak `ConcurrentExecutions` 10. Refused before the claim code ran: exactly one 201
  every run, stock and remaining always consistent. No retry was added to hide it.
- Mitigation: the Proof Lab page defaults to path (b) on AWS (P9-4). Optional: Service
  Quotas increase (DEPLOY_STEPS).

**(b) `POST /admin/lab/burst`: PASS 5 of 5**: every run `success=1 conflict=19 other=0`,
stock 0 / 10, remaining 10/20, conflictsPrevented +19, in-Lambda 1157–1663 ms.

Total conflictsPrevented change: **+152** (57 + 95); `GET /stats` = 152. Reset before the
video: Admin > Reset demo data (AllowDemoReset=true) or `npm run reset:aws -- --yes`.

### 6. Scheduled Lambdas: PASS
`aws lambda invoke` (owner-approved), all StatusCode 200, no FunctionError:
- `expire-claims` `{"examined":0,"changed":0}`; `update-weather`
  `{"examined":4,"changed":4,"details":{"mode":"live"}}`; `check-shortages`
  `{"examined":1,"changed":1}`.
- Logs: `job finished` lines present; **0** AccessDenied / ERROR / timeout / warn lines in all
  three. No per-function IAM action is missing.
- EventBridge Scheduler verified running: expire-claims every minute; check-shortages at
  :06:44, :21:44, … without a gap since 07:06 UTC.

### 7. EMF metrics and dashboard: PASS
- `list-metrics --namespace WinterRelief`: ClaimSuccess, ClaimConflict, ClaimRetries,
  ClaimsExpired, ClaimReplay, ShortagesAlerted, AreasWeatherUpdated, all **0 dimensions**.
- Dashboard widget plots the same names with no dimensions; Lambda (`FunctionName`), API
  Gateway (`ApiId`) and DynamoDB (`TableName`) widgets match the live resource names.
- Sums agree with what was run: ClaimConflict 152 (= conflictsPrevented), ClaimSuccess 13
  (10 lab winners + 2 smoke + 1 expiry test), ClaimsExpired 2, ClaimRetries 110.

### 8. Contract tests: PASS
`RUN_AWS_TESTS=1 AWS_REGION=ap-southeast-2 AWS_TEST_BUCKET=winterrelief-proofbucket-ol4wgwzl78sj`:
`storage-aws` 16/16, `db-aws` 20/20 (36/36, exit 0). Cleanup checked read-only: 0
`winterrelief-contract-*` tables; 0 objects matching `proofs/c<digits>/`.

### 9. Security and jobs
- **9a Bucket not public: PASS.** Block Public Access all 4 true; `IsPublic: false`;
  `BucketOwnerEnforced`; unsigned GET of a real key 403, unsigned LIST 403.
- **9b CORS: PASS.** API `AllowOrigins` and bucket `AllowedOrigins` = only
  `https://aws-winter-eqfum9.amplify.app`; every Lambda `CORS_ORIGIN` the same. Preflight
  from it 204 with allow-origin; from `http://localhost:5173` and `https://evil.example` no
  allow-origin (API) / 403 (S3).
- **9c Expiry: PASS.** Test deploy `ClaimTtlSeconds=120`: claim `966818d4…` at 11:59:11 UTC
  (`expiresAt 12:01:10`); scheduled expire-claims at 12:01:44 `changed:1`; claim EXPIRED;
  centre-north SOCKS 96/0 > 95/1 > 96/0; ledger rows CLAIMED (−1/+1) and EXPIRY (+1/−1).
- **9d Shortage email: PASS on AWS, inbox OPEN (owner).** Test deploy
  `ShortageWaitMinutes=2`, CRITICAL 5 × JACKET-L sample request: the scheduled check at
  12:06:45 UTC `alerted 2 people`; SNS published 2 / delivered 2 / failed 0 (17:36 IST); the
  expiry email 1 / 1 at 17:31 IST. The manual invoke afterwards `changed:0` (alert once).
  Two identical emails per shortage = P9-5, accepted. Values back to 900 / 60 (checked).

### 10. Amplify
- **10a Build: PASS** after Phase 9.1 (EMFILE, PROGRESS.md): 1807 modules, 20 woff2 font files.
- **10b `amplify.yml` used: FAIL, OPEN (owner).** The log runs `npm install` / `npm run build`,
  none of the file's commands; the build passes regardless. Console steps: DEPLOY_STEPS §6.
  Proof when fixed: the log starts with `amplify.yml (repo) in use`.
- **10c SPA rewrite: FAIL, OPEN (owner).** `/proof-lab` and `/login` answer 404 (read-only
  fetch after the deploy). Add the rewrite in DEPLOY_STEPS §6 step 6.
- **10d CORS cut-over: PASS.** Owner ran `sam deploy ... CorsOrigin=https://aws-winter-eqfum9.amplify.app
  ClaimTtlSeconds=900 ShortageWaitMinutes=60 AllowDemoReset=true WeatherMode=live AlertEmail=... --save-params`:
  UPDATE_COMPLETE, nothing replaced. Smoke from that origin 30/30 (API preflight 204 +
  allow-origin; S3 preflight 200 + allow-origin; proof PUT 200 + allow-origin).
  Bundle checked: API URL, pool id, client id present; no `localhost:3000`; server-side
  Proof Lab burst and its label present.
- **10e Browser click-through: NOT RUN.** No browser was driven against the Amplify URL; do
  DEPLOY_STEPS §8 once the rewrite is in.

### 11. Verify: PASS
`npm run verify` exit 0: backend 53 files passed, 2 skipped / 590 passed, 4 skipped;
frontend 18 / 147 passed.

## Before recording the video
1. Add the SPA rewrite (10c) and re-check a deep link.
2. Reset the demo data (5): `conflictsPrevented` and `itemsDelivered` back to 0, smoke and
   test requests gone, Cognito users kept.
3. Optional: fix 10b so the build follows `amplify.yml` (Node 22, `npm ci`).
4. Use the Proof Lab's default (server) path; the browser path is honest about 503s.
