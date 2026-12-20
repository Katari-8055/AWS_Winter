# PROGRESS

## Phase 0 — project skeleton (done)

**Built**

- npm-workspaces monorepo: `backend`, `frontend`, `scripts`.
- Backend: TypeScript strict (`noUncheckedIndexedAccess`, `verbatimModuleSyntax`), Fastify 5,
  Vitest 3, zod, `@aws-sdk/client-dynamodb` + `lib-dynamodb`, ulid.
  Folders exactly per AGENTS.md: `core`, `ports`, `adapters/local`, `adapters/aws` (empty), `http`, `config.ts`.
- `GET /health` → `{ ok: true, env, time }`. Takes no database dependency; the test proves it
  by injecting a `Db` proxy that throws on any access.
- Frontend: Vite 6 + React 18 + Tailwind v4 + lucide-react + react-router 7, Inter self-hosted
  via `@fontsource/inter`. Placeholder page calls `/health` through `VITE_API_URL`.
- `scripts/`: `seed.ts`, `reset.ts` (thin callers), `wait-for-ddb.ts`.
- `docker-compose.yml`: DynamoDB Local on :8000 with a `/dev/tcp` healthcheck.
- Root scripts: `dev` (compose up → wait → backend + frontend concurrently), `verify`, `test`,
  `seed`, `reset`, `lint`, `format`.
- ESLint flat config with `no-restricted-imports` + `no-restricted-properties` enforcing the
  hexagonal boundaries. Prettier, `.editorconfig`, `.env.example`, `.gitignore`, README.

**Key decisions**

- **Boundary enforcement is tested, not just configured.** `backend/test/boundary.test.ts` writes a
  file into `src/core` that breaks each rule, lints it through the ESLint Node API, and asserts the
  violation is reported — plus a control case proving a legal port import still passes. A comment in
  a config file is not enforcement.
- **`process.env` needed its own rule.** AGENTS.md rule 3 bans it from core, but it is not an import,
  so `no-restricted-imports` cannot see it. Added `no-restricted-properties` + `no-restricted-globals`
  alongside. This was the half of the rule most likely to be silently violated.
- **Lint runs once from the repo root** (`eslint .`) rather than per workspace. Flat-config base paths
  are relative to the config file, and running ESLint from a subdirectory with `--config ../` resolves
  globs against the wrong root.
- **No `.env` required for a local run.** `config.ts` defaults `APP_ENV=local` and
  `DDB_ENDPOINT=http://localhost:8000`, and _forbids_ `DDB_ENDPOINT` when `APP_ENV=aws` so a deploy
  can never be pointed at a laptop.
- `FakeClock` lives in `adapters/local`, not `ports`: ports stay interface-only.

## Phase 1 — data model, DB adapter, seed, reset (done)

**Built**

- `core/types.ts`, `core/schemas.ts` (zod), `core/keys.ts` (the only place that builds keys),
  `core/rows.ts` (entity ⇄ row mapping), `core/seed.ts`.
- `ports/db.ts`: `get, put, update, delete, query, queryAll, batchGet, batchWrite, transactWrite, deleteAll`,
  with a closed `Condition` type the adapter compiles into DynamoDB expressions.
- `adapters/local/db.ts` + `expressions.ts` + `table.ts`: DocumentClient, idempotent `createTable`
  with GSI1–GSI4 and TTL, expression compiler, chunked batch ops with unprocessed-item retry.
- `seedDemoData(db, opts)` / `resetDemoData(db, opts)`; `opts.userIds` overrides the demo user ids so
  the AWS phase can pass Cognito `sub` values.
- Documentation: `docs/DATA_MODEL.md` with the full access-pattern table.

**Key decisions**

- **Three index additions** beyond the original key shapes, all reusing existing GSIs with distinct
  key prefixes, so no new index and no extra cost:
  - `ORG` on **GSI2** (`ORG_<type>` / `<area>#<orgId>`) — listing centres or shelters was otherwise
    a table scan, which the map, admin view and distance scoring all need.
  - `STOCK` on **GSI1** (`ITEM#<itemId>` / `CENTRE#<centreId>`) — "who has blankets?" was one query
    per centre; now it is one query, which matters because the task board recomputes on every poll.
  - `LEDGER` on **GSI4** (`REF#<refId>`) — a claim's ledger rows were scattered through the centre's
    whole history; now the proof trail is a single query.
- **Seed determinism.** The specified `LEDGER` sort key embeds a ULID, so a second seed would have
  appended duplicate rows and failed the idempotency test. Seed rows use a fixed `SEED_TS` and a
  derived id (`seed-<centreId>-<itemId>`) instead. Request `createdAt` _is_ relative to now, which is
  safe because a request's key does not contain it — and it keeps the waiting factor of the match
  score alive in a demo.
- **`shelter-lab` added.** The lab request needed an owning shelter; putting it under `shelter-a`
  would have leaked Proof Lab data into a real shelter's request list.
- **`ConditionFailedError` carries positional reasons.** `CancellationReasons[i]` maps to `ops[i]`,
  so Phase 2 can distinguish "out of stock" from "request already covered" from "duplicate claimId"
  without re-reading the table.
- **Compile-time guards on the zod enums.** `_UrgencyInSync` etc. make a zod enum that drifts from its
  domain union a type error rather than a runtime surprise inside a transaction.
- **Keys reject ids containing `#`.** A delimiter inside an id makes composite keys ambiguous;
  Cognito `sub` is a UUID, so the constraint holds.

**Dependency upgrades (security)**

`npm audit` reported 3 production vulnerabilities, including a memory-exhaustion issue in **zod <4.6.6** —
directly reachable, since zod validates every untrusted input (AGENTS.md rule 11). Upgraded
`zod 3 → 4.6.7` and `react-router-dom 6 → 7.18.7` (open redirect + ReDoS), and migrated the deprecated
zod idioms (`z.string().datetime()` → `z.iso.datetime()`, `z.string().url()` → `z.url()`,
`z.ZodIssueCode.custom` → `'custom'`). Production dependencies: **0 vulnerabilities**.
Phase 0 was the cheapest possible moment to absorb these breaking changes.

Also upgraded Vitest 2 → 3: Vitest 2 pins Vite 5 while the frontend needs Vite 6, which produced two
copies of Vite's types and broke the frontend typecheck.

## Verification

Run on 2026-12-16 against DynamoDB Local in Docker (`amazon/dynamodb-local`, healthy).

| Command                    | Result                                                 |
| -------------------------- | ------------------------------------------------------ |
| `npm run verify`           | **pass**, exit 0                                       |
| `npm run typecheck`        | pass — backend, frontend, scripts                      |
| `npm run lint`             | pass — 0 problems                                      |
| `npm test`                 | **93 passed** (90 backend, 3 frontend), 0 failed       |
| `npm run dev`              | pass — DynamoDB :8000, API :3000, frontend :5173       |
| `GET /health`              | `{"ok":true,"env":"local","time":"..."}`               |
| `npm run seed`             | 47 rows                                                |
| seed ×2 then reset         | 47 rows — idempotency confirmed against the live table |
| `npm run build` (frontend) | pass — 189 kB JS (62 kB gzip), 19.7 kB CSS             |
| `npm audit --omit=dev`     | 0 vulnerabilities                                      |

Test breakdown: Db port contract 20, access patterns 24, keys 19, seed/reset 11, config 8,
boundary 7, health 1, frontend api client 3.

## Known issues / deferred

- **3 dev-only vulnerabilities remain** (2 critical, 1 moderate) in the build toolchain. They do not
  ship in any artifact. Not fixed because `npm audit fix --force` would downgrade or break the
  toolchain; worth a look if a clean `npm audit` is wanted before submission.
- **`PK=ACTIVITY` is a single hot partition.** Fine at demo scale; shard by date if it ever matters.
- **GSI3 sparseness is the fragile invariant.** Every transition out of `CLAIMED` must `REMOVE`
  `GSI3PK`/`GSI3SK` in the same transaction. `claimToRow` handles creation; Phase 2 must handle every
  transition. The contract suite locks the behaviour, but nothing yet stops a future transition from
  forgetting it — add a dedicated test when the state machine lands.
- **DynamoDB Local is slow on Windows** (~28 s for the backend suite, dominated by table create/delete
  and `deleteAll`). Acceptable; revisit with a shared table and prefix isolation if it becomes painful.
- `adapters/aws/` is still empty — Phase 6.

## Open questions (blocking Phase 6/7, not earlier)

1. AWS account and region (default in config is `ap-south-1`, sensible for Delhi NCR demo data).
2. Deploy shape. Recommendation: CDK → Lambda (Fastify via `@fastify/aws-lambda`) + API Gateway HTTP API
   - DynamoDB on-demand + S3/CloudFront for the SPA + Cognito.
3. Map tiles: Leaflet + OpenStreetMap (no key, never fails in a demo) vs Amazon Location Service
   (scores AWS-integration points). Distance scoring is haversine either way.
4. Submission deadline.

## Next: Phase 2

Claim transaction and the domain state machine. The four-operation `TransactWriteItems`, `claimId`
idempotency, stock lifecycle, derived request status, reconciliation/trim — all against the real
DynamoDB API, never mocked.

---

## Phase 2 — auth, task board, claim (done)

**Built**

- **Auth.** `adapters/local/demo-auth.ts`: HS256 JWT via `jose`, claims mirroring Cognito
  (`sub`, `role`, `orgId`). `POST /auth/demo-login` (local only), `GET /auth/me`.
  `http/plugins/auth.ts` adds an `authenticate` preHandler, `requireRole(...)` and
  `assertOwnOrg`. Role, userId and orgId come from the token only.
- **Task board.** `core/scoring.ts` (pure) and `core/task-board.ts` (composition).
  `GET /tasks` computes the board live from active requests × stocked non-lab centres,
  with `suggestedQty = min(remaining, available)`, a four-factor breakdown, and sorting
  by score descending with a deterministic tie-break.
- **Claim.** `core/claim.ts`: Step A idempotency, Step B one `TransactWriteItems` with the
  four operations in fixed order, Step C classification + retry.
  `POST /claims` returns 201, 200 on replay, or 409 with `nextBest`.
- **Supporting routes.** `POST/GET /centre/stock`, `GET /centre/ledger` (running balance
  computed on read), `POST /requests`, `GET /requests` (shelter sees own, admin sees all).
- `core/request-status.ts`: derived status plus the `expectedRemaining` invariant helper.
- `core/errors.ts` + `http/errors.ts`: domain codes, mapped to statuses in one place.

**Key decisions**

- **Transaction op order is load-bearing and documented as such.** `CancellationReasons` is
  positional, so Step C reads index 2 (claim exists → replay) before index 0 (stock) and
  index 1 (request). Named constants `OP_STOCK/OP_REQUEST/OP_CLAIM` make a future reorder
  visibly dangerous.
- **`TransactionConflictError` added to the Db port**, separate from `ConditionFailedError`.
  A conflict means "retry may succeed"; a condition failure is a definitive business answer
  that must never be retried. Collapsing them would have made the retry loop either useless
  or actively wrong.
- **The transaction is built once, outside the retry loop.** A retry replays the identical
  claim — same `createdAt`, `expiresAt` and ledger id — rather than minting a new one.
- **Retry exhaustion counts as a real conflict** (409 + `conflictsPrevented`), so the
  concurrency invariant holds regardless of which internal path each loser takes.
- **Factors are integers and the score is their sum**, so the "Why this match" panel can
  never disagree with the headline number.
- **A missing stock row cannot be created with a negative balance.** `ADD` on an absent item
  would create it, but the `available >= qty` condition fails first. Asserted by a test.
- **One Fastify `setErrorHandler`** as a safety net, so an ownership check that throws
  outside a try still answers 403 rather than 500.

**Two real bugs the tests caught**

1. `requireOwnOrgId` threw _outside_ the try block in `/centre/stock`, so an account with no
   org got **500 instead of 403**. Fixed at the root with the error handler above.
2. Query-string `lat`/`lng` arrive as strings and `z.number()` rejected them, so the
   location override **never worked** and silently 400'd. Now coerced, and both must be
   supplied together.

**One performance fix**

`deleteAll` timed out at 30s during the full suite (it took 4.5s alone). Cause: 15 test files
sharing one DynamoDB Local process, and `batchWrite` processing its 25-item chunks strictly
one at a time. Fixed by giving `batchWrite` bounded parallelism (6 in flight) and having
`deleteAll` collect keys before deleting rather than serialising behind each scan page;
test workers are capped at 4 so the single-process local DB is not thrashed. The timeout was
not raised.

## Verification (Phase 2)

| Command                            | Result                                                        |
| ---------------------------------- | ------------------------------------------------------------- |
| `npm run verify`                   | **pass**, exit 0                                              |
| `npm test`                         | **200 passed** (197 backend, 3 frontend), 0 failed, 167 s     |
| concurrency suite, 3 separate runs | 15/15 race rounds identical, no flakiness                     |
| end-to-end over real HTTP          | login → board → claim 201 → replay 200 → 409 + nextBest → 403 |

Raw concurrency output, every round:

```
[run 1..5/5] 201=1 409=19 other=0 | available=0 reserved=10 | remaining=10/20 | conflictsPrevented +19
[overbooking]  201=3  409=27  | available=1 reserved=9  remaining=11
[mixed]        granted=10     | available=0 reserved=10
```

Test counts by file: claim 16, claim-concurrency 3, claim-retry 8, scoring 26, auth 12,
tasks 15, authz 11, centre-requests 16, access-patterns 24, db-contract 20, keys 19,
seed 11, config 9, boundary 7, health 1, frontend api 3.

## Known issues / deferred (updated)

- **The retry path is proved by a fake Db, not by DynamoDB Local.** DynamoDB Local serialises
  and answers `ConditionalCheckFailed`; real DynamoDB raises `TransactionConflict` under
  contention. `claim-retry.test.ts` injects the error deliberately (8 tests). The conflict
  path _is_ proved against a real database. Worth re-running the concurrency suite against
  real DynamoDB in Phase 6 to see the retry fire for real.
- **`nextBest` recomputes the whole task board on every conflict** — 19 extra board
  computations per race round. Correct but wasteful; cache per request if it hurts.
- `GET /requests` for a volunteer/centre returns all non-lab requests unpaginated.
- Still no claim transitions, delivery, proof upload, expiry job or reconciliation — Phase 3.
- 3 dev-only vulnerabilities remain in the build toolchain; nothing ships with them.

---

## Phase 3 - reconciliation, delivery lifecycle, proof photo (done)

**Built**

- **Reconciliation, one code path** (`core/reconcile.ts`). `PATCH /requests/:id` and
  `POST /requests/:id/cancel` both go through `reconcileRequest`. Read request + claims,
  guard against needing less than has been delivered, one conditional write on the request
  (`qtyNeeded = :old AND remaining = :old`, re-read and retry up to 3 times), then trim the
  newest claims first, each trim its own transaction returning stock per rule 7, with a
  ledger row, a notification and an activity row.
- **Delivery lifecycle** (`core/transitions.ts` + `core/lifecycle.ts`).
  `PATCH /claims/:id/status` drives CLAIMED > PICKED_UP > IN_TRANSIT > DELIVERED > CONFIRMED.
  Every write is conditional on the status it believes it is leaving. The state machine is
  a data table, so the HTTP layer and the transaction cannot disagree about who may do what.
- **Proof photos** (`ports/storage.ts`, `adapters/local/storage.ts`).
  `createUploadUrl / createDownloadUrl / head`. Locally: files on disk under a gitignored
  `uploads/`, HMAC-signed URLs served at `PUT|GET /local-storage/*`, so the browser does a
  plain PUT exactly as it will with S3. `POST /uploads/proof-url`, `GET /claims/:id/proof-url`.
- **Notifier** (`adapters/local/notifier.ts`): in-app `NOTIF` row + console line.
- `GET /claims` per role; `core/activity.ts` and `core/text.ts` extracted so every writer
  of the feed uses the same TTL, id source and wording.
- Shared **Storage port contract suite** (`test/storage-contract.ts`), same shape as the Db
  one, so the S3 adapter reruns it unchanged in Phase 6.

**Key decisions**

- **The invariant has a window, and the order causing it is deliberate.** Rule 8 holds
  before step 2 and after the last trim, but not between the per-claim transactions the
  spec requires. Closing the door first (`cancelledAt`, or a lowered `remaining`) is worth
  more than a shorter window: a claim arriving mid-reconcile is a worse problem than a
  momentarily low `remaining`. `test/helpers.ts:assertRequestInvariant` is called at the end
  of every reconcile and lifecycle test, and the race suite calls it after each round.
- **Cancel keeps `qtyNeeded` and drops `remaining` to `qtyNeeded - deliveredQty`.**
  Zeroing `qtyNeeded` would break the schema (positive int) and throw away the history.
  This value is exactly what the invariant demands once every trimmable claim is at zero,
  so a cancelled request satisfies rule 8 like any other - no exemption needed.
- **Not the owner is a 404, never a 403.** Telling a stranger "that exists but is not
  yours" is itself the leak rule 11 is about. Wrong _role_ is still 403, because that is
  about the actor, not about which row they are pointing at.
- **Repeating a transition returns 200 with the current state.** The second tap of an
  impatient thumb is not a failure. The first proof wins: a second photo does not
  overwrite evidence.
- **The claim id is in the proof key** (`proofs/<claimId>/<ulid>.<ext>`), so "is this photo
  yours?" is a string comparison, not a lookup, and a key cannot name a path outside its
  own claim.
- **Magic bytes are checked at upload, not just the declared content type.** `head()` can
  only report what an object was stored _with_; without sniffing, a client could declare
  `image/jpeg` and upload a PHP file. Both ends are tested.
- **`PROOF_REQUIRED` / `PROOF_INVALID` are 422, not 400.** The request was well formed and
  authorised; the _file_ is the problem. A judge reading the response should be able to
  tell those apart.
- **`STORAGE_SIGNING_SECRET` has a published local default and startup fails if it is still
  that value when `APP_ENV=aws`.** The repo runs with no `.env`, and the deploy cannot ship
  a secret anyone can read in git.
