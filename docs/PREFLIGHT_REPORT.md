# Pre-flight audit before Phase 8 (AWS)

Run on 2026-12-18 against commit `da91636` (branch `main`), Windows 11, Node 24.22.3,
DynamoDB Local in Docker. Read-only audit: no source file was changed, nothing was
installed, and no `aws`/`sam` command was run. Every result below comes from a real
command. Throwaway probe scripts lived in a scratch directory outside the repo.

**Missing inputs.** `docs/AUTH_MATRIX.md` and `docs/BUGS.md` do not exist, so neither
could be read. Their absence is itself a finding (see A6).

**Environment note.** Before the audit began, a backend dev server (:3000) and two Vite
servers (:5173, :5174) were already running with no DynamoDB container. They were stopped
for the clean-start check (A5). The audit left `npm run dev` running and the table reset
to the 49 seed rows.

---

## 0. Phase 7.6 re-run (2026-12-18, after the blocker fixes)

The fixes are uncommitted on top of `da91636`. Every row below was re-run after the
fixes, and the output quoted is real. Rows not listed here were not re-run, so their
result is the original audit result in §1. Each finding's status is in `docs/BUGS.md`.

| #       | Check                                       | Result      | Evidence                                                                                                                                                                                                                         |
| ------- | ------------------------------------------- | ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A1      | `git status` clean, tag `v1.1-local`        | **FAIL** (expected) | 24 modified + 10 new files, all Phase 7.6 (list below); no tag. Clears when the change is committed and tagged                                                                                                       |
| A2      | `npm run verify`                            | PASS        | exit 0. typecheck ×3 + e2e typecheck + `eslint .` clean; backend **41 files / 462 passed**, frontend **14 files / 118 passed**; 0 failed, 0 skipped. The first attempt failed lint (2 unused declarations in new test files), which were fixed |
| A3      | Playwright E2E                              | PASS        | **6 passed** (1.3 m), run twice                                                                                                                                                                                                  |
| A4      | 20 parallel claims ×5 invocations           | PASS        | 25/25 rounds `201=1 409=19 other=0`, `available=0 reserved=10 remaining=10/20`; overbooking `201=3 409=27`; mixed `granted=10`                                                                                                   |
| A6      | Route matrix vs registered routes           | PASS        | `test/auth-matrix.test.ts` 4/4: 33 registered = 33 in `docs/AUTH_MATRIX.md`; 44 rows × 5 callers all as documented; on AWS exactly the 2 local-only rows are absent. Mutation-checked (below)                               |
| B4      | Secrets, repo + history, `.gitignore`       | PASS        | 0 AKIA / private-key / `aws_secret` hits in the tree and in all 9 commits; only `.env.example` files were ever committed. `.env*`, `.aws-sam/`, `samconfig.local.toml`, `uploads/`, `node_modules` are all ignored (`git check-ignore`) |
| B5      | `/auth/demo-login` guarded by APP_ENV       | PASS        | `routes/auth.ts:15` `if (deps.env === 'local') registerDemoLogin(...)` (not registered at all on AWS); `app.ts:67` refuses a demo verifier off-local; `compose-auth.ts` requires an external verifier on AWS                       |
| B6      | Read-then-write on stock                    | PASS        | lifecycle + expiry pin `status AND qty` in the transaction; lab reset is conditional; `get` is strongly consistent by default                                                                                                    |
| B7      | Logging of tokens / signatures              | PASS        | `redactUrl` request serializer; `test/log-redaction.test.ts` 4/4 (signature, token, X-Amz-* redacted; bearer token absent)                                                                                                      |
| B8      | `npm audit --omit=dev`                      | PASS        | `found 0 vulnerabilities` (i18next 24 → 26.7.2). Full audit: 3 dev-only (2 critical, 1 moderate: vitest/tinypool, N6). `npm ls vitest --omit=dev` → `(empty)`                                                                  |
| C6      | Auth: 401 / 403 / 404                        | PASS (tests) | auth-env 14/14: forged HS256 admin token → 401 on all 29 protected routes with APP_ENV=aws; AWS startup throws with the default or missing `DEMO_JWT_SECRET`. authz 12/12: cross-centre stock/ledger → 404, body identical to a nonexistent centre. **Live-server walkthrough NOT RUN** this time (Fastify inject against real DynamoDB Local only) |
| Races   | Stock races ×20 (new)                       | PASS        | standalone, 693 s: (a) expiry vs trim, (b) pickup vs trim, (c) expiry vs pickup, (d) two reconciliations, each interleaved and concurrent, 20 rounds each = 160 rounds; books checked after every round (rule 8, never negative, units conserved) |
| D       | AWS readiness review                        | PASS for the blockers; Phase 8 scope open | blockers 1–3 fixed. Still open and in Phase 8 scope: S5 CORS default, S6 weather override in memory, S7 S3 type sniff, S8 unbounded reads, S11 no AWS adapters (on AWS the app refuses to start until a Cognito verifier is injected) |

