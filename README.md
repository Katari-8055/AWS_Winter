# WinterRelief

Matches donated winter items (blankets, jackets, sweaters, socks) from **donation centres**
to **shelters** that need them, through **volunteers** who claim delivery tasks.

**Core loop:** Collect → Match → Claim → Deliver → Verify.

Donated warmth reaches the shelter that needs it most, with no double-booking, no wasted
stock, and a proof trail for every delivery.

> All demo accounts and data in this repo are labelled **sample data**.

---

## Run locally in 5 steps

Requirements: **Node >= 20** and **Docker Desktop running** (for DynamoDB Local).

```bash
# 1. install
npm install

# 2. start DynamoDB Local and wait for it
npm run ddb:up && npm run ddb:wait

# 3. seed the sample data (idempotent, safe to run twice)
npm run seed

# 4. start the API and the web app together
npm run dev

# 5. open http://localhost:5173 and press "Try as Volunteer"
```

Step 4 brings DynamoDB up by itself, so steps 2-3 are only needed the first time
(or after `npm run reset`).

| URL                          | What             |
| ---------------------------- | ---------------- |
| http://localhost:5173        | Frontend         |
| http://localhost:3000/health | API health check |
| http://localhost:8000        | DynamoDB Local   |

Demo sign-in is one click per role on the login screen: centre, shelter, volunteer
(two of them), admin. Every account and row is labelled **sample data**.

```bash
npm run reset        # wipe the table and reseed
```

No `.env` is needed for a local run - `backend/src/config.ts` defaults `APP_ENV=local`
and `DDB_ENDPOINT=http://localhost:8000`, and locally turns on the admin "Reset demo data"
button (`ALLOW_DEMO_RESET`, off by default on AWS). Nothing reads a `.env` file:
`.env.example` documents every variable, and you override one by setting it in your
shell before `npm run dev`.

### Language

The header has an **English / हिन्दी** switcher. It covers the login screen, the task
board and claim flow, the request form and request detail, the volunteer's deliveries
and the admin dashboard tiles. Item names come from the catalog in DynamoDB
(`nameEn` / `nameHi`), not from the translation files. The choice is remembered in
`localStorage` and also sets `<html lang>`.

Alert and activity-feed sentences are composed by the server and stay English in
v1-local; see [docs/PROGRESS.md](docs/PROGRESS.md) for why.

### Without Docker

DynamoDB Local also ships as a Java jar. Any DynamoDB-compatible endpoint works:

```bash
DDB_ENDPOINT=http://localhost:8000 npm run seed
```

---

## Verify

```bash
npm run verify       # typecheck (workspaces + e2e) + lint + unit/integration tests
npm run verify:all   # the above, then DynamoDB up and the Playwright E2E suite
```

`npm run test` needs DynamoDB Local running; the DB-backed suites talk to a real
DynamoDB API, never a mock (AGENTS.md rule 2).

### End-to-end tests

```bash
npx playwright install chromium   # once
npm run ddb:up && npm run ddb:wait
npm run e2e                       # or: npm run e2e:ui
```

> Do not start a second DynamoDB Local, or run `npm run ddb:up`, while `npm run test` is
> running: `docker compose up -d` can recreate the container and every in-flight suite
> fails with socket hang-ups that look like real bugs.

Playwright starts its own API (port 3100) and web server (port 5174) against the
separate `WinterRelief-e2e` table, so it never touches your dev data. The cron jobs
are off in E2E (`JOBS_ENABLED=false`) so nothing expires mid-test.

| Spec                        | What it proves                                                                                                                                            |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `e2e/a-full-flow.spec.ts`   | claim → picked up → in transit → proof → delivered → confirmed, across three browsers, with the stock columns and the derived status checked at each step |
| `e2e/b-race.spec.ts`        | two volunteers, one bundle: one wins, the other gets the designed lost-race screen and the next best bundle                                               |
| `e2e/c-reconcile.spec.ts`   | a shelter lowers its need mid-route; the volunteer is told through the 5-second alert poll and the surplus goes back to the centre                        |
| `e2e/d-idempotency.spec.ts` | double-clicking Claim, and reloading mid-claim, book the bundle exactly once                                                                              |
| `e2e/e-language.spec.ts`    | the Hindi switch reaches the real screens, survives a reload, and leaks no translation keys                                                               |

## Layout

```
backend/src/core        pure business logic — no fastify, no @aws-sdk, no node builtins,
                        no adapters, no process.env (enforced by ESLint)
backend/src/ports       Db, Storage, Notifier, Auth, Clock, IdGen, Scheduler, Metrics
backend/src/adapters/local   DynamoDB, disk storage, console notifier, demo auth
backend/src/adapters/aws     Cognito, S3, SNS, EventBridge, EMF   (AWS phases only)
backend/src/http        Fastify. Routes are thin: zod validate → call core → respond
frontend/               Vite + React + Tailwind. Talks only to VITE_API_URL
frontend/src/i18n       en.json / hi.json and the language switcher
scripts/                seed, reset, wait-for-ddb
e2e/                    Playwright specs against the running local stack
docs/                   DATA_MODEL.md, PROGRESS.md
```

The boundary is not a convention — `backend/test/boundary.test.ts` writes a file that
breaks each rule and asserts ESLint rejects it.

---

## Documentation

- [docs/DATA_MODEL.md](docs/DATA_MODEL.md) — single-table design and the access-pattern table
- [docs/PROGRESS.md](docs/PROGRESS.md) — what is built, decisions, known issues
- [AGENTS.md](AGENTS.md) — the rules this project is built to