- **Cancel twice is a 200 no-op; editing a cancelled request is a 409.** Cancelling is a
  double click; editing one back to life is a mistake worth naming.

**A real bug the tests caught**

`settleRemaining` recomputed `remaining` from the request's claim list and wrote the
result back, as a safety net after trimming. The claim list comes from **GSI2, and every
global secondary index is eventually consistent** - a claim written moments earlier may be
missing from it. So on _every_ reconcile the code could overwrite the one number this
whole path exists to protect with a value derived from a stale read. It surfaced as a rule
8 violation in the concurrent-edit test under full parallel load, and only there, because
it needs a claim and a reconcile in the same instant.

Replaced with `returnUnabsorbed`: a **read-free** correction. Step 2 lowered `remaining` on
the promise that `excess` units would come off claims; if the trim loop absorbed less than
that, the shortfall is `excess - absorbed`, arithmetic already in hand, applied as a
conditional `ADD`. No read, nothing to be stale, and it composes correctly with a claim
landing at the same moment. It also now fires only in the exceptional case rather than on
every call.

**Two smaller fixes**

1. `TransactionConflictError` was unhandled in the new code. Only `ConditionFailedError`
   was caught, so genuine contention - which is what real DynamoDB raises, not DynamoDB
   Local - would have surfaced as a 500. Both are now treated as retryable in reconcile,
   and `advanceClaim` retries with backoff.
2. `"15 blanket returned to stock"`. `core/text.ts` pluralises, skipping words already
   ending in `s` so `socks` does not become `sockss`. Phase 2's claim feed had the same
   wording and now shares the helper.

## Verification (Phase 3)

Run on 2026-12-16 against DynamoDB Local in Docker (`amazon/dynamodb-local`, healthy).

| Command                   | Result                                                     |
| ------------------------- | ---------------------------------------------------------- |
| `npm run verify`          | **pass**, exit 0, run twice                                |
| `npm run typecheck`       | pass - backend, frontend, scripts                          |
| `npm run lint`            | pass - 0 problems                                          |
| `npm test`                | **287 passed** (284 backend, 3 frontend), 0 failed, ~311 s |
| race suite, repeated      | 7a 5 rounds + 7b 3 rounds, no flakiness across runs        |
| end-to-end over real HTTP | see below                                                  |

New tests by file: lifecycle 20, reconcile 15, storage contract 15 (local adapter),
claims-list 7, gsi3-sparseness 5, transitions 9, proof/wording 8, config +4.

End-to-end against a running server on :3100 (`curl`, not `inject`), seeded data:

```
claim 20 of req-a-blanket                     201
PICKED_UP by centre-demo                      200  (replay=false)
PICKED_UP again, same call                    200  (replay=true, reserved dropped once)
PICKED_UP attempted by the volunteer          403  FORBIDDEN
IN_TRANSIT by vol-demo                        200
DELIVERED with no proofKey                    422  PROOF_REQUIRED
POST /uploads/proof-url                       201  proofs/e2e-1/01M9...jpg, 5 min
PUT 4 kB JPEG at the signed URL               200
PUT "not an image at all" as image/jpeg       422  NOT_AN_IMAGE
DELIVERED with the real proof                 200
shelter GET /claims/e2e-1/proof-url > photo   200  4003 bytes, image/jpeg
CONFIRMED by shelter-demo                     200  confirmedQty 20, itemsDelivered +20
cut need 50 > 35 (20 confirmed, 30 in transit) 200  trimmed 15 off the IN_TRANSIT claim
cut need to 10                                409  BELOW_DELIVERED_QTY (deliveredQty 20)
cancel the remainder                          200  the 15 trimmed to 0, TRIMMED
new claim on the cancelled request            409  REQUEST_FULL_OR_CANCELLED + nextBest
```

Stock followed it exactly: 60 available at the start, 20 delivered out, 40 at the end,
`reserved` back to 0, and both trim notifications written to `vol-demo`'s inbox.

## Known issues / deferred (updated)

- **The invariant window described above.** A process crash between the step-2 write and
  the last trim leaves a request under-trimmed with stock still reserved. Nothing resumes
  it. A sweep job alongside the expiry job would close this; it is not built.
- **`deliveredQty` is read from an eventually consistent index.** A delivery confirmed in
  the same instant as an edit can slip under the "cannot need less than delivered" check.
  `remaining` stays correct (it floors at 0 and `assertRequestInvariant` allows for exactly
  that case); the anomaly shows up as `confirmedQty > qtyNeeded`. DynamoDB offers no
  consistent GSI read, so the alternative is a per-claim `batchGet`, which still cannot see
  a claim absent from the index.
- **A claim can land after a cancel's trim pass has read the claim list** and survive as an
  active claim on a cancelled request. The invariant still holds and the request is closed
  to anything further. `reconcile-race.test.ts` 7b documents this explicitly.
- **Admin `GET /claims` fans out** over `REQ_ALL` then per request. No GSI was added for it.
- **The race suite is slow and needs a 180 s per-test timeout** under 4-way file
  parallelism on one DynamoDB Local process. The timeout is not hiding a hang: a timeout
  there also corrupts the _next_ test, because abandoned requests keep writing. That is how
  the GSI bug above first appeared, as a confusing failure two tests later.
- Still no expiry job (the GSI3 sweep) and no shortage alerts - Phase 4.
- 3 dev-only vulnerabilities remain in the build toolchain; nothing ships with them.

## Phase 4 - scheduled jobs, notifications, stats, admin (done)

**Built**

- **Three jobs as pure core functions** (`core/jobs/*.ts`). Each takes a `JobDeps` of ports
  and returns a `JobSummary` (`job, examined, changed, skipped?, details?`). They import no
  adapter, no cron library and no `process.env`, so the same function is driven by node-cron
  locally, by an EventBridge handler on AWS, and directly by a test with a fake clock.
  A `JOBS` registry (name, cron, description, run) is the single list the scheduler, the
  admin route and the tests all read, so none of them can drift from the others.
  - **`expireClaims`** (every minute). Sweeps the sparse GSI3 (`OPEN_CLAIM`) up to
    `<now>#\uffff`, so a claim expiring exactly now is included rather than missed. One
    transaction per claim, four operations, the claim leg conditional on
    `status = CLAIMED` - which is the whole of the expiry-vs-pickup exclusion.
  - **`updateWeather`** (every 30 minutes). One AREA row per distinct non-lab _shelter_
    area; the cold factor scores where the people are, so centre-only areas are left alone.
    Bands per rule 5: `<=5C -> 20, <=10C -> 12, <=15C -> 5, else 0`.
  - **`checkShortages`** (every 15 minutes). CRITICAL/HIGH, uncancelled, `remaining > 0`,
    older than `SHORTAGE_WAIT_MINUTES`. Alerts admins (with the email hook) and the shelter.
- **Scheduler adapter** (`adapters/local/node-cron-scheduler.ts`): `noOverlap: true` so a
  slow sweep is never doubled up, and every run wrapped in try/catch so a failing job is a
  logged incident rather than a dead API. Started **only** in `server.ts`, never in
  `buildApp`, so no test and no import can set a timer going.
- **Weather port** (`ports/weather.ts`, the 10th port) with a live Open-Meteo adapter and a
  mock. `currentTempC(area, point)` and a documented promise never to throw.
- **Notifications**: `GET /notifications` (own partition, newest first, `unread` filter,
  `unreadCount`) and `POST /notifications/read`.
- **Dashboard reads**: `GET /stats`, `GET /activity`, `GET /orgs`.
- **Admin surface**: `GET /admin/jobs`, `POST /admin/jobs/:name/run`,
  `POST /admin/weather/override`, `PATCH /orgs/:id/verify`, `POST /admin/reset-demo`.
- **USER rows on GSI2** (`GSI2PK = ROLE_<role>`, `GSI2SK = <orgId|NO_ORG>#<userId>`), which
  answers both "tell the admins" and "tell this shelter's staff" from one index entry with
  no new GSI. `core/audience.ts` is the only place that translates an org to its people.

**Key decisions**

- **`WEATHER_MODE` defaults to `mock`.** The live Open-Meteo endpoint was verified against
  the real service rather than assumed - `GET /v1/forecast?...&current=temperature_2m`
  returned `{"current":{"temperature_2m":18.5}}` for Delhi on 2026-12-16. 18.5C maps to
  coldBoost 0, so a demo wired to the live service would show a cold factor of zero on every
  card. Mock mode plus `POST /admin/weather/override` makes the cold factor demonstrable;
  live mode stays one env var away and is the AWS default.
- **A weather failure keeps the previous value**, rather than resetting the boost to 0. A
  genuinely cold shelter must not drop down the task board because a third-party API had a
  bad minute. The job reports the skip in its summary and logs it through the injected
  `JobLogger`; it never throws.
- **`shortageAlertedAt` is written with `attribute_not_exists`**, so once-only is a database
  guarantee rather than bookkeeping, and the notification is sent only _after_ that write
  succeeds. A duplicate row is invisible; a duplicate 3 a.m. alert is not.
- **`expireClaims` restores `remaining` even on a cancelled request.** The brief implies
  skipping cancelled requests, but rule 8's invariant counts CLAIMED claims whether or not
  the request is cancelled, so leaving `remaining` alone would break it. Rule 8 wins; the
  deviation is deliberate and tested.
- **`POST /admin/reset-demo` answers 404, not 403, when `ALLOW_DEMO_RESET` is false** - the
  same way `/auth/demo-login` hides itself on AWS. An endpoint that can delete every row
  should not confirm it exists where it is switched off, not even to an admin.
- **`peopleHelped` counts Completed requests only.** "Covered" means somebody promised, and
  a promise has not warmed anybody. The known double-count (one shelter with three completed
  requests contributes its `peopleCount` three times) is documented in `core/stats.ts`;
  deduplicating by shelter would under-count a genuinely larger second intake.
- **`/activity` over-fetches then filters.** Lab rows are dropped for everyone but an admin,
  and filtering after the limit would hand a non-admin a short page whenever the Proof Lab
  had been busy.

## Verification (Phase 4)

Run on 2026-12-16 against DynamoDB Local in Docker (`amazon/dynamodb-local`, healthy).

| Command                                         | Result                                                             |
| ----------------------------------------------- | ------------------------------------------------------------------ |
| `npm run verify`                                | **pass**, exit 0                                                   |
| `npx tsc --noEmit`                              | pass                                                               |
| `npm run lint`                                  | pass - 0 problems                                                  |
| `npm test`                                      | **388 passed** (385 backend, 3 frontend), 0 failed, ~506 s backend |
| `npm audit --omit=dev` (after adding node-cron) | 0 vulnerabilities                                                  |
| Open-Meteo endpoint and response shape          | verified live, not assumed                                         |
| real server with `JOBS_ENABLED=true`            | see below                                                          |

New tests by file: jobs-expire 9, jobs-weather 15, jobs-shortage 12, notifications 12,
stats 16, admin 18, scheduler-local 8, access-patterns +2 (the USER GSI2 queries),
config +7.

Two tests exist because the first version of each proved nothing:

- _expiry vs pickup._ Fired with `Promise.all`, the sweep won all six rounds, so every
  assertion about the pickup winning was dead code. It is now three tests with deliberate
  head starts (`expiry`, `pickup`, `none`), so both branches are proved independently and
  the simultaneous case still asserts that exactly one of them applies, never both.
- _the manual-trigger race._ Two `checkShortages` sweeps fired at the same instant: between
  them they report three wins and three refusals, and `admin-demo` ends with exactly three
  notifications - not six.

`jobsEnabled` is forced to `false` in every test, so the cron path itself cannot be covered
by the suite. It was checked by hand against the real entrypoint:

```
$ JOBS_ENABLED=true npx tsx src/http/server.ts
[db] table WinterRelief already present
[jobs] [job] expireClaims scheduled (* * * * *)
[jobs] [job] updateWeather scheduled (*/30 * * * *)
[jobs] [job] checkShortages scheduled (*/15 * * * *)
[jobs] expireClaims: examined 0, changed 0          <- fired on the minute
[jobs] [job] expireClaims finished in 15ms
```

## Known issues / deferred (Phase 4)

- **`checkShortages` reads every request** from the `REQ_ALL` GSI2 partition on each run and
  filters in memory. At demo scale that is a handful of rows; at real scale it wants either a
  sparse "unalerted and urgent" index or a date-bounded query. Not built.
- **No resume job for the Phase 3 invariant window** (see above). Phase 4 was the natural
  place for it and it is still not built; the expiry sweep covers claims, not half-finished
  reconciliations.
- **The weather point for an area is the first shelter found in that area**, by org id. It
  is deterministic but arbitrary: a large area with shelters far apart gets one reading.
- **An override only holds until the next restart**, because `MockWeather` keeps it in
  memory. Deliberate - it is a demo control, not state - but worth knowing before a judge
  restarts the server mid-demo.
- **`durationMs` on a manual job run uses `Date.now()`**, not the injected clock, so it
  reports real elapsed time even when a test's clock is frozen. That is what it is for, but
  it does mean the field is not reproducible.
- **`scheduler-local.test.ts` uses real one-second timers** and takes about 12 s. There is
  no fake-timer path through node-cron that would still prove `noOverlap` works.
- 3 dev-only vulnerabilities remain in the build toolchain; nothing ships with them.

# Phase 5 - frontend core

React 18 + TypeScript + Tailwind 4 + react-router 7 + TanStack Query, 53 files under
`frontend/src`. Every screen talks to the real API; nothing is stubbed.

## Built

- **API layer.** `src/api/types.ts` mirrors every response shape by hand from the routes.
  `src/api/client.ts` has one `apiRequest<T>()`, the base URL from `VITE_API_URL` only, and
  an `ApiError` carrying `status`, `code`, the parsed body, and the `isConflict` /
  `isUnauthenticated` / `nextBest` the UI branches on. `src/api/queryClient.ts` never
  retries a 4xx and never retries a mutation.
- **Auth.** `AuthClient` interface, `LocalAuthClient` (demo-login + `restore()` via
  `/auth/me`), a `CognitoAuthClient` that _rejects_ rather than pretend, `AuthContext`, and
  `RequireAuth` / `RequireRole` guards in one place. Admin passes every role check.
- **Login** with the four demo buttons, labelled sample data.
- **Volunteer (mobile-first).** Task board with urgency chip (icon + label), cold note,
  centre + km, stock there, an expandable "Why this match" panel rendering the API's
  per-factor bars, a quantity stepper and Claim. My deliveries with the step tracker,
  start-transit, proof upload via presigned PUT, and mark-delivered.
- **Shelter.** New request form, request list, request detail with coverage bar, step
  tracker, Edit need, Cancel behind an in-page confirm dialog, the proof photo once
  delivered, and Confirm receipt.
- **Centre (desktop-first).** Stock table with add/update, incoming claims with Confirm
  pickup, and a ledger timeline whose running balance is computed on the client from the
  deltas.
- **Admin.** Read-only KPIs and the activity feed.
- **Shared.** Notification bell with unread count, toasts derived from server
  notifications, skeleton loaders, friendly empty states, an error boundary, and visible
  focus rings throughout.
- **Polling.** `usePageVisible` suspends the 5-second poll while the tab is hidden.

## Key decisions

- **The page owns a claim's outcome, not the card.** Settling a claim - won or lost -
  usually takes the bundle off the next poll, which unmounts the card and would destroy the
  answer the volunteer is reading. `TaskBoardPage` keeps a `SettledOutcome` per bundle and
  hands it back to `TaskCard`, so neither the confirmation nor the designed lost-race
  screen can be wiped by a refetch. Found in the browser, not in a test; both directions
  now have regression tests.
- **Writes invalidate with `refetchType: 'all'`.** The default `'active'` left the stock
  table showing `reserved 40` after a pickup confirmed on a different page, because that
  query was unmounted at the time.
- **The ledger is grouped by item on the client.** The server's `runningAvailable` walks
  every row for a centre without grouping, so on a mixed-item ledger it is a cross-item
  total. A test pins both readings so the divergence cannot drift unnoticed.
- **No `GET /catalog` exists**, so `src/lib/catalog.ts` mirrors the seed list. The server
  is still the validator and returns `ITEM_NOT_FOUND`.
- **No `GET /requests/:id` exists**, so shelter detail composes `GET /requests` and
  `GET /claims`. No backend change was made for the frontend.
- **`VITE_API_URL` is pinned in `vite.config.ts` `test.env`**, because `frontend/.env` is
  gitignored and the client tests would otherwise fail on a clean checkout.
- **`data-bundle` on every card view** gives the browser walkthrough a stable handle. The
  board re-sorts on each poll, so locating a card by position silently follows a different
  one - which is what first masked the lost-race bug.

## Verification