**Failing-first evidence** (output recorded at the time each test was written, before its fix):

```
auth-env (B1)       Tests  9 failed | 5 passed (14)
  × buildApp on AWS > answers 401 to a forged HS256 admin token on EVERY protected route
  × config refuses demo-token secrets off-local > throws on AWS when DEMO_JWT_SECRET is the published default
db-consistency (B3) Tests  4 failed | 1 passed (5)
  × Db port: consistent reads > get() is strongly consistent by default
stock-races (B3)    Tests  2 failed | 6 passed (8)
  × (a) ... interleaved x20 → rule 8 invariant for req-a-blanket: remaining 10, qtyNeeded 6, held 0
  × (b) pickup vs trim, interleaved x20 → expected 10 to be 6
lab-reset-guard     Tests  3 failed | 1 passed (4)
authz (S3)          Tests  3 failed | 9 passed (12)   → expected 403 to be 404
config (S4)         × defaults ALLOW_DEMO_RESET to on locally and off on AWS → expected false to be true
log-redaction (N4)  Tests  4 failed (4)
```

**Auth-matrix mutation check**, run against the real `routes/admin.ts` and reverted from a byte copy:

```
1. requireRole('admin') removed from GET /admin/stock
   × every caller gets exactly the documented status on every row
   "GET /admin/stock - as volunteer: matrix says 403, got 200 ..."
   "GET /admin/stock - as shelter: matrix says 403, got 200 ..."
   "GET /admin/stock - as centre: matrix says 403, got 200 ..."
2. GET /admin/mutation-dummy registered, not in the matrix
   × the matrix has a row for every registered route → registered routes (local): expected 34 to be 33
   × on APP_ENV=aws exactly the "local only" rows are absent → + "GET /admin/mutation-dummy"
Reverted: sha256 of routes/*.ts + app.ts identical to baseline, git status identical,
admin.ts no diff vs HEAD; auth-matrix 4/4 passed (154.7 s).
```

Files changed by Phase 7.6 (`git diff --stat`: 24 files, +521 −96), plus 10 new files:
`backend/src/http/compose-auth.ts`, the tests `auth-env`, `auth-matrix`,
`db-consistency`, `lab-reset-guard`, `log-redaction` and `stock-races`, and the docs
`AUTH_MATRIX.md`, `BUGS.md` and `PREFLIGHT_REPORT.md`.

---

## 1. Summary (original audit, before the fixes)

| #   | Check                                     | Result      | Evidence                                                                                                                                                                                |
| --- | ----------------------------------------- | ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A1  | `git status` clean, tag `v1.1-local`      | **FAIL**    | tree clean (`nothing to commit`), but `git tag` prints nothing: **no tags exist**                                                                                                       |
| A2  | `npm run verify`                          | PASS        | exit 0. typecheck ×3 + e2e typecheck + `eslint .` clean; backend **35 files / 422 passed**, frontend **14 files / 118 passed**; 0 failed, **0 skipped** (616 s backend)                 |
| A3  | Playwright E2E                            | PASS        | **6 passed** (1.1 min), 0 failed, 0 skipped                                                                                                                                             |
| A4  | 20 parallel claims ×5 runs                | PASS        | 5 runs × 5 rounds = 25/25 rounds `201=1 409=19 other=0`, stock `0/10`; overbooking `201=3 409=27`, never negative                                                                       |
| A5  | Fresh `npm run dev` + seed twice          | PASS        | DynamoDB healthy, API `:3000` `/health` 200, Vite `:5173` 200, cron scheduled, no errors. Rows 183 → seed → 183 → seed → 183, 0 duplicate keys                                          |
| A6  | Route policy matrix vs registered routes  | **NOT RUN** | `docs/AUTH_MATRIX.md` and any route-matrix test do not exist. 33 registered routes listed in §A6 for the matrix to be written from                                                      |
| B1  | `process.env` outside `config.ts`         | PASS\*      | only `backend/src/config.ts:83`; plus `scripts/wait-for-ddb.ts:9-10` (a dev script, outside `src`)                                                                                      |
| B2  | Hardcoded hosts/ports in `src`            | PASS\*      | only zod **defaults** in `backend/src/config.ts:8,21,29` and comments; frontend reads `VITE_API_URL` only                                                                                |
| B3  | Core purity + boundary rule fires         | PASS        | core imports only `ports/*`, its own modules and `zod`; a stdin probe in `src/core` produced **6 errors**, eslint exit 1                                                                |
| B4  | Secrets, repo + history, `.gitignore`     | PASS\*      | no AKIA, private keys or `aws_secret` in the tree or any of 9 commits; no `.env` ever committed. Gaps: `.env.production`/`.env.aws` and `.aws-sam/cache` are **not** ignored            |
| B5  | `/auth/demo-login` guarded by APP_ENV     | PASS\*      | `backend/src/http/routes/auth.ts:16` returns 404 unless `env === 'local'`. **But demo-auth token VERIFY stays on with AWS** (BLOCKER 1)                                                  |
| B6  | Read-then-write on stock                  | **FAIL**    | `core/lab.ts:66-69` unconditional `put` of stock from an earlier read; `expire-claims.ts:98-110` and `lifecycle.ts:187-203` move stock by an unpinned `claim.qty` read earlier             |
| B7  | Logging of tokens/passwords/bodies        | PASS\*      | none. Minor: Fastify's request log includes the full URL, so a local signed-URL `signature` is logged                                                                                   |
| B8  | `npm audit --omit=dev`                    | **FAIL**    | **1 moderate**: `i18next <26.3.4` (GHSA-6jcc-5g8w-32mx). Full audit: 4 (2 critical, 2 moderate, dev toolchain)                                                                          |
| C1  | Full flow, stock + ledger each step       | PASS        | 9/9 on clean data: 60/0 → claim 55/5 `CLAIMED(-5/5)` → pickup 55/0 `PICKUP(0/-5)` → transit/delivered/confirmed no stock change, confirmedQty 5, invariant holds                        |
| C2  | Same `claimId` twice                      | PASS        | parallel 201 + 200, third call 200 `replay=true`; 1 claim row, 1 ledger row, available −2 once                                                                                          |
| C3  | Shelter reduces need mid-route            | PASS        | need 50→11: IN_TRANSIT claim 10→6, `TRIM_AFTER_PICKUP(4/0)`, available 45→49, notification sent to `vol-demo-2`, invariant holds                                                        |
| C4  | Cancel with mixed statuses                | PASS        | CLAIMED→TRIMMED, PICKED_UP→TRIMMED, DELIVERED/CONFIRMED untouched; SOCKS 100→90 (only the 10 delivered), reserved 0; status Cancelled; a later claim gets 409; cancel twice gets 200      |
| C5  | Expiry with short TTL                     | PASS        | TTL 3 s: stock 40/0 → 37/3 → 40/0, remaining 30→27→30, `EXPIRY(3/-3)`, pickup after expiry gets 409                                                                                     |
| C6  | Auth: 401/403/404/expired + UI redirect   | **FAIL**    | 12/16 API checks as expected; **cross-centre stock/ledger answers 403 not 404**; **a forged admin token signed with the published default secret was accepted (200)**. UI redirect PASS |
| C7  | Role guard on typed URLs                  | PASS        | 49/49 URL × role checks redirected correctly in real Chromium (anonymous goes to `/login`)                                                                                            |
| C8  | Proof: wrong type, >5 MB                  | PASS        | pdf/gif URL 400; text sent as `image/jpeg` gets 422 `NOT_AN_IMAGE`; 5 MB+1 and 9 MB get 422 `TOO_LARGE`; DELIVERED with a rejected key gets 422                                          |
| C9  | Polling, paused when hidden               | PASS        | no `/updates` endpoint; per-resource polling. Visible 16 s: tasks 3 / notifications 3; hidden 16 s: **0 / 0**; visible again: resumes                                                    |
| C10 | Admin reset demo + Proof Lab reset        | PASS\*      | with `ALLOW_DEMO_RESET=true`: 200, 49 rows, 0 claims, stock and requests at seed values. Lab: burst 1×201/19×409 → reset → 10/0, remaining 20. **Under plain `npm run dev` reset gets 404** |
| D   | AWS readiness review                      | **FAIL**    | see §2: demo auth on AWS, no AWS wiring at all, no `ConsistentRead`, in-memory weather override, localhost CORS default                                                                 |