| Check                                                                   | Result                                                                                                                                 |
| ----------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run verify` (typecheck + lint + tests)                             | see the run below                                                                                                                      |
| Frontend unit tests                                                     | 42 (15 client, 17 TaskCard, 7 ledger, 3 text)                                                                                          |
| Volunteer claim -> centre pickup -> transit -> proof -> shelter confirm | passed in real Chrome                                                                                                                  |
| Designed 409 lost-race screen, two tabs racing the same bundle          | passed: exactly one won, exactly one lost, next best offered and claimable, no retry offered, screen survives 2+ polls                 |
| Shelter Edit need 50 -> 20                                              | passed: claim trimmed to 20, toast "30 blankets returned to stock."                                                                    |
| Shelter Cancel                                                          | passed: dialog warned "1 volunteer delivery will be trimmed", claim trimmed, toast "Request cancelled. 20 blankets returned to stock." |
| Stock conservation after both                                           | ledger 60 - 50 - 10 + 30 + 20 = available 50 / reserved 10, matching the stock table exactly                                           |
| Console errors / 404s on a full walkthrough                             | none                                                                                                                                   |
| `npm audit --omit=dev` (frontend)                                       | 0 vulnerabilities                                                                                                                      |

## Known issues / deferred (Phase 5)

- **`src/lib/catalog.ts` duplicates the seed catalogue.** It will drift the moment an item
  is added server-side. A `GET /catalog` endpoint is the fix; deferred to Phase 6.
- **The admin page is read-only.** Verify-org, run-job and reset-demo are exposed by the
  API and have no UI yet.
- **The volunteer's location is the seeded profile position** unless they press "Use my
  location". There is no map view.
- **`CognitoAuthClient` is a stub that throws.** Deliberate - a stub that signed somebody
  in would be exactly the fake success rule 1 forbids - but it means the AWS phase has real
  work here, not a swap.
- **The proof photo seeded by the Phase 3 fixture is not a decodable JPEG** (`FF D8 FF`
  plus padding). It passes the server's magic-byte check and returns HTTP 200, but no
  browser can render it. `ProofPhoto` now says so instead of showing a blank rectangle; the
  fixture itself is still wrong and should be replaced with a real image.
- **No end-to-end test in CI.** The browser walkthroughs were driven manually with
  playwright-core from a scratch directory; they are not in the repo and do not run in
  `npm run verify`.

# Phase 6 - showpiece features

The Proof Lab, the admin dashboard with a live map, the cold-snap control, expiry
countdowns and verified badges. One new backend capability; everything else was already
on the API.

## Built

- **`POST /lab/reset`, `GET /lab/state`** (`src/http/routes/lab.ts`) and `src/core/lab.ts`.
  A NARROW reset: it restores
  `centre-lab` to 10 blankets, reopens `req-lab-blanket`, deletes the lab claims and
  writes an `ADJUSTMENT` ledger row for the movement. `resetDemoData` wipes the whole
  table, which mid-demo would destroy a delivery in progress.
- **Proof Lab page** (`/proof-lab`, admin and volunteer). Fires 20 real claims of 10 at a
  centre holding 10, reads `/stats` either side, and shows successes, refusals, stock
  left, failures, the counter delta, and a table of all 20 with latency.
- **Admin dashboard rewritten.** Four KPI tiles, a Leaflet + OpenStreetMap map with
  centre/shelter pins and dashed lines for deliveries in motion, the shortages table, the
  5-second activity feed, the verify-organisations list, the cold-snap control, and
  reset-demo behind an in-page confirm.
- **Expiry countdown** on CLAIMED deliveries, ticking once a second.
- **Verified badges** on shelter and centre names: task board, my deliveries, shelter
  request detail, shortages table, verify list, map popups.
- **`vol-lab`**, a seeded Proof Lab volunteer, and `lab?: boolean` on `User`.
- **The cold factor now names the temperature.** `scoring.ts` takes the AREA row's own
  reason, so a card reads "Cold area 1C (+20)" rather than only that a boost applied.

## Key decisions

- **The Proof Lab fires as `vol-lab`, not `vol-demo`.** `POST /claims` is volunteer-only,
  so an admin cannot fire the burst with their own token, and reusing the demo volunteer
  would drop 20 lab claims into a deliveries list a judge will open.
- **The lab routes are open to a volunteer as well as an admin**, and live at `/lab/*`
  rather than `/admin/lab/*`. A volunteer who could fire the burst but not reset it got
  exactly one run and then a 403, and could not see the stock figure at all. Widening the
  role is safe because neither route takes a body, a parameter or a query: they address
  `centre-lab` and `req-lab-blanket` by constant, so there is no input to steer at real
  data. A centre and a shelter still get 403. **This is an authz widening and worth a
  second opinion** - say the word and it goes back to admin-only.
- **`/lab/reset` is NOT behind `ALLOW_DEMO_RESET`.** That flag guards wiping the whole
  table; this touches lab fixtures only, and the Proof Lab must work wherever it is
  deployed.
- **The UI never says the 20 claims were simultaneous.** A browser opens a limited number
  of connections per origin, so they are issued as fast as it can. The footer and the
  demo script both say so. The race is still settled by one transaction per claim, and
  the observed latencies (2.3 s rising to 12.8 s) show the server serialising them.
- **`conflictsPrevented` counts Proof Lab races.** That is in tension with rule 13's "lab
  data hidden from KPIs", but it is the number the Proof Lab exists to move, so the
  behaviour is kept and the tile says "Proof Lab runs included" rather than hiding it.
- **`react-leaflet@4`, not 5.** v5 requires React 19; the app is on 18. Pinned rather
  than forced with `--legacy-peer-deps`.
- **Verified status is resolved client-side** from a cached `GET /orgs`, rather than
  widening the task, claim and request payloads with a flag four endpoints would have to
  maintain.

## Bugs found and fixed during verification

- **`useInvalidateAfterWrite` never invalidated `qk.orgs()`.** Verifying an organisation
  returned 200 and the UI did not move - no badge, no list change. Found by tracing the
  request in the browser, because the response looked correct.
- **`WeatherOverrideResponse` was the wrong shape.** The route nests the area row under
  `area`; the toast read `[object Object] set to undefined°C`. Corrected against the live
  response.
- **The demo script quoted a score of 82 with cold 20/20** for fresh sample data. The real
  figure is 62 with cold 0 - the cold boost only exists once an admin forces a snap. The
  script now shows that happening on camera instead of asserting a number that was wrong.

## Verification

| Check                                   | Result                                                                                                                                                                                                                                                                         |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `npm run verify`                        | see the run below                                                                                                                                                                                                                                                              |
| `test/lab-reset.test.ts`                | 10/10 - restores, idempotent, re-runnable, ledger row written and none when nothing moved, reopens a cancelled lab request, leaves real data alone, open to a volunteer, closed to centre/shelter/anonymous, `/lab/state` reports lab fixtures only, works with demo-reset off |
| `test/scoring.test.ts`                  | 29/29 (3 new, for the cold reason wording)                                                                                                                                                                                                                                     |
| `ProofLabResults.test.tsx`              | 6/6 - the 1/19 summary, counter delta, no invented figures, all 20 rows, network failures counted apart from refusals, no "simultaneous" claim                                                                                                                                 |
| `ExpiryCountdown.test.tsx`              | 7/7 on fake timers - ticks, expires and stays expired, already-expired, polite live region, clears its interval                                                                                                                                                                |
| **Proof Lab x5 in real Chrome**         | **all 5: 1 success / 19 conflicts / 0 stock / 0 failures.** Counter 0 -> 19 -> 38 -> 57 -> 76 -> 95, +19 every time                                                                                                                                                            |
| Admin dashboard in real Chrome          | 10 map tiles, 6 pins, 0 Proof Lab pins, shortages sorted Critical -> Low, 10 verified badges, no console errors                                                                                                                                                                |
| Verify toggle in real Chrome            | off and back on, following one named org (the list re-sorts, so position is not an identity)                                                                                                                                                                                   |
| Cold snap in real Chrome                | Okhla to 1C -> volunteer card moved 62 to 82 within one poll; with the reason wired through, the card reads "Cold area 4C (+20)"                                                                                                                                               |
| Map delivery lines in real Chrome       | a claim in motion drew 1 dashed line, caption "1 delivery in progress"                                                                                                                                                                                                         |
| Proof Lab as a VOLUNTEER in real Chrome | reset works, 1 success / 19 conflicts / stock 0, counter +19 - the same as an admin sees                                                                                                                                                                                       |
| Expiry countdown in real Chrome         | "Held for 14m 54s" -> "14m 50s"                                                                                                                                                                                                                                                |
| `npm audit --omit=dev`                  | 0 vulnerabilities, Leaflet included                                                                                                                                                                                                                                            |

## Known issues / deferred (Phase 6)

- **The burst takes about 13 seconds against DynamoDB Local**, latencies climbing from
  2.3 s to 12.8 s as the transactions serialise. Honest, and it demonstrates the
  serialisation, but it is a long pause on video. Real DynamoDB would be far faster.
- **The map needs the network** for OpenStreetMap tiles. Pins still render over a plain
  background and the caption says tiles failed, but an offline demo loses the basemap.
- **The browser cannot issue 20 truly parallel requests** over HTTP/1.1. The backend's
  `claim-concurrency.test.ts` remains the real parallel proof.
- **`conflictsPrevented` has no lab-free variant.** A judge who runs the Proof Lab five
  times inflates a headline KPI to 95. Labelled, not solved.
- **The volunteer's Proof Lab was broken until late in the phase.** Reset 403'd and the
  stock tile showed a dash, because the only lab routes were admin-only. Found by opening
  the page as a volunteer, which the earlier runs never did.
- **Running a job by hand is still not in the UI** (`POST /admin/jobs/:name/run` exists).
  Expiry cannot be demonstrated without waiting for cron or using curl.
- **No end-to-end test in CI.** The browser walkthroughs are driven from a scratch
  directory with playwright-core and are not part of `npm run verify`.

---

# Phase 7 - polish and local hardening

Scope: Hindi alongside English on the screens a judge will open, a Playwright suite
against the running local stack, and a hostile audit of the whole repo with the critical
and high findings fixed and covered by a test.

## What was built

### i18n (English + हिन्दी)

- `frontend/src/i18n/index.ts` - `initI18n()`, the language list, `localStorage`
  persistence (`winterrelief.lang`) and `<html lang>` syncing.
- `frontend/src/i18n/locales/en.json` and `hi.json` - 315 keys each, same key set,
  same placeholders. `frontend/src/i18n/i18n.test.ts` fails the build if they diverge, if
  a `{{placeholder}}` is dropped in translation, or if a Hindi value is still its English
  original.
- `LanguageSwitcher.tsx` in the app header and above the fold on the login screen.
- Translated: login, task board and claim flow (including the lost-race screen and the
  quantity stepper), request form, request list and request detail, my deliveries, the
  admin dashboard tiles and panels, the alert bell, step tracker, urgency chips, the "why
  this match" panel, the coverage bar, toasts, confirm dialogs, the proof uploader and the
  proof photo, and all error text. (The last few came out of finding 10, below: the first
  pass of this list was wider than the code.)
- **Item names are not in the bundles.** `GET /catalog` (new, in `http/routes/public.ts`)
  serves `nameEn` / `nameHi` from DynamoDB; `hooks/useCatalogNames.ts` indexes it and
  `lib/catalog.ts` resolves a name for the active language. The hardcoded `CATALOG` map in
  the frontend is gone.
- Error wording is translated **by code**, not by trusting the server's English sentence:
  `ErrorText.tsx` looks up `errors.<CODE>` and falls back to the server's message only for
  a code it does not know.

### Playwright E2E (`e2e/`, 6 tests)

| Spec                    | What it proves                                                                                                                                                                          |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `a-full-flow.spec.ts`   | claim → picked up → in transit → proof photo → delivered → confirmed, across three browser contexts, asserting the stock columns and the derived request status at each step            |
| `b-race.spec.ts`        | two volunteers, one blanket: exactly one wins, the loser gets the designed lost-race screen with the next best bundle and then claims it                                                |
| `c-reconcile.spec.ts`   | a shelter lowers its need while the volunteer is in transit; the volunteer's browser learns of it through the 5-second alert poll with no reload, and the surplus returns to the centre |
| `d-idempotency.spec.ts` | double-clicking Claim books one bundle; reloading mid-claim and claiming again replays the same `claimId` and books nothing twice                                                       |
| `e-language.spec.ts`    | the Hindi switch reaches the real screens, survives a reload, shows catalog names in Hindi and leaks no translation keys                                                                |

The suite runs its own API on port 3100 and web server on 5174 against a separate
`WinterRelief-e2e` table, with `JOBS_ENABLED=false` so nothing expires mid-test. All
fixture data is created through the real API with real tokens - no spec writes a row
straight into DynamoDB, because a spec that did could set up a state the endpoints would
never allow and then prove nothing.

## Hostile audit

Severity is about what a judge or a hostile user could actually do to the running local
stack. Everything critical and high is fixed with a test that fails without the fix.

| #   | Severity     | Where                                                                                                                       | Finding                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | Status                |
| --- | ------------ | --------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------- |
| 1   | **CRITICAL** | `backend/src/http/routes/centre.ts` (old `POST /centre/stock`)                                                              | Stock donations and withdrawals did **read-then-write**: read the row, compute `available` in JS, `put` the whole row back with **no condition**, carrying a stale `reserved`. Two concurrent donations lost one; a donation racing a claim **erased the reservation**, so reserved goods could be claimed a second time. Straight breach of AGENTS.md rule 2.                                                                                                                                                                                    | **FIXED**             |
| 2   | **HIGH**     | `frontend/src/pages/TaskBoardPage.tsx` (old `crypto.randomUUID()` per render)                                               | The idempotency key was minted fresh, so a reload mid-claim or a resubmit produced a **new** `claimId` and the server, correctly, booked a **second** claim. The key existed but was being thrown away.                                                                                                                                                                                                                                                                                                                                           | **FIXED**             |
| 3   | MEDIUM       | `backend/src/core/schemas.ts:27`, `backend/src/core/proof.ts:58`                                                            | `idSchema` allowed `/` and `..`, so `claimId: '../../evil'` was accepted (201 Created) and `buildProofKey` composed a traversal path. The disk adapter refused it, but by throwing a raw `Error` - a 500, not a 400.                                                                                                                                                                                                                                                                                                                              | **FIXED**             |
| 4   | MEDIUM       | `backend/src/core/reconcile.ts:325`                                                                                         | `trimOne` notifies **outside** the transaction. A notifier failure after the stock has gone back aborts the reconcile mid-way: the goods are returned but the volunteer is never told.                                                                                                                                                                                                                                                                                                                                                            | Accepted for v1-local |
| 5   | LOW          | `backend/src/core/lifecycle.ts:243`                                                                                         | `CONFIRMED` updates the request with a `claim.qty` read earlier in the handler, unconditionally. Not exploitable, because rule 9 forbids trimming a DELIVERED or CONFIRMED claim, so that qty cannot change under it - but it is the one place that trusts a read.                                                                                                                                                                                                                                                                                | Accepted, documented  |
| 6   | LOW          | `backend/src/core/jobs/expire-claims.ts:116`                                                                                | Expiry adds `claim.qty` back to `remaining` unconditionally. Safe for the same reason, and the job holds the only path out of CLAIMED.                                                                                                                                                                                                                                                                                                                                                                                                            | Accepted, documented  |
| 7   | LOW          | `backend/src/http/routes/centre.ts:80`                                                                                      | `GET /centre/stock?centreId=<malformed>` silently falls back to the caller's **own** org instead of answering 400. Confusing, not insecure: cross-org reads are still blocked by `assertOwnOrg`.                                                                                                                                                                                                                                                                                                                                                  | Accepted              |
| 8   | LOW          | `backend/src/core/claim.ts:105`                                                                                             | `CLAIM_OWNED_BY_ANOTHER_VOLUNTEER` tells a caller that a `claimId` exists. The keys are client-generated UUIDs, so this is not an enumeration route.                                                                                                                                                                                                                                                                                                                                                                                              | Accepted              |
| 9   | MEDIUM       | `backend/test/storage-contract.ts:72`                                                                                       | The shared Storage contract asserted `expiresAt > Date.now()` while the harness runs on a **FakeClock pinned to 2026-12-16T12:00Z**. It passed on the day it was written and failed the next morning - a red suite for anyone who clones the repo later, which is exactly what a judge does.                                                                                                                                                                                                                                                      | **FIXED**             |
| 10  | MEDIUM       | 9 frontend components, incl. `components/CoverageBar.tsx:24`, `pages/AdminPage.tsx:189`, `components/ProofUploader.tsx:100` | **My own i18n claim was over-stated.** Auditing it with a grep for English literals in `aria-label`, `title`, `busyLabel` and JSX text found untranslated copy on screens this phase had listed as translated: the coverage bar legend ("Received", "On the way", "Still open"), the request-detail not-found state, three admin panel titles and the activity empty state, both nav landmarks, the toast region and dismiss labels, the confirm dialog "Keep it" / "Working…", the verified badge, and the whole proof uploader and proof photo. | **FIXED**             |
| 11  | LOW          | `backend/src/http/routes/requests.ts` (`POST /requests`)                                                                    | Only claims carry an idempotency key. Every mutating button disables itself while its request is in flight (`components/Button.tsx:39`), so a double click cannot fire twice, but a **reload mid-create** followed by a resubmit can produce a duplicate request. Accepted: it is visible to the shelter that owns it and cancellable, and it moves no goods - a duplicate claim would, which is why that path has the key.                                                                                                                       | Accepted              |
| 12  | INFO         | `/lab/*`                                                                                                                    | Open to volunteer as well as admin (Phase 6 asked for a second opinion). Verdict: acceptable. Neither route takes a body, a parameter or a query - they address `centre-lab` and `req-lab-blanket` by constant - so there is no input to steer at real data.                                                                                                                                                                                                                                                                                      | Left as-is            |

Checked and **clean**:

- **Secrets**: `grep` for `aws_secret`, `AKIA`, `BEGIN RSA`, `private_key` and password
  literals over every source file, and `git ls-files` for `.env`, `.pem`, credential and
  secret filenames. Nothing. `.env` is gitignored; `DEFAULT_SIGNING_SECRET` is a published
  placeholder that `config.ts` **rejects** when `APP_ENV=aws`.
- **Hexagonal boundaries**: machine-enforced by `eslint.config.js` and proven by
  `backend/test/boundary.test.ts`. The only layering problem found was business logic
  living in the `/centre/stock` route, which finding 1's fix removes.
- **IDOR**: every route resolves role, `userId` and `orgId` from the verified token and
  calls `assertOwnOrg` / an ownership check before touching a row;
  `backend/test/authz.test.ts` covers the cross-org attempts.
- **Claim transaction**: still one `TransactWriteItems` with the four ops in the required
  order, and `claim-concurrency.test.ts` still proves 1 winner / N-1 conflicts.

### Fixes, and the tests that prove them

- **`backend/src/core/stock.ts` (new).** `adjustStock()` does a delta as an atomic
  conditional `ADD` (`available >= -delta` when negative), a `setTo` as a `SET` pinned to
  the value it read, and a missing row as a `put` with `attribute_not_exists(PK)`. The
  ledger row is in the **same** transaction, it **never writes `reserved`**, it retries a
  conflict 4 times and then answers `TRANSACTION_CONFLICT`, and it re-reads the row
  afterwards so the response is the truth rather than the assumption.
  `backend/test/stock-race.test.ts` (5 tests). Against the old code the same tests report
  _"expected 70 to be 110"_ - five parallel +10 donations lost four of five - and
  _"expected +0 to be 5"_ for a reservation erased by a donation.
- **`frontend/src/lib/claim-key.ts` (new).** One `claimId` per
  (volunteer, request, centre) held in `sessionStorage`, released only when the server has
  settled the claim, and cleared on sign-out. `claim-key.test.ts` (5 tests) plus
  `e2e/d-idempotency.spec.ts`.
- **`idSchema` tightened** to `/^[A-Za-z0-9][A-Za-z0-9._-]*$/` with a shared `isSafeId`,
  and `buildProofKey` / `isProofKeyForClaim` now refuse an unsafe id before composing a
  key. `backend/test/hostile-input.test.ts` (9 tests) - all nine fail without the fix.
- **The i18n gaps (finding 10) are closed**: 315 keys per locale now, same key set, same
  placeholders, checked by `i18n.test.ts` and by a grep that is now clean. The proof
  uploader and the proof photo are translated too, which the plan had put out of scope.
- **`GET /catalog` + `vol-demo-2`** covered by `backend/test/catalog.test.ts` (4 tests),
  including that the Hindi names really are Devanagari.
- **The Storage contract now judges expiry against the harness's OWN clock**
  (`StorageHarness.now()`), and additionally asserts the gap is the TTL that was asked
  for. The assertion got stronger, not weaker: it would have caught a default TTL too.
  `test/storage-local.test.ts` 15/15.

## Key decisions

- **Alert and activity-feed sentences stay English in v1-local.** The server composes and
  stores them (`"4 blankets returned to stock: Okhla Night Shelter (sample) reduced how
many it needs. You are now delivering 2."`). Real Hindi there means migrating
  `Notification.message` and `ActivityEntry.text` to a `kind` + structured params and
  translating in the client - a data-model change across `core/activity.ts`, the notifier,
  three jobs and `reconcile.ts`. Out of place in a hardening phase; recorded as a known
  gap instead of faked.
- **Item names come from DynamoDB, not from the locale files.** A new item must not need a
  frontend release, and the catalog already held `nameEn` / `nameHi`.
- **A second sample volunteer, `vol-demo-2`.** "Two volunteers, one bundle" is the pitch;
  racing one account against itself in two tabs would not show it.
- **`TaskCard` renders the quantity the SERVER booked**, not the quantity requested. On a
  replay the card says 2 when the stepper offered 4, with the line "nothing was booked
  twice". The UI never asserts an outcome it was not told (rule 1).
- **Hindi nouns are never pluralised.** `lib/text.ts` takes the language, because
  `"कंबलs"` is not a word.
- **`npm run verify` now also typechecks `e2e/`** (`tsconfig.e2e.json`), which no
  workspace config covered. `npm run verify:all` adds the browser suite, kept separate
  because it needs Docker and an installed Chromium.
- **E2E runs on its own ports and its own table.** A judge mid-demo must not have their
  data reset by a test run.
- **Playwright talks to `localhost`, not `127.0.0.1`.** Vite binds to `localhost`, which
  resolves to `::1` first on Windows, so probing the IPv4 literal timed out against a
  server that was up.

## Bugs found and fixed during verification

- **The stock race (finding 1) was proven, not assumed.** The old implementation was
  restored temporarily and the new tests run against it; both failed exactly as predicted.
- **`frontend/src/test/setup.ts` could not initialise i18n in `beforeAll`** - "Vitest
  failed to find the runner", 8 suites failed to collect. It is a top-level `await` now,
  with a comment saying why.
- **`TaskCard` broke 15 tests** when it was given a catalog hook: it is a presentational
  component with no provider in its tests. The `Task` payload already carries
  `itemNameEn` and `itemNameHi`, so the card needs no query at all.
- **`t('board.claimedToast', { count: '3 blankets' })` would not typecheck.** i18next
  reserves `count` for pluralisation and types it as a number; the placeholder is
  `{{what}}`.
- **My own race spec had the loser inverted** (`aWon ? pageA : pageB`) and passed its
  earlier assertions anyway. The screenshot showed the winner's screen being asked for the
  lost-race text.
- **`stock-race.test.ts` first asserted 5 DONATION ledger rows and saw 6.** The seed writes
  its own. The _test_ was fixed to count the delta from a snapshot, not the code.
- **A full `npm run verify` found a failing backend test that nothing had changed**:
  `storage-contract.ts` had a wall-clock assertion against a pinned FakeClock (finding 9).
  It broke at midnight, not because of this phase's work.
- **`npm run ddb:up` mid-run recreates the container and kills every connection.** A
  verify run overlapped with a Playwright run that started with `ddb:up`: 38 backend tests
  failed with socket hang-ups, ECONNRESETs and 500s, and `docker ps` showed the container
  "Up 3 minutes". Nothing was wrong with the code; the run was void. `verify:all` had the
  same flaw in miniature - it brought DynamoDB up BETWEEN the unit tests and the E2E suite,
  although the backend suites need it too - so the script now brings it up first:
  `ddb:up && ddb:wait && verify && e2e`.
- **Spec (a) waited for nothing at the pickup step.** It matched `/Picked up/`, which the
  step tracker displays as a step name at all times, so the stock was read while the PATCH
  was still in flight; under load it saw `reserved: 6`. It now waits for the Confirm pickup
  button to disappear and polls the stock. The earlier "fix" of the proof-button selector
  was also a silent no-op - the pattern did not match the prettier-formatted source and the
  test passed only because the old regex was loose enough.
- **A piped verify hides its exit code.** `npm run verify | tail` reports the exit status
  of `tail`. npm itself runs every workspace and then exits 1 if any of them failed -
  checked with a throwaway script in each workspace - so the chain is sound; the
  measurement was not. Read the log, not the pipe.

## Verification

Real output, from a run with nothing else touching DynamoDB Local.

| Check                                 | Result                                                                                                                                                                                          |
| ------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run verify`                      | **exit 0.** typecheck (backend, frontend, scripts) + `typecheck:e2e` + `eslint .` clean; backend **34 files / 416 tests passed** (591 s); frontend **9 files / 71 tests passed** (13 s)         |
| `npx playwright test`                 | **6 passed (1.0 min)** - all five specs, run after the i18n patch                                                                                                                               |
| `a-full-flow.spec.ts --repeat-each=3` | 3 passed (41 s), after the pickup-wait fix                                                                                                                                                      |
| `backend/test/stock-race.test.ts`     | 5/5. Against the pre-fix route: _"expected 70 to be 110"_ and _"expected +0 to be 5"_                                                                                                           |
| `backend/test/hostile-input.test.ts`  | 9/9. All nine fail against the pre-fix `idSchema` (`../../evil` was a 201)                                                                                                                      |
| `backend/test/catalog.test.ts`        | 4/4 - `nameEn`/`nameHi` served, Devanagari asserted, open to every signed-in role, 401 anonymous, `vol-demo-2` can sign in and claim                                                            |
| `backend/test/storage-local.test.ts`  | 15/15 after the clock fix (1 failed before it)                                                                                                                                                  |
| `frontend/src/i18n/i18n.test.ts`      | 5/5 - identical key sets, identical placeholders, no untranslated Hindi value                                                                                                                   |
| `frontend/src/lib/claim-key.test.ts`  | 5/5 - same key across a reload, separate keys per bundle and per volunteer, fresh key after settle, cleared on sign-out                                                                         |
| Locale parity, checked by hand        | 315 keys in each file, zero key differences, zero placeholder differences, one deliberate identical value (`requests.detailTitle` is `"{{count}} × {{item}}"` in both)                          |
| Secrets scan                          | `grep` for `aws_secret`, `AKIA`, `BEGIN RSA`, `private_key`, password literals over all sources; `git ls-files` for `.env`, `.pem`, credential and secret names - **nothing**                   |
| `npm run format:check`                | 5 pre-existing files are unformatted (`AGENTS.md`, `docs/DATA_MODEL.md`, `eslint.config.js`, `frontend/index.html`, `frontend/src/index.css`). Untouched by this phase and not part of `verify` |

## Known issues / deferred (Phase 7)

- **Alert and activity-feed prose is English in both languages** (see the decision above).
  A Hindi reader gets Hindi chrome and English sentences inside the bell.
- **Not translated**: the Proof Lab page, the three centre pages' chrome (item names there
  do follow the language), and the seeded organisation names, which are sample data rows
  rather than UI copy.
- **Chromium only.** `npx playwright install chromium` is a manual step; no `postinstall`
  browser download, and no Firefox or WebKit project.
- **The E2E suite needs Docker.** `npm run verify` stays browser-free on purpose;
  `verify:all` is the one that needs a container and a browser.
- **Findings 4-8 are accepted, not fixed**, and are listed above with the reasoning.
- **No CI workflow.** `verify:all` is the thing a CI job would run; nothing runs it
  automatically yet.

## Next: Phase 8

AWS adapters behind the same ports: Cognito, S3, SNS, EventBridge, EMF metrics, and the
shared port contract tests run a second time against them.

# Phase 7.5 - winter dashboard redesign (step 1: the shell and the admin dashboard)

Scope: a premium winter-themed UI over the EXISTING data. No route, hook, mutation or
business rule was touched. Every figure on screen still comes from the same API call it
came from before; nothing was hardcoded, estimated or illustrated.

## What was built

### Design tokens (`frontend/src/index.css`)

- Surfaces `--color-surface`, `--color-surface-sunk`, `--color-line`, and the page
  gradient `--color-app-from` → `--color-app-to`.
- Sidebar gradient `--color-nav-from` → `--color-nav-to`; text `--color-ink` /
  `--color-ink-soft`; accents blue, green, orange, red, purple.
- Shape: `--radius-card` 20px, `--radius-control` 12px, `--shadow-card`, `--shadow-lift`.
- Type: Plus Jakarta Sans Variable (self-hosted via `@fontsource-variable`, no CDN call,
  so the AWS phase stays CloudFront-only). Inter is kept and `:lang(hi)` is pinned to it:
  Plus Jakarta Sans has no Devanagari cut, and a Hindi screen must not fall back to a
  system serif.
- Keyframes `wr-rise`, `wr-draw`, `wr-fall`, `wr-pulse-ring`, `wr-shine`, `wr-grow`, all
  switched off under `prefers-reduced-motion`, infinite ones included.

### New primitives (`frontend/src/components/ui/`)

`tokens.ts` (the tone scale), `Card` + `CardHeader`, `StatCard`, `IconBadge`, `Reveal`
(staggered fade-rise, delay as a CSS custom property so any list length works),
`DataBlock`, `LineChart`, `SnowWave`, `Snowfall`, `WinterArt` (hand-written cabin and
tent SVG - no asset files, no new dependency).

### New composites (`frontend/src/components/`)

`Sidebar`, `TopBar`, `SearchProvider`, `HeroBanner` + `HeroStatus`, `ActivityTimeline`,
`QuickActionTile`.

### Rewritten

- `AppShell` - navy rail from `lg` up, sticky top bar, bottom bar below `lg`.
- `AdminPage` - hero + status, four stat cards, chart / map / timeline row, shortages,
  verify + demo controls, quick-action tiles, closing banner.
- Restyled in place, logic untouched: `Button` (44px target, shine), `Skeleton`
  (+`SkeletonStats`), `EmptyState`, `ErrorText`, `Field`, `NotificationBell`,
  `ShortagesTable`, `VerifyOrgsList`, `WeatherControl`.

### Derived, not invented

`frontend/src/lib/trend.ts` buckets `GET /claims` by `createdAt` and `confirmedAt` into
local hours for the chart. Proof Lab claims excluded (rule 13); anything outside the
window is dropped rather than squeezed into an edge bucket; an hour with no claims is a
zero. 7 unit tests, written against the local `Date` constructor so they do not pass in
London and fail in Delhi.

## Key decisions

- **Palette and font follow the new brief; amber stays the primary button.** The brief's
  blues replace the old navy/ice chrome, but AGENTS.md's amber primary is kept, so the
  one colour a judge is asked to click is unchanged.
- **The search box filters rows already on the page.** There is no search endpoint, and a
  box that does nothing is worse than no box. `useSearchable` registers a placeholder
  while a screen is mounted; a screen that cannot filter does not render the box at all.
- **The hero's status card reports `weatherMode`, `generatedAt`, deliveries in motion and
  open critical - not a temperature.** There is no GET for area weather, only the POST
  override, so a temperature reading would have had to be invented.
- **The chart draws claims and confirmations, and says so when there are none.** No trend
  endpoint exists; claim timestamps are the only honest hourly series available.
- **`DataBlock` replaces the per-page four-branch ternary**, so loading / error / empty /
  content is structural rather than something to remember on each new block.
- **Sidebar is `display:none` below `lg`, not hidden with opacity**, which keeps exactly
  one accessible name per nav item for the Playwright role selectors.

## Bugs found and fixed during verification

1. **`vite build` has been broken since Phase 7** - `main.tsx` awaits `initI18n` at the
   top level and Vite's default target (chrome87) cannot emit top-level await.
   `npm run verify` only typechecks, lints and tests, so nothing caught it. Fixed with
   `build.target: 'es2022'` in `frontend/vite.config.ts`. Pre-existing, unrelated to the
   redesign, found because the redesign needed a real build.
2. **`ActivityType` in `frontend/src/api/types.ts` listed 6 of the server's 9 values** -
   `CONFIRM`, `EXPIRY` and `TRIM` were missing. The old dashboard never switched on the
   value so the drift was invisible; the new timeline did, and crashed into the error
   boundary on a `SHORTAGE`-adjacent row. The mirror now matches
   `backend/src/core/types.ts`, and `ActivityTimeline` falls back to a plain look for any
   type a future build adds.
3. **Chart buckets were on the UTC hour grid**, which labelled every bucket half past the
   hour for a reader in Delhi. `startOfHour` now floors in the reader's timezone.

## Verification

Real output.

| Check                                | Result                                                                                                                                                       |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `npm run verify`                     | **exit 0** - typecheck (backend, frontend, scripts) + `typecheck:e2e` + `eslint .` clean; backend **34 files / 416 tests**, frontend **10 files / 78 tests** |
| `npx tsc --noEmit` (frontend)        | **clean**                                                                                                                                                    |
| `npm run lint`                       | **clean**                                                                                                                                                    |
| `npm run test --workspace frontend`  | **10 files / 78 tests passed** (was 71; +7 from `lib/trend.test.ts`)                                                                                         |
| `npm run build --workspace frontend` | **built in 12.8s** after the target fix; Plus Jakarta Sans woff2 emitted, all new tokens in the CSS                                                          |
| `npx playwright test`                | **6 passed (1.1 min)** - all five specs, the Hindi one included, against the redesigned shell                                                                |
| `npm run format:check`               | new and changed frontend sources formatted with Prettier                                                                                                     |
| Browser check, real stack            | admin dashboard at 1440 / 1024 / 390 px against the seeded sample data: **no console errors**                                                                |

## Known issues / deferred (Phase 7.5)

- **Only the shell and the admin dashboard are redesigned.** Login, task board, deliveries,
  shelter requests, the three centre screens and the Proof Lab still use the old card
  styling. They inherit the new tokens, font and primitives, so they look consistent but
  not yet designed.
- **`ShortagesTable` scrolls sideways at 390px** rather than becoming a card list.
- **The activity feed still shows Proof Lab rows with a tag**, as it did before: rule 13
  names the board, the map and the KPIs, and the feed was already an exception.
- **The activity and alert sentences stay English in both languages** - the Phase 7 gap,
  unchanged: the server composes them as finished prose.

## Phase 7.5b - the winter photographs

The two supplied images, refined and placed. Still UI only: no route, hook, mutation or
business rule changed.

### Refining

`scratchpad/refine.py` (Pillow 13): 2x Lanczos upscale, a 0.45px Gaussian to take the
JPEG grain off, then a gentle unsharp mask (r 1.4, 62%, threshold 3), saved as WebP.
No crop, no recolour, no redraw - composition and palette are the originals.

| Source | In       | Out                                            |
| ------ | -------- | ---------------------------------------------- |
| tent   | 1166x416 | `src/assets/winter-hero.webp` 2332x832, 119 KB |
| cabin  | 416x762  | `src/assets/winter-cabin.webp` 832x1524, 46 KB |

Imported through Vite so both ship content-hashed.

### Placing

- **Hero** - 260px tall, 22px radius, picture on the right at 62% width, `object-fit:
cover`, `object-position: right 60%`, left edge masked (`.wr-fade-left`, transparent to
  solid at 46%) into a card background mixed to the image's own sky and snow
  (`#dde8fb` → `#f4f8ff`), so there is no seam. Greeting and button are capped at 56% and
  never reach the tent. Slow breathing zoom, scale 1 → 1.07 over 24s, alternating.
- **Bottom banner** - the same picture at 46% width, `object-position: 22% 60%`, which
  frames the pines and the small cabin, with the same soft fade.
- **Sidebar** - the cabin, full width, 360px tall, `object-position: top`, its top 22%
  dissolved into the navy (`.wr-fade-top`). Capped at `42vh` so a short laptop screen
  keeps the navigation reachable.
- **Narrow screens** - below `sm` the picture becomes a band across the top of the card
  (`PhotoBand`, bottom-faded) and the words take the full width. At 390px the side-by-side
  layout left the greeting about two inches wide.

### Snow, and the rest of the motion

- 12 droplets, 3-5px, 8-12s, each with its own delay and a 10-30px rightwards drift, fixed
  positions so a re-render does not reshuffle the sky. Layered over the right 70% of the
  hero, where white has something to show against. `pointer-events: none`.
- Status card: a slowly rotating snowflake (40s) and two snow hills.
- Map: shelter pins pulse - they are where the need is.
- Progress bars grow on first paint (`CoverageBar`, the match-score factors).
- Everything above is removed by `prefers-reduced-motion`, the infinite animations
  included.

### Deliberate deviation

**The hero image loads eagerly, not lazily.** It is the largest element above the fold, so
`loading="lazy"` would delay the one picture a visitor is actually waiting for. The
sidebar cabin and the bottom banner, both below the fold, are lazy. All three are
`decoding="async"` and decorative (`alt=""`, wrapper `aria-hidden`).

### Still true

The status card reports the weather SOURCE, deliveries in motion, open critical and the
figures' timestamp. It is not a temperature card, because no endpoint exposes a
temperature - only `POST /admin/weather/override` writes one.

### Verification

| Check                 | Result                                                                  |
| --------------------- | ----------------------------------------------------------------------- |
| `npx tsc --noEmit`    | clean                                                                   |
| `npm run lint`        | clean                                                                   |
| frontend tests        | **10 files / 78 tests passed**                                          |
| `npx playwright test` | **6 passed (2.1 min)**                                                  |
| `npm run build`       | built in 17.6s; both WebP assets emitted content-hashed                 |
| Browser, real stack   | 1440 / 1024 / 390px against seeded sample data, **no console errors**   |
| `npm run verify`      | typecheck + lint clean, frontend 78/78; backend **415/416** - see below |

**The one backend failure was environmental, not a regression.**
`test/seed.test.ts > can omit the lab fixtures entirely` timed out at 30s during the full
run, which shared one DynamoDB Local container with a dev backend and the e2e table. Run
on its own it passes in 6.8s (11/11 in that file). No backend file is touched by this
work - `git status` lists only `frontend/`, `docs/PROGRESS.md` and the lockfile.

## Phase 7.5c - the remaining nine screens

The dashboard's design system carried across every screen that was still on the
old styling. UI only: no route, hook, query, mutation or business rule changed.

### What was built

**Volunteer**

- `MyDeliveriesPage` - each claim is a card with a sunk header strip (package
  badge, bundle, collection centre, claim ref) and the hold countdown or trim
  chip on the right. Body is a flex column so the Start journey button, the
  proof uploader and the "waiting for the shelter" panel all sit on the card's
  bottom edge whatever the step. Cards reveal in sequence.
- `TaskCard` (7.5b) and the delivery-flow parts - `StepTracker`,
  `ExpiryCountdown`, `ProofUploader`, `ProofPhoto` - were already on tokens.

**Shelter**

- `ShelterRequestsPage` - two-column card grid. Photo-free header strip with the
  item, a translated status chip and the urgency chip; body carries the coverage
  bar, a people chip and an arrow that slides on hover.
- `ShelterRequestDetailPage` - the request as one card (header strip, status and
  people chips, urgency), with the note, coverage bar, actions, the edit panel
  and any error inside the body. Each active claim is its own card with a header
  strip and a truck badge.
- `NewRequestPage` - the form is now a card. The urgency radios are 44px-high
  tiles that lift to amber with a soft shadow when chosen.

**Centre**

- `CentreStockPage` - the table lives in a card, horizontally scrollable below
  32rem, rows highlight under the pointer, available is green and the shelf
  total is the heaviest figure on the row. The adjustment form is a card with
  its own header strip.
- `CentreClaimsPage` - pickup cards with a header strip; an urgent one (5
  minutes or less) takes a 2px orange ring instead of the old border tint.
- `CentreLedgerPage` - one card per item, sticky-looking header with the current
  balance, column heads from `sm` up, rows highlight on hover, deltas green up
  and red down.

**Everywhere else**

- `LoginPage` - rebuilt as a split screen: navy panel with the snowfall, the
  spinning flake chip, the app name and the cabin photograph at the foot; the
  four demo accounts as wide rows with a tinted icon well on the right-hand
  side. Below `lg` the navy panel becomes a banner with snow hills and the
  accounts stack under it.
- `ProofLabPage` - navy hero with snowfall and snow hills, so the one screen a
  judge is pointed at opens with weight. `ProofLabResults` figures, the attempt
  table and both callouts moved onto accent tones.
- `HealthPage`, the 404 route, `ConfirmDialog`, `ErrorBoundary`,
  `LanguageSwitcher`, `ToastProvider` and `VerifiedBadge` moved onto the tokens,
  so nothing in the app still paints raw `emerald-*` / `navy/10` / `bg-white`.

### Decisions

- **`CoverageBar` no longer prints the status.** It rendered `request.status`
  raw, which was (a) a duplicate of the translated chip both callers now show
  directly above it and (b) the one string on those screens that stayed English
  in Hindi. The bar keeps "N of M received".
- **The new-request form stayed a `<form>` element.** Wrapping it in `Card` with
  `as="form"` typechecks - JSX spread skips excess-property checks - but `Card`
  does not forward `onSubmit`, so the form would silently never submit. The card
  classes are on the form element instead.
- **Claim cards are `<article>` inside `Reveal as="li"`,** never `li` inside
  `li`, so the lists stay valid for a screen reader.

### Verification

| Check                  | Result                                                             |
| ---------------------- | ------------------------------------------------------------------ |
| `npx tsc --noEmit`     | clean                                                              |
| `npm run lint`         | clean                                                              |
| `npx prettier --check` | all files already formatted                                        |
| frontend tests         | **10 files / 78 tests passed**                                     |
| `npx playwright test`  | **6 passed (1.3 min)**                                             |
| `npm run build`        | built in 8.25s                                                     |
| Browser, real stack    | 12 screens at 1440 and 390px on seeded data, **no console errors** |
| `npm run verify`       | **exit 0** - backend and frontend suites both green                |

Unlike the 7.5b run, the full `verify` passed outright this time: the seed test that
timed out before was contending for the shared DynamoDB Local container, not broken.

### Known issues

- `CentreClaimsPage` was screenshotted empty: the seeded demo has no claim in
  CLAIMED, PICKED_UP or IN_TRANSIT, and raising one would have changed the
  user's demo data. The card typechecks and mirrors the delivery card it was
  built from, but it has not been seen against live data.
- The admin map rendered grey in the headless screenshots (tile fetches), not in
  a real browser.
- `ShortagesTable` still scrolls sideways at 390px rather than becoming a card
  list.

---

## Phase 7.5d - the admin's dead ends and the toast flood

Three defects a judge would hit in the first minute on the admin dashboard,
all reported from screenshots and all confirmed against the running local
stack before a line was changed.

### What was wrong

**The admin nav offered screens the API refuses.** Probed as `admin-demo`
against the live backend:

| endpoint             | admin |
| -------------------- | ----- |
| `GET /tasks`         | 403   |
| `GET /centre/stock`  | 400   |
| `GET /centre/ledger` | 400   |
| `POST /requests`     | 403   |
| `GET /requests`      | 200   |
| `GET /claims`        | 200   |

`RequireRole` let an admin through every guard ("Admin always passes"), so the
screen rendered and the API then refused the call behind it. The Task board and
Stock items in the admin rail, and the matching tiles on the Overview, each led
straight to a red box.

**The Try again button could never work.** `ErrorText` suppressed the retry only
for a 409. A 403 or a 400 is just as definitive - the identical request cannot
succeed - so the admin was left pressing a button that replayed the same refusal
forever.

**The toast stack buried the page.** Seven shortage alerts, written by
`checkShortages` between 16:15 and 18:00 the previous evening, all toasted at
once and overflowed the viewport top and bottom. Three separate causes:
polling is suspended while the tab is hidden, so one refetch delivers the whole
backlog; nothing checked a notification's age or its `read` flag, so sixteen-
hour-old alerts interrupted as if they had just happened; and the stack had no
cap, so N alerts meant N cards on screen. The visible duplicates were real rows

- a demo reset clears `shortageAlertedAt`, so a later sweep alerts the same
  request a second time.

### What was built

- `AppShell` - the admin rail is now Overview, Requests, Proof Lab. Task board
  and Stock are gone.
- `guards.tsx` - `RequireRole` no longer waves an admin past every route. Each
  route names every role it admits. An admin who types `/volunteer` or
  `/centre` is redirected to the Overview instead of into a refusal.
- `App.tsx` - `/shelter` and `/shelter/requests/:id` name `['shelter', 'admin']`,
  which is what the API already allows. `/shelter/new` stays shelter-only.
- `ShelterRequestsPage` - the "Ask for items" button and the empty-state action
  appear only for a shelter, and an admin gets "Every shelter's requests" as the
  heading, which is what `scope: 'all'` actually returns.
- `AdminPage` - the Task board and Stock quick-action tiles are gone.
- `ErrorText` - the retry button now uses the same `isRetryableError` test the
  query client applies to its own retries: network faults and 5xx only.
- `ToastProvider` - at most three on screen, newest kept, identical messages
  never stacked, and the container capped at `max-h-[100dvh]`.
- `NotificationBell` - a notification is toasted only if it is unread and less
  than two minutes old. Everything else goes to the bell's list, which is the
  thing meant to hold history.

### Decisions

- **Removed rather than widened.** `GET /tasks` could have been opened to admin
  for a read-only board, but an admin cannot claim (`POST /claims` is
  volunteer-only, and must stay that way - it is the guarantee the pitch rests
  on), so the board would have been a screen of buttons that 403. The same for
  stock: an admin has no org, and inventing a centre picker would have added a
  write surface nobody asked for. Taking the dead items out is the smaller and
  more honest change.
- **No backend file was touched.** Every role rule the API enforces was already
  correct; the frontend was the thing claiming more than it could do.
- **Two minutes for the toast window.** Long enough that an alert arriving while
  someone reads another page still interrupts, short enough that a backlog from
  a tab left open overnight does not.

### Verification

| Check                    | Result                                            |
| ------------------------ | ------------------------------------------------- |
| `npm run verify`         | **exit 0** - 416 backend tests, 87 frontend tests |
| `npm run typecheck`      | clean (backend, frontend, scripts)                |
| `npm run lint`           | clean                                             |
| `npx playwright test`    | **6 passed (1.8 min)**                            |
| Live API as `admin-demo` | every endpoint the admin UI now calls answers 200 |

New tests: `ToastProvider.test.tsx` (cap at three, no duplicate messages),
`guards.test.tsx` (an admin is redirected off volunteer-only and centre-only
routes, and still admitted where the route names admin), and two more cases in
`ErrorText.test.tsx` (no retry on 403/400/404, retry when the server was never
reached).

### Known issues

- `dash.tiles.taskBoard` and `dash.tiles.stock` are now unused strings in both
  locale files. Left in place and symmetric, so the i18n key-parity test still
  passes; they cost nothing and the screens they describe still exist for the
  roles that own them.
- The 2-minute toast window is wall-clock against the notification's `ts`. A
  machine with a badly wrong clock would toast nothing. Acceptable: the bell
  still lists everything.
- `prettier --check` still warns on five files that predate this work
  (`AGENTS.md`, `docs/DATA_MODEL.md`, `docs/PROGRESS.md`, `eslint.config.js`,
  `frontend/index.html`). Not touched here; `npm run verify` does not run it.

## Phase 7.6 - admin: network stock, delivery history, one topic per page

### What was built

- **`GET /admin/stock`** (admin only): every real centre's stock per item
  (available, reserved), each centre's total, the per-item total across all
  centres, and the network total. Computed on read from the existing stock rows
  (`core/admin-views.ts`); Proof Lab stock is excluded.
- **`GET /admin/deliveries`** (admin only): every claim as a delivery row - item,
  qty, urgency, centre -> shelter (names), volunteer name, status, claimed /
  delivered / confirmed timestamps, whether a proof photo exists. Newest
  movement first; Proof Lab claims excluded.
- **`confirmedAt` is now stored** on a claim when the shelter confirms, in the
  same transaction as the status change. Before this, the frontend type and the
  old admin chart read a field the backend never wrote, so "Confirmed" was always
  zero.
- **Admin is split into pages**, one topic each:
  - Overview `/admin` - KPIs, map + live activity, worst five shortages with a
    link to all requests.
  - Stock `/admin/stock` - four totals, an all-centres-by-item table, one card
    per centre with a totals row.
  - Deliveries `/admin/deliveries` - status filter with counts (All, In
    progress, Awaiting confirmation, Confirmed, Expired or cancelled), searchable
    table with date and time per step, proof photo expandable inline.
  - Requests `/shelter` - unchanged.
  - Organisations `/admin/organisations` - verify toggle, centre/shelter counts.
  - Demo tools `/admin/tools` - weather override and reset demo, moved off the
    overview so nobody resets by accident while reading figures.
- **Removed from the admin overview**: the hourly chart, the "tonight at a
  glance" status box (repeated the KPIs), the quick-action tiles (repeated the
  sidebar) and the bottom banner. `LineChart`, `QuickActionTile`, `WinterBanner`
  and `HeroStatus` had no other users and were deleted, with their strings.
- Shortages table now shows catalogue item names instead of ids.
- Mobile bottom bar scrolls sideways when a role has more than four sections.

### Decisions

- **Two read endpoints rather than reusing `GET /centre/stock` N times.** One
  request per page, one place that applies the lab filter.
- **A TRIMMED row shows the returned quantity** (`trimmedQty`), because its live
  `qty` is 0 and "0 x Blanket" tells an admin nothing.
- **Old confirmed claims show "Not recorded"**, not "Not yet" and not a guessed
  time: they were confirmed before `confirmedAt` existed.
- Fixed in passing: the reset toast passed `count` to a string whose placeholder
  is `{{rows}}`, so the row count rendered blank.

### Known issues

- `GET /admin/deliveries` fans out one query per request (as `GET /claims` does
  for an admin). Fine at demo scale; a real network wants an all-claims index.
- `lib/trend.ts` and its test are now unused (the chart is gone). Kept, since
  deleting a passing test was not part of the approved plan.
- Centre, shelter and volunteer screens were not redesigned in this phase.

### Verification

| Check            | Result                                                    |
| ---------------- | --------------------------------------------------------- |
| `npm run verify` | **exit 0** - 421 backend tests, 87 frontend tests         |
| Playwright e2e   | not run in this phase                                     |
| Browser check    | not done; the new pages have not been opened in a browser |

New tests: `admin-views.test.ts` (stock totals match the seed and follow a
claim; a confirmed delivery carries names and all three timestamps; newest
first; Proof Lab excluded), both new routes added to the admin authz table, and
the lifecycle happy path now asserts `confirmedAt` is stored.

## Phase 7.7 - requests: Active / History tabs and a priority filter

### What was built

- `/shelter` (a shelter's "Our requests", and the admin's "Requests") now has
  two tabs with counts: **Active** (Open, Partially covered, Covered) and
  **History** (Completed, Cancelled).
- Active is sorted most urgent first, then by most still missing, and has
  priority chips (All, Critical, High, Normal, Low), each with icon, label and
  count.
- History is newest first (a cancel is dated by `cancelledAt`), with a short
  note that a card opens its deliveries and proof photos.
- The tab and filter live in the URL (`?view=history`, `?priority=CRITICAL`),
  so returning from a request's detail page keeps them.
- An admin's cards show the shelter's name.
- Pure grouping and sorting in `lib/request-views.ts`; no backend change (the
  server already sends every request with its derived status).

### Verification

| Check                       | Result                                       |
| --------------------------- | -------------------------------------------- |
| frontend typecheck and lint | clean                                        |
| frontend tests              | 92 passed (5 new in `request-views.test.ts`) |
| Browser screenshots         | shelter and admin; Active, Critical, History |

### Known issues

- A request counts as Completed only once the shelter has confirmed every unit;
  delivered-but-unconfirmed stays in Active as Covered (by design).
- Pre-existing: an admin's request list includes the Proof Lab shelter's
  request. `GET /requests` returns lab rows to an admin on purpose; not changed.

## Phase 7.8 - seven languages

### What was built

- English (default), Hindi, Bengali, Marathi, Telugu, Tamil and Gujarati.
  Five new bundles (`bn`, `mr`, `te`, `ta`, `gu`), each with every key English has.
- The switcher is a native `<select>` (was two buttons): each language in its
  own script, keyboard and screen-reader correct, the system picker on a phone.
  The choice is remembered on the device; a first visit is English.
- Item names stay in the catalogue (backend): `CatalogItem.names` is an optional
  map of language code to name, seeded for the four items. Task-board rows carry
  `itemNames` so a card needs no catalogue lookup. Missing name: English.
- Fonts: Noto Sans Devanagari, Bengali, Telugu, Tamil and Gujarati via
  `@fontsource`. `unicode-range` means a script's font downloads only when that
  script is on screen. Indic scripts get a taller line height.
- Plurals: the English "s" is added only on an English screen to a Latin noun,
  so Tamil never shows "போர்வைs".
- The request form lists English plus the on-screen language (Hindi on an
  English screen, as before), and English alone when a name is missing.
- "X of Y received" on a request card was hardcoded English; now translated.

### Key decisions

- Numerals stay 0-9 in every language, so figures are easy to check; a test
  rejects native digits in any bundle.
- `nameEn`/`nameHi` kept as they were; the new languages sit in `names`, so no
  existing row, route or test changes shape.

### Verification

| Check                              | Result                                                        |
| ---------------------------------- | ------------------------------------------------------------- |
| backend catalogue/tasks/seed tests | 57 passed (new: every item has a name in each script)         |
| frontend tests                     | 118 passed (bundle parity, script and digits for all six)     |
| e2e `e-language.spec.ts`           | passed: dropdown, Hindi, reload, Tamil board, back to English |
| screenshots                        | Tamil, Gujarati, Bengali, Telugu: fonts render, no tofu       |

### Known issues

- Translations are machine-quality, not by native speakers. Get each one read
  by a native speaker before the demo.
- An existing local database keeps its old catalogue rows (no `names`) until
  "Reset demo data" reseeds it; until then items show in English.
- Pre-existing and NOT translated in any language, Hindi included: the centre
  screens (stock, claims, ledger), Proof Lab, the 404 and error screens, the
  map legend, the weather control and a few toasts. About 120 strings.
- Activity and notification sentences are written by the server in English.

## Phase 7.9 - request cards: clearer status, quieter history

What was built (frontend only, no API change):

- `CoverageBar`: a percentage next to "N of M received". On a cancelled request
  the written-off part of the track is hatched, so it reads as "no longer needed"
  rather than "missing". Legend rows with a 0 are hidden; a request cancelled
  before anything arrived says so in one line instead of three zeros.
- Request card: a status chip with an icon (never colour alone) and a matching
  coloured left edge. Completed and Cancelled cards dim their urgency chip and
  item icon, so live requests stand out. Footer shows "Raised <date>" and, when
  cancelled, "Cancelled <date>", from `createdAt`/`cancelledAt`. The bare arrow
  became a "View details" link.
- New strings `coverage.cancelledBeforeArrival`, `requests.cancelledOn`,
  `requests.viewDetails` in all seven languages.

### Verification

| Check            | Result                                                  |
| ---------------- | ------------------------------------------------------- |
| `npm run verify` | passed: backend 422 tests, frontend 118 tests, lint, tsc |
| screenshots      | Active and History tabs as shelter-demo, rendered       |

### Known issues

- `CoverageBar` is shared with the request detail page, which gets the same
  changes; not screenshotted there.
- New translations are machine-quality, like the rest of Phase 7.8.
- E2E suite not re-run for this change (no spec asserts on the card text).

## Phase 7.6 (pre-flight) - blockers fixed before Phase 8

The brief called this "Phase 7.6". The heading carries "(pre-flight)" so that it is not
confused with the earlier "Phase 7.6 - admin" entry above. It answers
`docs/PREFLIGHT_REPORT.md`, whose original verdict was NOT READY. Every finding and its
status is listed in `docs/BUGS.md`. No new features and no AWS commands. Each fix was
written as a failing test first. The failing output is quoted in PREFLIGHT_REPORT.md §0.

### What was fixed

- **B1, forgeable tokens on AWS.**
  - `http/compose-auth.ts` chooses the token verifier from `APP_ENV`. Locally it is the
    demo HS256 verifier, which warns when it uses the published default secret.
  - On AWS it requires an injected external verifier, and refuses to start without one or
    when handed the demo one.
  - `buildApp` also refuses a demo verifier when `APP_ENV` is not local.
  - `POST /auth/demo-login` is not registered on AWS.
  - `config.ts` fails at startup when `APP_ENV` is not local and `DEMO_JWT_SECRET` is
    missing or equals `local-dev-only-not-a-secret`.
  - The `Auth` port gained `kind: 'demo' | 'external'`.
- **B3, stale or unpinned stock moves.**
  - On the Db port, `get` is strongly consistent by default, with an opt-out.
  - A base-table `query` can ask for a consistent read. A consistent read on a GSI is
    refused instead of failing at runtime on AWS.
  - Every lifecycle transition pins `status AND qty` in the transaction (`pinned()`), and
    so does expiry.
  - When a pinned write fails, the code re-reads and retries, at most 3 times. It never
    re-applies the old quantity.
- **S2, Proof Lab reset.**
  - The stock read is consistent.
  - The stock write is conditional on `lab = true` and on the `available` and `reserved`
    values that were read.
  - Each claim delete is conditional on the status that was read.
  - It retries when it hits a conflict, or when GSI2 lags behind the stock row.
  - It refuses to send more than 100 operations in one transaction.
- **S3, existence leak.** Another centre or shelter, named by id in the query or body,
  now gets 404 `CENTRE_NOT_FOUND` / `SHELTER_NOT_FOUND`. The response body is
  byte-identical to the one for an org that does not exist. Before, it got 403.
- **B2, sign-off artefacts.**
  - `docs/AUTH_MATRIX.md` lists all 33 routes for 5 callers, as 44 probe rows.
  - `test/auth-matrix.test.ts` compares Fastify's real route table with the matrix, fires
    every row as every caller, and checks that on AWS only the 2 local-only rows are
    absent.
  - It was mutation-checked by removing a role guard and by adding an unlisted route.
    Both made the test fail, and both mutations were reverted.
  - `docs/BUGS.md` was created.
- **S4, demo reset.** `ALLOW_DEMO_RESET` now defaults to true when `APP_ENV=local` and to
  false on AWS. `.env.example` sets it to true. The README no longer claims that a `.env`
  file is loaded, because nothing loads one.
- **S9.** i18next went from 24 to 26.7.2. react-i18next 15.7.4 accepts it, so it was not
  upgraded.
- **S10.** `.gitignore` now ignores `.env.production`, `.env.aws`, `.env.*.local`,
  `.aws-sam/` and `samconfig.local.toml`.
- **N4.** Request logs redact `signature`, `token` and S3 `X-Amz-Signature`,
  `X-Amz-Credential` and `X-Amz-Security-Token` (`redactUrl` in `http/app.ts`).

### Key decisions

- On AWS the app **refuses to start** until Phase 8 injects a Cognito verifier. Tests use
  an RS256 stand-in (`makeExternalTestAuth`) as the external verifier.
- `/lab/reset` stays open to **admin and volunteer**, because the volunteer Proof Lab page
  resets the lab. The matrix documents this as a deliberate exception. The write is
  limited to lab rows by its conditions.
- A real `DEMO_JWT_SECRET` is required on AWS, even though the demo verifier is never used
  there. This was requested in the brief.
- Wrong role gets 403. Another org's resource, addressed by id, gets 404. A route that
  acts on the caller's own org gets 403 for the wrong role.
- **Existing tests changed by policy, not weakened:**
  - `authz.test.ts`: 4 assertions changed from 403 to 404 to follow the rule above, and 1
    test was added (another org and a missing org get identical bodies).
  - `config.test.ts`: "defaults ALLOW_DEMO_RESET to off, everywhere" became "on locally,
    off on AWS". It still checks that an explicit value wins in both directions.
  - Two AWS fixtures in `config.test.ts` gained a real `DEMO_JWT_SECRET`.

### Verification

| Check                                  | Result                                                                                       |
| -------------------------------------- | -------------------------------------------------------------------------------------------- |
| `npm run verify`                       | exit 0: typecheck ×3, e2e typecheck, lint; **backend 41 files / 462 passed**, **frontend 14 files / 118 passed**, 0 skipped |
| Playwright E2E                         | 6 passed                                                                                     |
| 20 parallel claims ×5 invocations      | 25/25 rounds `201=1 409=19 other=0`                                                          |
| Stock races (standalone)               | 8/8, 4 races × interleaved + concurrent × 20 rounds = 160 rounds, books checked each round   |
| Auth matrix mutation check             | both mutations failed the test; reverted; 4/4 pass                                           |
| `npm audit --omit=dev`                 | **0 vulnerabilities** (was 1 moderate, i18next)                                              |
| `npm audit` (incl. dev)                | 3 dev-only (2 critical, 1 moderate: vitest/tinypool); `npm ls vitest --omit=dev` is empty   |

### Still open, deferred to Phase 8

- **S5:** `CORS_ORIGIN` still defaults to `http://localhost:5173` and is not rejected on
  AWS. Set it to the real CloudFront origin and make config refuse the default.
- **S6:** the weather override lives in process memory, and `WEATHER_MODE` defaults to
  `mock` on AWS. On Lambda an override reaches only one warm instance. It needs to be
  stored in DynamoDB.
- **S7:** the proof photo magic-byte check exists only in the local storage adapter. The
  S3 adapter needs a content-length-range (presigned POST) and a ranged-GET type sniff.
- **S11:** there is no AWS wiring yet. That means no Cognito verifier or frontend client,
  no S3, SNS or EMF adapters, no Lambda handler, and no EventBridge job handlers. `server.ts`
  still builds local storage and node-cron. `composeAuth` is the seam for Cognito.

### Other open items (accepted, not Phase 8 blockers)

- **S1:** `npm run seed` on a table that holds claims breaks rule 8. Use `npm run reset`
  instead.
- **S8:** the task board does unbounded `REQ_ALL` reads per poll, and two admin views fan
  out one query per request.
- **N1–N3, N5–N8:** see `docs/BUGS.md`.

### Known issues

- Check A1 still fails until this change is committed and tagged `v1.1-local`. The tag is
  left to the owner.
- The C6 re-check was done through Fastify inject against real DynamoDB Local. The
  live-server browser walkthrough was not repeated.
- Running the stock-race suite inside the full `verify` takes about 25 minutes, because
  every test file shares one DynamoDB Local. On its own it takes about 11.5 minutes.

## Phase 8 - AWS-ready (adapters, SAM template, scripts, Cognito frontend). NOT deployed

Nothing was created, changed or deleted on AWS. `sam deploy` was never run, and the AWS
CLI is not installed. The deploy is `docs/DEPLOY_STEPS.md`, which the owner runs.

### What was built

- **`src/composition.ts`** is the only file that knows both adapter sets, chosen by
  `APP_ENV`. `http/server.ts` (local) and `lambda/runtime.ts` (AWS) both call it.
- **`adapters/shared/`:** code used by both sides, moved with `git mv`. It holds the
  DynamoDB adapter (same code, no endpoint on AWS, consistent `get` by default), table
  setup, weather, clock, ids, the proof byte sniff, and the new DynamoDB-backed weather
  override. The `adapters/local/*` files re-export it.
- **`adapters/aws/`:**
  - `cognito-auth.ts`: aws-jwt-verify on the ID token. `sub`, exactly one of the four
    groups (else 403 `NO_ROLE`), and `custom:orgId`. Plugged in through `composeAuth`.
  - `storage.ts`: S3 presigned PUT/GET with the signed content type. `head()` does
    HeadObject plus a ranged-GET magic-byte sniff (S7).
  - `notifier.ts`: the in-app row always, plus SNS for SHORTAGE and CLAIM_EXPIRED; SNS
    failures are logged and swallowed.
  - `emf-metrics.ts`: CloudWatch EMF on stdout.
- **`lambda/`:** the API handler (`@fastify/aws-lambda`, payload v2, one Fastify per warm
  instance) and 3 job handlers calling the same core jobs.
- **Config (zod):**
  - On aws, these are required: `CORS_ORIGIN` (S5), `COGNITO_USER_POOL_ID` (must be in
    `AWS_REGION`), `COGNITO_CLIENT_ID`, `PROOF_BUCKET` and `ALERT_TOPIC_ARN`.
  - `WEATHER_MODE` defaults to live on aws and mock locally (S6).
  - New: `WEATHER_OVERRIDE_MINUTES` and `METRICS_NAMESPACE`.
  - `loadSeedConfig()` for the scripts. `DEMO_PASSWORD` is checked, and its value is
    never echoed.
- **Lint:** new rules. `adapters/shared` may not import local or aws code. `lambda/`
  reaches adapters only through `composition.ts`. Neither reads `process.env`.
- **Core:** only the approved changes.
  - The one line `metrics.count('ClaimRetries', 1)` in claim.ts's retry branch.
  - `SeedOptions.userIds.lab`.
  - `LAB_NOT_SEEDED`.
  - `findLabVolunteerId` and `labBurst` in lab.ts. `labBurst` fires N claims through
    the unchanged `createClaim`.
- **Route:** `POST /admin/lab/burst` (admin only) runs the Proof Lab's 20 claims inside one
  Lambda, for an account with a low Lambda concurrency quota. Added to
  `docs/AUTH_MATRIX.md`.
- **`template.yaml`:**
  - Table: 4 GSIs, PITR, TTL.
  - S3: private, SSE, TLS-only, CORS, 30-day lifecycle.
  - SNS topic with an email subscription.
  - Cognito: 4 groups, `orgId` read-only, admin-create-only, no client secret,
    1 h / 30 d tokens.
  - HTTP API: JWT authorizer, `/health` public, throttle 100/50.
  - 4 Lambdas: Node 22, arm64, esbuild.
  - 3 EventBridge Scheduler jobs, with **no reserved concurrency**.
  - Per-function least-privilege IAM. Scan and BatchWrite are granted only when
    `AllowDemoReset=true`.
  - 14-day logs, a dashboard, and an API error alarm.
  - A Secrets Manager `StorageSigningSecret`.
  - Outputs, plus `AlertTopicArn`.
- **Scripts:**
  - `outputs-to-env.ts` writes `.env.aws` and `frontend/.env.production`.
  - `seed-aws.ts`: 4 demo users plus `lab-runner`, idempotent, refuses a table that holds
    claims (S1).
  - `reset-aws.ts` (`--yes` required).
  - `proof-lab-aws.ts`: browser-style burst, or `--server`.
- **Frontend:**
  - `CognitoAuthClient` (amazon-cognito-identity-js v10) behind `AuthClient`, chosen by
    `VITE_AUTH_MODE`. Tokens are kept in sessionStorage and refreshed 5 minutes before
    expiry; a revoked refresh signs out.
  - `labToken()` signs `lab-runner` in on a separate in-memory session.
  - Sign-out now also clears the react-query cache.
  - The "Try as ..." buttons use the `demo-<role>` Cognito users.
  - `frontend/.env.example`, `vite-env.d.ts`, `amplify.yml`.
- **Docs:** `docs/AWS_EXPLAINED.md`, `docs/DEPLOY_STEPS.md`, BUGS.md (S1, S5, S6, S7,
  S11, plus P8-1 to P8-5), DATA_MODEL.md (`WXOVR#` row), `.env.example`.

### Key decisions (owner's answers to the plan)

1. `DEMO_JWT_SECRET` is optional on aws; the published default is still refused.
2. `VITE_DEMO_PASSWORD` is in the Amplify build. It is a throwaway, public by design,
   never to be reused.
3. The one-line `ClaimRetries` metric in core.
4. `nodejs22.x`, esbuild target node22.
5. SAM CLI 1.175.0 installed with winget. The AWS CLI is not installed. Credentials were
   not configured.
6. Proof Lab on AWS uses the 5th user `lab-runner`, plus the server-side burst route.

- No reserved concurrency on any Lambda. The expiry job is idempotent through conditional
  transactions, as the template comment says.
- The lab reset and the burst use only GetItem, Query and TransactWriteItems, so both
  work with `AllowDemoReset=false`. This is stated in the IAM comments.

### Existing tests changed (none weakened)

- `auth-env.test.ts`:
  - "throws on AWS when DEMO_JWT_SECRET is missing" was rewritten as "does not need
    DEMO_JWT_SECRET on AWS; default still refused" (approved, answer 1).
  - The forged-HS256-token test's logic is unchanged. Its exact route count went from
    29 to 30 because of the new `/admin/lab/burst`, which it now also probes.
  - The aws fixture gained the new required variables.
- `auth-matrix.test.ts`:
  - Its body moved into `auth-matrix-suite.ts`, so it runs in local mode and, in
    `auth-matrix-aws.test.ts`, with real-format Cognito tokens.
  - The exact route count went from 33 to 34.
  - In aws mode only 3 local-only rows are skipped (demo-login and the unsigned
    local-storage rows), and the list is asserted.
- `config.test.ts`: two aws fixtures gained the new required variables (additive).
- `storage-contract.ts`:
  - Optional `capabilities` for S3: no time travel, bad bytes caught at DELIVERED, and
    403 on a content-type mismatch. Its defaults are the local behaviour, so the local
    run asserts exactly what it did before. The local suite is still 15/15.
  - The tamper regex became case-insensitive, so it also finds `X-Amz-Signature`.
  - Added: the mismatch case also asserts that nothing was stored.
- `backend/tsconfig.json`: `rootDir` is now `..`, so the S1 test can type-check
  `scripts/lib`. This is type-check only (noEmit).

### New tests

`config-aws`, `cognito-auth` (17), `weather-override`, `storage-s3` (18, including
DELIVERED through the real app), `claim-retry-metric`, `lab-burst`, `notifier-aws`,
`emf-metrics`, `lambda` (9), `scripts-aws` (12), `auth-matrix-aws`, `db-aws` and
`storage-aws` (both behind `RUN_AWS_TESTS=1`, skipped by default and never run).
Frontend: `CognitoAuthClient.test.ts` and `AuthContext.test.tsx`.

- **Written before their code and seen failing first:** S5, S6, S7, the Cognito
  verifier, the ClaimRetries metric, lab burst and the frontend auth tests.
- **Written first, but no separate red run captured:** `notifier-aws` and `emf-metrics`.

### Verification

| Check | Result |
| --- | --- |
| `npm run verify` (APP_ENV=local) | exit 0. Backend **52 files passed, 2 skipped / 569 passed, 4 skipped**. Frontend **16 files / 133 passed** |
| `sam validate --lint --region ap-south-1` | `template.yaml is a valid SAM Template`, exit 0 |
| `sam build` | `Build Succeeded`, 4 functions |
| API Lambda bundle | **2.14 MiB zipped** (9.37 MiB unzipped, sourcemap included); each job 1.26 MiB zipped |
| Offline smoke of the built `api.mjs` | `/health` 200 `env:"aws"`; `/tasks` 401; `/auth/demo-login` 404; `/local-storage/*` 404 |
| Production build with `VITE_AUTH_MODE=cognito` | builds; no `global` shim needed |
| `npm audit --omit=dev` | 0 vulnerabilities |
| 20 parallel claims ×5 | 5 invocations × 5 rounds = **25/25 rounds `201=1 409=19 other=0`**, available 0, reserved 10, remaining 10/20 every round |
| Playwright E2E | **6 passed** (2.1 min), unchanged suite |

The first `npm run verify` attempt **failed**: 21 tests in 8 files, mostly timeouts.
`sam build` was running at the same time against the same machine and DynamoDB Local.
- One failure was real: the forged-token test's pinned count (fixed above).
- One was a rule 8 assertion in `stock-races (b) concurrent`, directly after its
  interleaved twin timed out at 600 s. All 7 affected files then passed alone (60
  passed, 2 skipped, stock-races 8/8), and the full verify passed when re-run without
  other load.
- Recorded here because a timed-out race test keeps writing to the shared tables.

### Not verifiable without an AWS account

- Real Cognito tokens and JWKS, the HTTP API JWT authorizer and its 401 body.
- S3 presigned URLs and bucket CORS against the real service.
- EMF lines with `LogFormat: Text` turning into metrics, and the dashboard widgets.
- SNS email delivery.
- EventBridge Scheduler invoking the jobs.
- IAM least privilege (an AccessDenied would only show at runtime).
- The Amplify monorepo build, the SPA rewrite, and the Lambda concurrency quota.
- `db-aws` and `storage-aws` exist for this and are run with `RUN_AWS_TESTS=1`.

### Known issues

- P8-1: a presigned PUT does not cap the upload size.
- P8-2: the in-app `/admin/reset-demo` on aws reseeds with local ids; use `reset:aws`.
- P8-3: API Gateway's 401 body differs from the app's.
- P8-5: an unused `STORAGE_SIGNING_SECRET` costs about USD 0.40 a month.
- See `docs/BUGS.md`.
- Suggested tag after review and commit: **`v1.2-aws-ready`**. Not committed, not tagged.

## Phase 8.1 - fixes from the owner's template review. NOT deployed

### What changed

1. **S3 missing objects (P8-7).** The API role gets `s3:ListBucket` on the proof bucket,
   with condition `s3:prefix` `proofs/*`. `S3Storage.head()` treats 403 and 404 alike as
   "object missing", on the HeadObject and on the sniff GET. Any other error still
   throws.
   - The conditioned ListBucket may not turn a missing-key 403 into 404, because
     HeadObject carries no prefix. The adapter's 403 handling covers that.
   - Trade-off: a real permission bug now looks like a missing photo (PROOF_REQUIRED),
     not a 500.
2. **Checksums (P8-6).** New `createS3Client` with `requestChecksumCalculation` and
   `responseChecksumValidation` = `WHEN_REQUIRED`.
   - Checked by hand before the fix: on SDK 3.1193, a default client's presigned PUT
     carries `x-amz-checksum-crc32` and `x-amz-sdk-checksum-algorithm`; with the setting,
     neither.
   - The S3 tests' helper now builds its client with `createS3Client`, so every S3 test
     presigns as the Lambda does.
3. **Reset keeps the ids (P8-2).** `POST /admin/reset-demo` reads the demo USER rows
   (`readSeededUserIds` in `core/seed.ts`) before the wipe and passes them as
   `SeedOptions.userIds`, including `lab`.
   - It picks one sample user per role, plus the lab-flagged volunteer as `lab`. It
     ignores the fixed second volunteer, and it refuses to guess on duplicates.
   - Locally the ids are the defaults, so local behaviour is unchanged. `npm run
     reset:aws` is unchanged.
   - Template comment and DEPLOY_STEPS: `AllowDemoReset` is meant to be `true` on the
     judged demo stack (sample data only). The parameter default stays `false`.
4. **DynamoDB encryption.** `SSESpecification` removed from the table; DynamoDB's
   default encryption at rest (AWS-owned key) applies.
5. **API timeout.** The API Lambda `Timeout` is 25 s (HTTP API cuts integrations at
   30 s). The jobs keep 60 s.
6. **Amplify Node version.** `amplify.yml` preBuild runs `nvm install 22`,
   `nvm use 22` and `node --version`; everything else is unchanged.
   - Vite **6.4.6** requires Node `^18.0.0 || ^20.0.0 || >=22.0.0`.
   - amazon-cognito-identity-js 10.0.3 requires `>=20`.
   - So 22 satisfies both.

### Tests (written first, seen red)

- **`test/reset-demo-ids.test.ts` (4, new, non-default UUID ids):** red before the fix.
  The route test failed on the real behaviour (it reseeded the default ids), and the 3
  `readSeededUserIds` tests failed on the missing function.
- **`test/storage-s3.test.ts` (+5):**
  - Checksum config, and no `x-amz-checksum*` / `x-amz-sdk-checksum*` param in a
    presigned PUT.
  - 403 on HeadObject means missing.
  - 403 or 404 on the sniff GET means missing.
  - Other errors still throw (this one passed before the fix, as it should).
- One lint fix: a type-only import of `S3Client` in that file.

### Verification

| Check | Result |
| --- | --- |
| `npm run verify` (alone) | exit 0. Backend **53 files passed, 2 skipped / 578 passed, 4 skipped**. Frontend **16 / 133 passed** |
| `sam validate --lint --region ap-south-1` | valid SAM Template, exit 0 |
| `sam build` | Build Succeeded, 4 functions. The built template has `Timeout: 25` and ListBucket; `api.mjs` contains `WHEN_REQUIRED`. API bundle 2.14 MiB zipped (9.38 MiB unzipped) |
| 20 parallel claims ×5 | **25/25 rounds `201=1 409=19 other=0`** |
| Playwright | **6 passed** (1.2 min) |

### Still not verifiable without AWS

Whether S3 really answers 404 with the prefix-conditioned ListBucket, a real browser
PUT to a presigned URL (P8-6 is proven by URL inspection only), and the Amplify build
with nvm. The rest of the Phase 8 list still applies.

## Phase 9 - go live on AWS and verify (stack `winterrelief`, ap-southeast-2)

Every item's real result, with evidence: **`docs/CUTOVER_CHECKLIST.md`**. Findings:
`docs/BUGS.md` "Phase 9 findings" (P9-1 to P9-6).

### What was built or changed
- **Region (P9-2):** the project account's SCP allows only ap-southeast-2. `resolveRegion`
  (`--region` > `samconfig.toml` > `AWS_REGION`, no default) in `outputs-to-env`;
  `AWS_REGION` required when `APP_ENV=aws`; the `RUN_AWS_TESTS` suites refuse without it;
  DEPLOY_STEPS moved to ap-southeast-2. `samconfig.toml` gitignored, `samconfig.toml.example`
  added (no email).
- **`scripts/smoke-aws.ts` (new, `npm run smoke:aws [-- --origin <url>]`) and
  `scripts/lib/live-api.ts`:** 30 checks on the live API (flow, auth edges, presigned URL
  shape, S3 PUT, CORS for an allowed and a refused origin). Exits 1 on any FAIL.
- **`scripts/proof-lab-aws.ts`:** `--runs N`, lab reset per run, prints 201 / 409 / other,
  final lab stock, remaining and the conflictsPrevented change.
- **CORS preflight (P9-1, found live):** `template.yaml` adds `OPTIONS /{proxy+}` with no
  authorizer; before it every browser preflight was 401.
- **Proof Lab on AWS (P9-4):** `POST /admin/lab/burst` open to volunteers as well as admins
  (AUTH_MATRIX row changed, owner decision); the page defaults to that server-side burst
  when signed in through Cognito ("20 simultaneous claims, executed inside one Lambda
  against real DynamoDB"); the browser-parallel path stays the local default and an option,
  and says why it may 503 on AWS. Server-path rows show the domain code, not an invented 409.
- **`storage-aws.test.ts` (P9-3):** uses the production `createS3Client`.

### Key decisions (owner)
- Demo and video use the server-side burst; path (a) numbers are reported, not hidden.
- Duplicate shortage email accepted (P9-5); notifier unchanged.
- One test deploy (`ClaimTtlSeconds=120`, `ShortageWaitMinutes=2`), reverted by the final
  CORS deploy with `--save-params`.

### Tests added (red first unless noted)
- `scripts-aws.test.ts`: `resolveRegion` (4), live-api helpers (3, incl. the production
  client presigning on the regional host with no checksum params).
- `config-aws.test.ts`: `AWS_REGION` required on AWS (1 red; 2 guards).
- `lab-burst.test.ts`: "is admin only" rewritten to the new rule: volunteer 200 still as
  the lab volunteer (red before), shelter/centre 403, anonymous 401.
- `lambda.test.ts`: preflight without a token through the real Lambda handler (passed first
  time: it guards the app side; the live smoke proves the route).
- `frontend/src/pages/ProofLabPage.test.tsx` (3): Cognito = one burst call, 0 `POST /claims`,
  no lab token (2 red before); local = 20 browser claims; the option switches path.

### Verification
| Check | Result |
| --- | --- |
| `npm run verify` | exit 0; backend 590 passed / 4 skipped; frontend 147 passed (with 9.1) |
| Live smoke | 29/30 (preflight 401) > 30/30 > 30/30 from the Amplify origin |
| Proof Lab (b) / (a) | 5/5 / 1/5 (38 × 503 = 38 Lambda throttles, quota 10) |
| Contract tests on AWS | 36/36, cleanup confirmed |
| Jobs, IAM | 3 invokes OK, 0 AccessDenied |
| Expiry / shortage | PASS / PASS on AWS (inbox: owner) |

### Known issues
- Amplify builds with its own spec, not `amplify.yml` (the build passes); SPA rewrite not
  yet added (deep links 404). Both console steps for the owner (CUTOVER_CHECKLIST 10b, 10c).
- Browser click-through on the Amplify URL not run.
- Lambda concurrency quota 10: path (a) 503s (mitigated by the page default).
- Live data holds smoke/test rows and conflictsPrevented 152: reset before the video.

## Phase 9.1 - Amplify deploy fix (EMFILE). NOT committed

### The failure

Amplify's build stopped in `vite build` with `[vite:css] [postcss] EMFILE: too many open
files ... noto-sans-gujarati-symbols-400-normal.woff` (`Promise.all (index 70)`). It built on
Windows, which has no such open-files limit.

- `index.css` imported each fontsource package's per-weight file (`400.css`), which pulls
  **every** subset of that font, woff2 + woff: **166 font `url()`s**, all opened at once by
  Vite's CSS url resolution. A build emitted **161 font files (2.95 MB)**.
- The same limit also broke Rollup's module loading: in a Linux repro at 1024 open files the
  first EMFILE was on `lucide-react/dist/esm/icons/lamp.js`, another run failed to resolve
  `amazon-cognito-identity-js`. Same cause; whichever file comes first.

### Why the other scripts are there

The app ships 7 UI languages (`frontend/src/i18n/locales`: en, hi, mr, bn, te, ta, gu, commit
`9cc3dc5`). Each Indian script has its own Noto Sans face so no language falls back to a
mismatched or missing system font. Kept (owner decision, option B).

### Font stack vs AGENTS.md

AGENTS.md says "Inter font". The stack is **Plus Jakarta Sans Variable first**, Inter second:
Jakarta (variable, Latin + Latin-ext + Vietnamese + Cyrillic-ext, every weight) draws all Latin
text, so Inter is only a fallback for a glyph Jakarta lacks. Kept as it is (owner decision);
recorded here so the difference is deliberate, not drift.

### What changed

1. **`frontend/src/fonts.css` (new):** 17 `@font-face` rules, one per face the UI uses:
   Inter Latin 400/700; Noto Sans Devanagari, Bengali, Telugu, Tamil, Gujarati, each its own
   script subset at 400/600/700. **woff2 only.** Each rule copies fontsource's own
   `unicode-range` for that subset.
   - Not fontsource's `<subset>-<weight>.css` files: those carry **no `unicode-range`**, so a
     browser would download every fallback face in the stack to look for a glyph (a Tamil
     page would fetch Inter, Devanagari, Bengali and Telugu first). Found by the new test.
   - `index.css` imports Plus Jakarta Sans and `./fonts.css`; the stack is unchanged.
2. **`frontend/vite.config.ts`:** `build.rollupOptions.maxParallelFileOps: 64` (default 1000).
3. **`amplify.yml`:**
   - First commands: `echo "amplify.yml (repo) in use"`, `node --version`, `npm --version`
     (proof in the Amplify log that the file is used), then
     `ulimit -n 65536 || ulimit -n "$(ulimit -Hn)" || true`.
   - Install: `npm ci --workspace frontend --include-workspace-root --no-audit --no-fund`.
     The old `--include-workspace-root=false` left out the root devDependencies, so
     `tsc` was missing (`sh: 1: tsc: not found`).
4. **`docs/DEPLOY_STEPS.md`:** `AMPLIFY_MONOREPO_APP_ROOT=frontend`, how to tell from the log
   whether `amplify.yml` is used, and what to clear if not.

### Amplify did not use `amplify.yml`

The Amplify log ran `npm install` and `npm run build`: none of `amplify.yml`'s commands
(no nvm, no `node --version`, no `npm ci`). Amplify used its own build spec. See
DEPLOY_STEPS section 6 for what to check (monorepo root `frontend`,
`AMPLIFY_MONOREPO_APP_ROOT`, no console override). With the new first lines the next log
shows at once which spec ran.

### Evidence

| Check | Before | After |
| --- | --- | --- |
| Font files in `dist` (local build) | 161 (82 woff2 + 79 woff), 2,950,692 bytes | **20** (woff2), 672,908 bytes |
| Font `url()`s resolved by Vite | 166 | 21 (Jakarta 4 + fonts.css 17) |
| `unicode-range`s in the built CSS | per subset | 21, one per face |
| Linux, `docker run --ulimit nofile=1024:1024 node:22`, repo piped in (no bind mount), the `amplify.yml` commands verbatim from `frontend/` | `EMFILE ... inter-latin-400-normal.woff`, exit 1 (source `origin/main` b0629f8) | `built in 7.53s`, 20 font files, exit 0 |
| Same source at the default limit (1,048,576) | builds (8.71 s) | builds |

Install line, Linux, node 22.24.0, open files 1024, repo inside the container:

| Install | npm 10.9.9 | npm 11.2.0 | Packages | `tsc` | Build after |
| --- | --- | --- | --- | --- | --- |
| `npm ci` (root, all workspaces) | ok, 32 s | ok, 14 s | 439 (backend's too) | yes | ok |
| **`npm ci --workspace frontend --include-workspace-root`** (chosen) | ok, 15 s | ok, 11 s | 337 | yes | ok |
| old `... --include-workspace-root=false` | `tsc: not found` | | | no | fails |

Test: `frontend/src/test/fonts.test.ts` (11): every UI language has a mapping; only Jakarta
and `./fonts.css` are imported; each face is fontsource's own woff2 with fontsource's own
`unicode-range`; the url() count stays <= 25; Inter is 400/700 behind Jakarta; and for each
of hi, mr, bn, te, ta, gu the family is in the stack at 400/600/700 and its `unicode-range`
covers **every** script character in that language's translation file. jsdom cannot render
glyphs, so this pins the CSS contract the browser uses to pick a font. Against the old
`index.css` it fails (1 of 11; the rest read the new `fonts.css`). One run failed to collect
("Vitest failed to find the runner") and passed unchanged on re-run.

### Known issues / caveats

- **npm `Exit handler never called!`** crashed every `npm ci` in the first repro, which ran
  from a Windows bind mount with Docker's network up but very slow. With the repo copied
  into the container it did not happen again (8/8 installs ok). But Docker's network was
  down by then (`getaddrinfo EAI_AGAIN`, also with `--dns 1.1.1.1`), so those installs ran
  `--offline` from the npm cache: the crash is gone, but whether the bind mount or the
  flaky network caused it is not separated.
- npm 11 in the repro was the host's npm 11.2.0 copied into the container (no network to
  install it); Node was the container's 22.24.0.
- The `ulimit` guard cannot raise the soft limit above the hard limit (Docker's 1024 hard
  limit: "Operation not permitted", build continues). The code changes are the fix.

## Phase 10 - self sign-up with email code and admin approval. NOT committed

Centres, shelters and volunteers can now sign up themselves. The seeded demo
accounts are unchanged and still sign in with one click.

### The flow

1. **Sign up** (`/signup`): pick a role, then one form with everything the admin
   needs: name, phone, area, a map pin; for a centre or shelter also the
   organisation's name and full address; email and password.
2. **Confirm the email** with a 6-digit code. On AWS Cognito emails it; locally
   there is no mail server, so the code is shown on screen and in the API log
   (`[local email] ...`).
3. **Waiting for approval** (`/pending`): the account is signed in but has no role.
   Every API route except `/registrations/me` and `POST /registrations` answers
   403 `NO_ROLE`. The page checks every 15 s. Every admin gets an alert.
4. **Admin, Sign-ups page** (`/admin/registrations`): Waiting / Approved / Rejected
   tabs, every detail with a map link. **Approve** creates the user (and for a
   centre or shelter a new verified org) in one transaction, then gives the role
   in Cognito. **Reject** takes an optional reason that the person sees.
5. **Approved**: the waiting page refreshes the token and opens the app. From then
   on the user is scoped to their own org exactly like the demo users (role and
   org come only from the token). **Rejected**: they see the reason and can
   correct the form and apply again (owner choice: re-application allowed).

### What was built

- Backend
  - `core/registration.ts`: submit, approve, reject, list.
  - Ports `Directory` (grant role + org) and `Auth.identify` (who, for a token
    with no role yet).
  - Adapters: `CognitoDirectory` (AdminUpdateUserAttributes, then
    AdminAddUserToGroup) and `LocalDirectory`. `LocalAccounts`: email + scrypt
    password + hashed 6-digit code (10 min, 5 tries), local only.
  - Routes: `/registrations/me`, `POST /registrations`, `/admin/registrations`
    (+ approve, reject), and `/auth/local/{signup,resend,confirm,login,refresh}`,
    which are registered only on `APP_ENV=local`.
  - Six error codes: `REGISTRATION_NOT_FOUND`, `REGISTRATION_EXISTS`,
    `REGISTRATION_DECIDED`, `ALREADY_HAS_ROLE`, `EMAIL_NOT_VERIFIED`, `DIRECTORY_FAILED`.
- `POST /admin/reset-demo` now keeps real people's sign-ups, local accounts, users
  and orgs (`accountsToKeep`); it still wipes and reseeds everything else.
- `template.yaml`
  - Self sign-up on (`AllowAdminCreateUserOnly: false`), email auto-verified
    with a code, recovery by verified email.
  - The client may read `email`, `email_verified` and write `email`.
  - API Lambda gets `CognitoRoleGrant` (two actions, this pool only).
  - No `UsernameAttributes` change, so the pool (and the seeded users) is
    updated in place, not replaced.
- Frontend
  - Sign-up pages: `SignUpPage`, `PendingPage`, `AdminRegistrationsPage`.
  - Components and helpers: `LocationPicker` (tap the map or use my location),
    `AuthFrame`, `lib/signup.ts`.
  - Auth: `AuthClient.accounts` (Cognito and local), the waiting state in
    `AuthContext` and `RequireAuth`, and an email + password form on the login page.
  - All new text in the 7 languages.

### Key decisions

- **No role until approved, enforced by the server.** A role-less token is
  refused everywhere except the two sign-up routes; the UI only reflects it.
- **Org ids are generated by the server** (`org-<ulid>`), never typed by the user.
  Org name, address and pin come from the form the admin approved.
- **Approval order: DynamoDB first, Cognito second.** If Cognito fails the admin
  sees 502 `DIRECTORY_FAILED`, and approving again repeats only the Cognito step.
- **Two admins at once**: the second gets 409 `REGISTRATION_DECIDED`.
- **Admins cannot sign up**: the role is not in the form schema (strict zod).

### Tests added

- `backend/test/registration.test.ts` (26): local accounts (code, wrong code,
  expiry, attempts, password), the waiting rules, approval (own-space checks,
  centre stock, volunteer, retry after a directory failure, the approve/reject
  race, admin only), rejection and re-application, reset keeps real accounts,
  Cognito `identify` and directory unit tests.
- Auth matrix: 10 new rows, plus a `pending` probe (`docs/AUTH_MATRIX.md`).
  Route count 34 -> 44 locally; on AWS the 5 `/auth/local/*` rows are local only.
- `auth-env.test.ts`: forged HS256 admin token is 401 on every protected AWS
  route; the exact count moves 30 -> 35 (the 5 new shared routes).
- `lambda.test.ts`: AWS wires `CognitoDirectory` and no local accounts; local
  wires `LocalDirectory` and local accounts.
- Frontend: `lib/signup.test.ts` (10) and 5 Cognito sign-up tests in
  `CognitoAuthClient.test.ts`.

### Test-suite timing (honest note)

- The first full run after these changes: 610 passed and 6 failed.
  - 1 real failure: the exact route-count pin above. Fixed by updating the
    count, and all 35 routes are still probed.
  - 5 timeouts: the local auth matrix hit its 900 s budget (one wipe+reseed per
    row; rows went 34 -> 44), and 4 unrelated tests hit 30 s while the shared
    DynamoDB Local was busy. Each of those 4 files passes alone (admin 18/18,
    shortages 12/12, lab burst 8/8, seed 11/11).
- Fixes:
  - The matrix budget now scales with its rows (30 s a row, never under 15 min).
  - The registration tests wipe the table once per test instead of twice.
- No assertion was changed or removed.

### Verification (real output)

- Typecheck and lint: clean (backend, frontend).
- Frontend: **19/19 files, 162/162 tests**, the i18n checks for all 7 languages
  included.
- Backend, full `npm run verify`, run 2: **613 passed, 3 failed**, 4 skipped (AWS-only).
  - `auth-matrix` (local): a real bug in my new probe (the resend row sent the
    code as the email). Fixed. On re-run all 44 rows give every caller the
    documented status.
  - `lifecycle` 6a (`beforeEach` reset over 60 s) and `stock-races` (d) (over 600 s):
    timeouts in files this phase did not touch.
- Re-run of those three files together: matrix passed, stock-races passed 8/8,
  and lifecycle failed 1 test (6f2), again a 60 s `beforeEach` timeout.
- A/B check, `lifecycle.test.ts` alone, nothing else running:
  - last commit: 81.6 s, then 68.9 s;
  - this phase: 75.0 s;
  - 20/20 passed every time.

  So the new code is not slower. The timeouts come from 4 heavy files sharing
  one DynamoDB Local: under that load the same file took 444 s.
- One reset costs about 5 s here; keeping the real accounts adds 256 ms (measured).

### Known issues

- **The full backend suite is timing-sensitive on this machine.** It needs
  1600 to 3600 s, and a different slow test misses its 30 s / 60 s budget on
  each run. It is not a logic failure (see the A/B above), but `npm run verify`
  is not reliably green until the timeouts or the thread count are adjusted
  (owner decision, not done).
- `reset-demo` keeps real accounts and orgs but wipes their stock, requests
  and claims.
- Cognito's built-in email sender allows about 50 emails a day. Use SES before
  real traffic.
- The AWS side (template change, real Cognito emails, the approve call against
  a real pool) is not deployed or verified live yet. It is unit-tested with a
  fake Cognito client only.
- The baseline `verify` run overlapped with my first edits, so it is not a
  clean "before". Its tests all passed (53 backend files, 18 frontend files).
- A multi-file `vitest run` started from Git Bash (lower-case `c:` path) fails
  with "No test suite found". It works from PowerShell or through `npm run verify`.

## Phase 10.1 - winter UI pass: auth split screen, snowfall fix, motion, empty states. NOT committed

The owner asked for a full winter UI/UX transformation. Phases 7.5-7.5c had already
built the design system (tokens in `index.css`, `components/ui/*`), the winter
photographs and the redesign of every screen, so this pass closed the gaps against
the new brief rather than rewriting working screens. UI only: no route, API call,
auth flow, permission or business rule changed. No new dependency.

UI/UX Pro Max (installed skill) was run for a design system
(`"nonprofit relief logistics SaaS dashboard winter"`, motion 3, density 6). It
confirmed what the app already uses (Plus Jakarta Sans, trust blue with a warm
CTA, 300-400 ms reveals with an 8-16 px rise) and recommended glassmorphism, which
the brief rules out, so that part was not applied. Its UX rules applied here:
password visibility toggle, never block paste, 44 px targets, reduced motion,
helpful empty states, checks at 390 and 1440 px.

### What was built or changed

- **Snowfall actually falls now (bug).** `wr-fall` translates by percentages, which
  are of the element itself: each flake was a 3-5 px span, so "112%" was a ~5 px
  move and the snow only blinked at the top edge of the hero and the login panel.
  The falling layer is now as tall as its box. Measured in Chromium: a flake went
  from -40 px to 217 px in 2.5 s. Each flake also sways on its own period
  (`wr-sway`, a second CSS layer), 18 flakes in sizes 2-6 px, a `light` density
  (9) for the sidebar. Still pure CSS, `pointer-events: none`, `aria-hidden`,
  hidden below `sm` on the auth panel, removed by `prefers-reduced-motion`.
- **`AuthScene`** (new): the winter side of every screen outside the app - navy
  night, snowfall, a warm amber glow, the cabin photograph (recropped to
  `50% 30%` so the lit cabin shows; `72%` was empty snow field), the brand, the
  tagline and the product's three guarantees (match, no double-booking, proof
  trail). Below `lg` it is a banner above the form.
- **`AuthFrame`** is now the same split screen as sign-in, so sign-up, the email
  code and the pending-approval screens match the login screen instead of a plain
  header bar. Same props, same callers.
- **`PasswordInput`** (new): show / hide toggle, a 44 px button with
  `aria-pressed` and a translated label. Used for sign-in and both sign-up
  password fields.
- **Motion:** route changes fade in (`wr-page`, 280 ms, keyed by path in
  `AppShell`); the confirm dialog's backdrop fades and the panel pops in; toasts
  rise from the edge. All in the reduced-motion switch.
- **Toasts:** the icon took amber for every tone; it now carries the tone (blue
  info, green success, orange warning). Dismiss target 44 px (was ~24 px).
- **Empty states:** a small hand-drawn winter scene (hills, pines, a cabin with its
  window lit) behind the icon. Inline SVG on the design tokens, no asset file.
- **Avatar initials (bug):** "Demo Centre Staff (sample)" rendered "D(". Only words
  that start with a letter count now. New `TopBar.test.ts` (4 tests).
- **i18n:** `common.showPassword`, `common.hidePassword`, `login.scene.*` in all 7
  locales (the bundle test checks keys, script and digits).

### Images

No image-generation tool that writes files into the repo was available in this
session, so no new images were generated. The two existing photographs
(`winter-hero.webp`, `winter-cabin.webp`, Phase 7.5b) are reused, and the
empty-state art is hand-written SVG.

### Not built, on purpose

- **Forgot / reset password.** Neither `AuthClient` implementation has it, and a
  screen without a working flow behind it would be fake functionality. It needs
  `forgotPassword` / `confirmPassword` on the Cognito client and a local
  equivalent: a feature, not a restyle.

### Verification (real output)

| Check                                | Result                                                                                       |
| ------------------------------------ | -------------------------------------------------------------------------------------------- |
| `npm run verify`                     | **exit 0** - backend 54 files / **616 passed**, 4 skipped; frontend 20 files / **166 passed** |
| `npm run build --workspace frontend` | **built in 8.5s**; both WebP assets emitted content-hashed (same `amplify.yml` command)       |
| `npx playwright test`                | **6 passed (1.2 min)**, the Hindi spec included                                              |
| Browser sweep, real local stack      | 20 route visits x 2 widths (1440, 390), all four roles signed in through the real login: **no console errors, no 4xx/5xx, no horizontal overflow** |
| Snow                                 | a flake measured at -40 px, then 217 px 2.5 s later                                          |

`LoginPage.tsx` and `SignUpPage.tsx` were not Prettier-clean at HEAD and were left
that way to keep the diff to the change itself; every new or rewritten file is.

### Known issues

- No new generated images (see Images above).
- Forgot / reset password not built (see above).
- The JS bundle is one 1.06 MB chunk (287 KB gzip); Vite warns. Unchanged by this
  pass; route-level `import()` would split it.
- `CentreClaimsPage` and other empty screens were seen with the new empty state,
  not with live claims: the seeded demo has none in flight.
- Amplify: build command, `appRoot`, env vars and SPA rewrite are untouched, and the
  production build passes locally. Not deployed - no push was made.

## Phase 11: premium winter redesign (every screen recomposed)

Phase 10.1 restyled the old layouts. This pass rebuilds the composition of every
screen. Business logic, API calls, auth, session handling, roles and tenant scoping
are untouched: every page keeps its hooks and mutations, and only the markup
changed. Built in one run on the approved plan; no commit (Phase 10.1 and 11 are to
be committed together).

### Design system

- Direction from the UI/UX Pro Max skill (`--design-system`, data-dense dashboard
  plus editorial winter imagery), then tuned for the AGENTS.md palette: navy
  `#0B1F33`, ice, snow, amber `#F5A524` primary, pine `#2F6B4F` for success,
  soft red for critical. New tokens: `line-strong`, `frost`, `winter`, `pine`,
  `pine-soft`, `amber-deep`, `amber-soft`, `ink-faint`, `shadow-glow`.
- Type: **Fraunces** (variable serif, one Latin woff2 face in `display-font.css`)
  for titles and large figures; Plus Jakarta Sans stays for body text; the Noto
  faces still carry the Indian scripts. Dependency added:
  `@fontsource-variable/fraunces`.
- No more single card for everything. New, purpose-built pieces:
  `HeroHeader`/`HeroStat` (navy band over art), `MetricHero`/`MetricTile`,
  `Viz.tsx` (`ProgressRing`, `Sparkline`, `StackedBar`), `SectionTitle`, `ArtImage`.
  `Card` gained variants. Retired, now unused: `HeroBanner`, `StatCard`,
  `WinterPhoto`, `IconBadge`, `SnowWave` and the two old photos
  (`winter-hero.webp`, `winter-cabin.webp`).

### Images (generated)

10 original images generated with Figma `generate_image` (Figma AI credits used),
in the file "WinterRelief - generated winter art". Converted to WebP with Pillow
and imported through Vite (content-hashed): dashboard hero (1792w + 900w),
auth scene (1400w + 800w), sidebar rail, lost-race scene, two empty-state
vignettes (cabin, sled) and four role cards. About 600 KB in total; each is
lazy-loaded except the hero and auth art.

### Screens

- **Auth:** demo accounts LEFT ("Pick a demo account to explore", four role cards
  with their own art and accent, a Demo tag, hover lift), sign-up RIGHT (brand
  banner, numbered steps, role tiles, password toggle). `?mode=signin` switches the
  right panel; phones show the form first with a "Try a demo account" jump link.
  Sign-up logic moved verbatim into `components/auth/SignUpFlow.tsx`.
  Each role card's accessible name starts with the existing
  `login.<role>.label` ("Try as Volunteer"), so the e2e selector and screen readers
  both get the action first.
- **Shell:** sidebar over the winter rail art, a profile card with sign-out,
  amber active marker; slim top bar; phone bottom bar with a "More" sheet.
- **Volunteer:** the board is a marketplace with lanes (Just now, Critical now,
  More); task cards have an urgency rail, a match-score ring, a pickup -> deliver
  route strip and a coverage bar, with the claim control docked at the foot.
  Deliveries are grouped On the road / Delivered / Closed, each with a status band.
- **Admin:** hero with live status (weather source, deliveries in motion, open
  requests, time of figures); an asymmetric impact block (people helped in a dark
  card, items delivered with a 12-hour sparkline from `lib/trend`, open critical
  requests named with coverage bars, the double-booking panel); map and activity;
  shortages. Stock is a centre x item heat grid plus per-item bars. Deliveries
  are manifest rows with a five-step progress strip and inline proof. Sign-ups is
  a review queue; Organisations are cards grouped by type; Demo tools has a
  Proof Lab card and a dashed danger zone.
- **Shelter:** requests are status-first cards with a received ring; Active /
  History is a navy segmented switch; priority chips take their urgency colour.
  Detail is a sticky request sheet (navy header, ring, note, coverage, actions)
  beside the deliveries. New request has urgency tiles that say what each level
  does on the board ("Leads the board", "Ranks last": the scoring rule, not a
  promise) and a live preview of the volunteer's card.
- **Centre:** stock as warehouse bins (available/reserved bar per item, with a
  Table view) and a sticky intake panel; pickups as dispatch tickets split into
  "Waiting at your door" and "Already out"; the ledger as an item rail with
  balance sparklines beside a timeline.
- **Other:** Proof Lab as a dark experiment rig (10 -> 20 -> 1, twenty dots that
  turn green for the winners); pending screen with a three-step tracker; dialogs
  open as a bottom sheet on phones; a designed 404.

### Motion

Snowfall keeps its pure-CSS fall-and-sway, now with depth (the largest flakes are
soft and glow) and half the flakes on phones. Page fade-rise, card reveals,
expanding panels and the lab dots; every animation is in the
`prefers-reduced-motion` block.

### Every figure is real

Each number on screen is an API field or a count/sum of rows the API returned
(stats, requests, claims, stock, ledger, deliveries). Nothing is estimated, and
Proof Lab rows stay out of every figure, as before.

### Tests

No test was weakened or deleted. `fonts.test.ts` gained a check that the Fraunces
face matches the package. `display-font.css` is in `.prettierignore` because that
test compares its `unicode-range` byte for byte. All new text keys are in all 7
locales (native script, Latin digits, same placeholders); the i18n suite passes.

### Verification (real output)

| Check                                | Result |
| ------------------------------------ | ------ |
| `npm run verify`                     | **exit 0** - backend 54 files / **616 passed**, 4 skipped; frontend 20 files / **167 passed** |
| `npm run build --workspace frontend` | built in 15.6s |
| `npx playwright test`                | **6 passed (1.2 min)** |
| Browser sweep, real local stack      | every route x 4 roles x 4 widths (1440, 1024, 768, 390): no console errors, no 4xx/5xx; one overflow (ledger rail at <=1024) found and fixed, rechecked at 0 px |

### Known issues

- The JS bundle is one 1.16 MB chunk (was 1.06 MB; the new screens and charts).
  Vite warns; route-level `import()` would split it.
- Centre pages (stock, pickups, ledger) and the Proof Lab were English-only
  before and still are; every other new string is translated.
- The new translations were written without a native speaker's review.
- Forgot / reset password is still not built (see Phase 10.1).

---

## Phase 12 - "Midnight" dark theme across the whole app

The team reviewed four directions for the admin overview in Figma (file
"WinterRelief - generated winter art", page "Admin overview - directions":
A Snow, B Midnight, C Frost, D Night band), each with one surface rule, after
the Phase 11 page mixed dark and white cards. **Option B, Midnight, was chosen
and applied to every page.**

**Note on AGENTS.md colours:** this deliberately changes the ice-blue
background rule. Navy still anchors the darkest chrome and amber is still the
only primary-action colour; the page background is now deep night blue at the
team's request.

### The rule

Everything sits on deep night blue (`#0a1828`) and every card is the same
raised winter-blue surface (`#12263c`). No white cards anywhere. Navy is used
only for photo heroes, image headers and bands. Amber is the one warm colour.

### How it was done

- **Tokens, not rewrites.** `index.css` keeps every token name and flips the
  values: `ink*` are now light text, `surface`/`frost`/`line` are dark,
  accents and urgency colours are lifted pastels that keep 4.5:1+ on the card,
  `amber-deep` is amber ink for a dark surface, `ice`/`pine-soft`/`amber-soft`
  are dark tints. `color-scheme: dark` makes native pickers and scrollbars
  match. Shadows are deeper.
- **~40 hardcoded spots fixed** where a class assumed a light page:
  - solid accent and urgency fills now carry navy text, not white;
  - "selected" filter pills and segmented tabs moved from navy (invisible on
    the dark canvas) to amber;
  - `text-winter` became `text-accent-blue`;
  - white pill wrappers became the card surface;
  - urgency chips on photos sit on navy instead of white;
  - inputs sit on the sunk surface;
  - `MetricHero` and the double-booking panel now use the card surface, so the
    impact row no longer mixes card colours.
- **Maps:** OpenStreetMap tiles are inverted and hue-rotated back in CSS (no
  new tile provider, no key). Popups, zoom controls and attribution use the
  card surface. Centre pins are snow-white and shelter pins amber, both with
  navy glyphs.
- **Empty-state art** (generated on white) is framed as a dimmed round
  vignette with a hairline ring instead of a soft fade, so it does not glare.

No API, auth, data or business logic changed. No dependency added.
`amplify.yml` untouched.

### Verification (real output)

| Check                                | Result |
| ------------------------------------ | ------ |
| `npm run build --workspace frontend` | built in 11.8s (one 1.16 MB chunk, unchanged warning) |
| `npx playwright test`                | **6 passed (1.4 min)** |
| Browser sweep, real local stack      | every route x 4 roles + public screens at 1440 and 390: no console errors, no 4xx/5xx, no horizontal overflow |
| `npm run verify`                     | **exit 0** - backend 54 files / **616 passed**, 4 skipped; frontend 20 files / **167 passed** |

### Known issues

- Bundle size warning as before.
- The inverted map is a CSS filter over light tiles: it costs a little GPU on
  pan and zoom, and its colours are approximate.
- Earlier known issues (centre and Proof Lab strings English-only, no forgot
  password) are unchanged.