\* PASS with a caveat that appears as a finding below.

### Raw evidence for the A checks

A4: each of the 5 invocations of `npx vitest run test/claim-concurrency.test.ts` printed the following, identical every time. The `✓` duration varied from 43.3 s to 44.7 s.

```
[run 1/5] 201=1 409=19 other=0 | available=0 reserved=10 | remaining=10/20 | conflictsPrevented +19
[run 2/5] 201=1 409=19 other=0 | available=0 reserved=10 | remaining=10/20 | conflictsPrevented +19
[run 3/5] 201=1 409=19 other=0 | available=0 reserved=10 | remaining=10/20 | conflictsPrevented +19
[run 4/5] 201=1 409=19 other=0 | available=0 reserved=10 | remaining=10/20 | conflictsPrevented +19
[run 5/5] 201=1 409=19 other=0 | available=0 reserved=10 | remaining=10/20 | conflictsPrevented +19
[overbooking] 201=3 409=27 | available=1 reserved=9 remaining=11
[mixed] granted=10 available=0 reserved=10
      Tests  3 passed (3)
```

A2 skipped tests: none. No `.skip`, `.todo`, `skipIf` or `runIf` exists in `backend/test`,
`frontend/src` or `e2e`, and the `dynamoLocalAvailable()` helper is never called, so no
suite silently skips without Docker.

### A6: registered routes (from Fastify's own route table)

Printed by `app.printRoutes()` on `buildApp` for both `APP_ENV` values. These are the 33
method+path pairs that a matrix must cover (HEAD and OPTIONS are auto-generated):

```
GET  /health                     POST /auth/demo-login           GET  /auth/me
GET  /activity                   GET  /stats                     GET  /catalog
GET  /orgs                       PATCH /orgs/:id/verify          GET  /tasks
POST /claims                     GET  /claims                    PATCH /claims/:id/status
GET  /claims/:id/proof-url       POST /uploads/proof-url         POST /centre/stock
GET  /centre/stock               GET  /centre/ledger             POST /requests
GET  /requests                   PATCH /requests/:id             POST /requests/:id/cancel
GET  /notifications              POST /notifications/read        GET  /admin/jobs
POST /admin/jobs/:name/run       GET  /admin/stock               GET  /admin/deliveries
POST /admin/weather/override     POST /admin/reset-demo          POST /lab/reset
GET  /lab/state                  PUT  /local-storage/*  (local only)  GET /local-storage/* (local only)
```

`hasRoute` confirmed `/local-storage/*` is registered only when `APP_ENV=local`. Note that
`/auth/demo-login` stays **registered** on AWS; it answers 404 from inside the handler.

### Behaviour notes

- **C1's first attempt failed the invariant**: `remaining=45 qtyNeeded=50 activeSum=55`.
  The cause was pre-existing data, not the claim path. A CONFIRMED 50-unit claim
  `f3e48f08-…` from 2026-12-17 survived `npm run seed`, which reset `req-a-blanket` to
  `remaining=50`. The same leftover made C3's first attempt answer 409
  `BELOW_DELIVERED_QTY (56)`. After an admin reset, C1 and C3 passed. This is recorded as a
  seed finding (S1).
- C6 raw results: no token gives 401, garbage gives 401, a tampered signature gives 401, an
  expired token gives 401. Wrong role gives 403 in 5 of 5 probes. Another shelter's request
  (PATCH and cancel) gives 404, and another volunteer's claim gives 404. **Another
  centre's stock (GET, POST) and ledger give 403.** A token minted with the default
  `local-dev-only-not-a-secret` for a non-existent user with `role: admin` got **200 on
  `/admin/stock`**.
- C6 frontend: a stale token on load goes to `/login`; a 401 injected on the `/tasks` poll
  mid-session goes from `/volunteer` to `/login` and clears the session.
- C9 hid the tab by overriding `document.visibilityState` and dispatching
  `visibilitychange` in headless Chromium, because Playwright cannot background a tab.

---

## 2. Findings

### BLOCKER (must fix before Phase 8)

1. **Forgeable tokens on AWS.** `backend/src/http/server.ts:70` always wires
   `makeDemoAuth({ secret: cfg.DEMO_JWT_SECRET })`, whatever `APP_ENV` is. In
   `backend/src/config.ts:22`, `DEMO_JWT_SECRET` defaults to the published
   `local-dev-only-not-a-secret`, and the `superRefine` at `config.ts:56-74` rejects the
   default `STORAGE_SIGNING_SECRET` on AWS but **not** this one. Demo-login answering 404
   does not help, because `verify()` still accepts any HS256 token with that key. Proven
   locally: a forged `role: admin` token for a user that does not exist got 200 on
   `GET /admin/stock`. If deployed as is, anyone could act as admin or as any org. The fix
   is to fail config when `APP_ENV=aws` and demo auth would be constructed, and to require
   a Cognito verifier on AWS.

2. **No Phase 7 sign-off artifacts.** `git tag` is empty (`v1.1-local` is missing), and
   `docs/AUTH_MATRIX.md`, `docs/BUGS.md` and the route policy matrix test do not exist. No
   test asserts that every registered route has a declared policy, so a route added in
   Phase 8 (for example an EventBridge or health handler) could ship without auth and no
   test would notice. Write the matrix from the 33 routes in §A6, add a test that diffs
   `printRoutes`/`onRoute` against it, then tag.

3. **Stock moves by a quantity it does not pin, and reads are eventually consistent on
   real DynamoDB.**
   - `backend/src/core/jobs/expire-claims.ts:98-110`: the claim leg is conditional only on
     `status = CLAIMED`, but stock and `remaining` move by `claim.qty` read from **GSI3**,
     which is eventually consistent. A partial trim (`reconcile.ts:285-301`) keeps the
     claim CLAIMED but lowers `qty`. An expiry acting on the old `qty` therefore returns
     too many units to `available` and `remaining` whenever the stock row's `reserved`
     covers it, for example when other claims hold that item at the same centre.
   - `backend/src/core/lifecycle.ts:187-203` (PICKED_UP) has the same shape:
     `reserved -= claim.qty`, conditional on status only.
   - `backend/src/adapters/local/db.ts:128` issues `GetCommand` with no `ConsistentRead`,
     and no read in the adapter ever sets it. DynamoDB Local is always strongly
     consistent, so **no local test can expose this**. On AWS the read-to-write window
     widens and lifecycle checks can act on stale status or qty.
   - Fix: add `qty = :readQty` to the claim condition in both places (as `trimOne` already
     does at `reconcile.ts:283-291`), and use `ConsistentRead: true` for base-table `get`s
     on decision paths.
   - This was found by reading the code and was **not reproduced**. Rule 2 and rule 7 are
     the product's core promise, which is why it is a blocker.

### SHOULD FIX

S1. **`npm run seed` on a used table breaks rule 8.** `seedDemoData`
    (`backend/src/core/seed.ts:436`) upserts requests and stock to seed values but leaves
    existing claims. Observed: a 50-unit CONFIRMED claim survived, so the invariant was
    violated and the next need edit got 409. Either refuse to seed a table that holds
    claims, or point people to `npm run reset`.

S2. **Lab reset is a read-then-write on stock.** `backend/src/core/lab.ts:66-69` `put`s the
    stock row unconditionally from a read taken at `lab.ts:47-53`, and the claims to delete
    come from GSI2 (eventually consistent). A lab claim landing in between is overwritten
    or orphaned, and the ledger delta is computed from the stale read. All claim deletes go
    into **one** transaction (`lab.ts:97-99`, sent at `:116`), which fails beyond 100 operations.

S3. **Cross-org centre access answers 403, not 404.** `backend/src/http/routes/centre.ts:42,89,124`
    use `assertOwnOrg`, and its `ForbiddenError` maps to 403 (`http/errors.ts:55,77`).
    Requests and claims already hide existence with 404. The spec asks for 404 for another
    org's resource.

S4. **Demo reset does not work under `npm run dev`.** `ALLOW_DEMO_RESET` defaults to false
    (`config.ts:54`), and nothing loads a `.env` file (no dotenv, no `--env-file`). Yet
    `README.md:51-52` says "Copy `.env.example` to `.env` to override". Observed: POST
    `/admin/reset-demo` gets **404** on the default dev server, so the Demo tools button
    fails during a demo.

S5. **`CORS_ORIGIN` silently defaults to `http://localhost:5173` on AWS** (`config.ts:21`).
    It is not rejected when `APP_ENV=aws`, so a missing variable produces a CORS failure
    instead of a startup error.

S6. **The weather override is per-process memory** (`adapters/local/mock-weather.ts:32`),
    and `WEATHER_MODE` defaults to `mock` on AWS too (`config.ts:46`). On Lambda, an
    override reaches only one warm instance, and the job Lambda never sees it, so the
    cold-snap demo would be erratic.

S7. **The magic-byte check exists only in the local disk adapter**
    (`adapters/local/storage.ts:61-64`). With S3 presigned PUTs the bytes never pass
    through the API, and `head()` reports the declared content type. The size check at
    DELIVERED (`core/proof.ts:91-99`, `:165`) carries over to S3; the type sniff does not.
    The S3 adapter needs a content-length-range (presigned POST) or a ranged GET sniff.

S8. **Unbounded reads on hot paths.** `core/task-board.ts:122` reads the whole `REQ_ALL`
    partition on every 5-second poll for every volunteer, history included. Admin
    `GET /claims` (`http/routes/claims.ts:232-241`) and `GET /admin/deliveries`
    (`core/admin-views.ts:114-126`) fan out one query per request. On Lambda this grows
    latency, read cost and the response size, which is capped at 6 MB. `REQ_ALL` and
    `ACTIVITY` are also single hot partitions.

S9. **Production dependency advisory.** `i18next <26.3.4` is moderate (DoS via
    `deepExtend`). PROGRESS.md last recorded "0 vulnerabilities", so the record is out of
    date.

S10. **`.gitignore` gaps.** `.env.production`, `.env.aws` and `frontend/.env.production`
     are NOT ignored (only `.env` and `.env.local` are). `.aws-sam/` is not listed:
     `.aws-sam/build` is ignored only by accident through `build/`, while
     `.aws-sam/cache` and `.aws-sam/deps` are not. Phase 8 is when these files appear.

S11. **There is no AWS wiring at all, so Phase 8 is larger than a swap.**
     `backend/src/adapters/aws/` is empty. `server.ts` always builds local storage
     (`:38-43`), node-cron (`:99-110`) and `app.listen` (`:112`), with no Lambda handler
     and no `APP_ENV` branch. On the frontend, `frontend/src/auth/AuthContext.tsx:48`
     hard-wires `LocalAuthClient`, and `CognitoAuthClient.ts` rejects every sign-in.
     `metrics` is `noopMetrics` with no EMF. This is Phase 8's scope rather than a bug, but
     the plan must cover a composition root per environment, not just new adapters.

### NICE TO HAVE

N1. A 401 from a **mutation** does not sign the user out; only read queries do
    (`frontend/src/hooks/useApi.ts:61-68`). The next 5-second poll catches it.
N2. `POST /notifications/read` writes one row at a time in a loop
    (`http/routes/notifications.ts:82-84`). A big backlog makes the request slow.
N3. `GET /centre/ledger?limit=` computes `runningAvailable` from 0 over only the page it
    returned (`http/routes/centre.ts:129-146`), so a limited page shows wrong balances. The
    total also mixes items (already known).
N4. Fastify logs full URLs (`http/app.ts:27`), which include signed-URL signatures locally
    and could include presigned query strings later.
N5. `trimOne` notifies outside the transaction (`core/reconcile.ts:325`); a notifier
    failure aborts the remaining trims (known, accepted as finding 4 in Phase 7).
N6. Dev-only advisories: 2 critical and 1 moderate in the toolchain (vitest/tinypool and
    others). Nothing ships with them.
N7. `npm run ddb:down` keeps `./docker-data`, so a "fresh start" is fresh in processes
    only: the table survives (`[db] table WinterRelief already present`). Document how to
    get a truly empty start.
N8. `scripts/wait-for-ddb.ts:9-10` reads `process.env` directly and defaults to
    `localhost:8000`. This is a dev script outside `backend/src`, so it is acceptable, but
    it sits outside the lint rule.

### D. Deployment-readiness checklist (as asked)

| Topic                         | Status on AWS Lambda + DynamoDB + S3 + Cognito                                                                       |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Local file paths / disk writes | `adapters/local/storage.ts:214-216` writes under `UPLOAD_DIR`; wired unconditionally in `server.ts:38` (S11)       |
| In-memory state               | `MockWeather` overrides (S6). No other module-level caches found                                                   |
| node-cron / timers in the API | `server.ts:99-110` starts cron in-process; needs EventBridge → job handlers (the `JOBS` registry is ready for it)  |
| User id format                | opaque strings throughout; keys reject `#` (Cognito `sub` is a UUID, so fine). Seed takes `opts.userIds`         |
| Time zones                    | server uses ISO UTC from the Clock port; frontend buckets by local time on purpose. No issue found                 |
| CORS                          | `credentials: true` + origin list; localhost default not rejected on AWS (S5)                                      |
| Body size limits              | JSON default 1 MB; proof bytes go straight to S3 on AWS, so the 8 MB local route never mounts. API GW 10 MB / Lambda 6 MB OK |
| Cold-start work at import     | none in `buildApp`; `ensureTable` runs only when `APP_ENV=local` (`server.ts:29-36`)                               |
| Filesystem reads              | only the local storage adapter                                                                                      |
| Unbounded Scan/Query          | `queryAll` paginates correctly; unbounded result sets on hot paths (S8). `deleteAll` Scan is used only by reset/tests |
| 400 KB item limit             | largest items: request note max 500 chars, notification/activity sentences; no risk found                          |
| 100-item TransactWriteItems   | claim 4 ops, trim 3, expiry 4, stock 2; **`resetLab` is unbounded** (S2)                                            |
| Consistency model             | no `ConsistentRead` anywhere; local is always strong (BLOCKER 3)                                                    |
| Retry semantics               | `TransactionConflict` handled separately from `ConditionalCheckFailed`; only fake-Db tested (known)                 |

---

## 3. Verdict

### After Phase 7.6 (2026-12-18)

**READY FOR PHASE 8**, once the Phase 7.6 change is committed and tagged `v1.1-local`.
Until then A1 fails by definition.

- Blocker 1 is fixed: AWS refuses demo tokens, and a forged admin token gets 401 on
  every protected route.
- Blocker 2 is fixed: stock moves only by a pinned quantity, and reads are consistent.
  160 race rounds held.
- Blocker 3 is fixed: `AUTH_MATRIX.md` is enforced by a mutation-checked test, and
  `BUGS.md` exists. The only item left is the tag, which needs the owner's go-ahead.
- verify, E2E, the concurrency test ×5 and the race tests all pass.
- The open items (S1, S5–S8, S11, N1–N3, N5–N8) are either Phase 8 scope or accepted.
  None blocks starting Phase 8.
- C6 was confirmed by tests, not by a live-server walkthrough.

### Original audit verdict


**NOT READY FOR PHASE 8.**

The local product is in good shape. All 540 unit and integration tests and all 6 E2E
tests pass. The claim race held 25 out of 25 rounds. Every behaviour walkthrough except
the auth one passed against the real running stack.

Phase 8 should not start until:

1. **AWS can no longer accept forged tokens.** Demo-auth verify is wired on every
   environment, with a published default secret that config does not reject.
2. **Stock moves only by a pinned quantity, with consistent reads on decision paths.**
   Today expiry and pickup move stock by a quantity they do not pin, and the adapter never
   uses consistent reads. Local tests cannot catch this, and real DynamoDB will expose it.
3. **The promised sign-off artifacts exist.** These are the `v1.1-local` tag,
   `docs/AUTH_MATRIX.md` with a test that covers all 33 registered routes, and
   `docs/BUGS.md`. None of them exists yet.
