<div align="center">

# ❄️ WinterRelief

**Donated warmth reaches the shelter that needs it most.**

Matches donated winter items (blankets, jackets, sweaters, socks) from **donation centres**
to **shelters**, through **volunteers** who claim delivery tasks.
No double-booking, no wasted stock, and a proof trail for every delivery.

`Collect` → `Match` → `Claim` → `Deliver` → `Verify`

![AWS](https://img.shields.io/badge/AWS-Serverless-F5A524?logo=amazonaws&logoColor=white)
![DynamoDB](https://img.shields.io/badge/DynamoDB-single--table-0B1F33?logo=amazondynamodb&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)
![React](https://img.shields.io/badge/React-18-61DAFB?logo=react&logoColor=black)
![Fastify](https://img.shields.io/badge/Fastify-5-000000?logo=fastify&logoColor=white)

_Built for the Amazon AWS Winter Hack. All demo accounts and data are labelled **sample data**._

</div>

---

## 📑 Contents

| #   | Section                                                         | What you'll find                                    |
| --- | --------------------------------------------------------------- | --------------------------------------------------- |
| 1   | [What it does](#-what-it-does)                                  | The problem and how the app solves it               |
| 2   | [Roles: who does what](#-roles-who-does-what)                   | The four roles and what each can do                 |
| 3   | [One delivery, start to finish](#-one-delivery-start-to-finish) | The full journey of a delivery                      |
| 4   | [How matching works](#-how-matching-works)                      | The 0-100 score behind the task board               |
| 5   | [System design](#-system-design)                                | Architecture, local vs AWS, code layout             |
| 6   | [AWS services used](#-aws-services-used)                        | Every AWS service and why it is there               |
| 7   | [How the data works](#-how-the-data-works)                      | DynamoDB table, the claim transaction, stock ledger |
| 8   | [Security](#-security)                                          | Sign-in, roles, ownership checks                    |
| 9   | [Run it locally](#-run-it-locally)                              | 5 steps to a working app                            |
| 10  | [Testing](#-testing)                                            | Unit, integration and end-to-end tests              |
| 11  | [Project structure](#-project-structure)                        | Where each part of the code lives                   |
| 12  | [More docs](#-more-docs)                                        | Deeper documents                                    |

---

## 🎯 What it does

### The problem

In winter, donation centres hold piles of blankets and jackets while shelters nearby run
short. Matching the two by phone and spreadsheet goes wrong in predictable ways:

- **Double-booking:** two volunteers drive to collect the same 10 blankets.
- **Wasted stock:** items are promised to a shelter that no longer needs them.
- **No proof:** nobody can show that a delivery actually arrived.

### The solution

| Problem         | How WinterRelief fixes it                                                                                           |
| --------------- | ------------------------------------------------------------------------------------------------------------------- |
| Double-booking  | Every claim is **one atomic database transaction**. If 20 volunteers claim the same bundle at once, exactly 1 wins. |
| Wasted stock    | When a shelter lowers its need, extra claims are **trimmed automatically** and the stock goes back to the centre.   |
| No proof        | A delivery cannot be marked done without a **photo**, and every stock movement writes an **immutable ledger row**.  |
| Who goes first? | A live **task board** ranks the jobs by urgency, cold weather, distance and waiting time, and shows **why**.        |

### Highlights

- 🏆 **Race-proof claims:** 20 parallel claims on AWS gave 1 success and 19 safe rejections, in 5 of 5 runs.
- 💡 **"Why this match" panel:** every task shows how each of the 4 factors scored.
- 🔔 **Event-driven alerts** for shortages and expired claims, in-app and by email, with a 5-second refresh.
- 📸 **Photo proof**, uploaded straight from the phone to private storage.
- 🧪 **Proof Lab:** a built-in screen that fires 20 claims at once so you can watch the guarantee hold.
- 🌐 **7 languages:** English, हिन्दी, বাংলা, ગુજરાતી, मराठी, தமிழ், తెలుగు.
- 📱 Mobile-first for volunteers, desktop-first for centres and admins.

---

## 👥 Roles: who does what

There are four roles. Each person has exactly one, and it comes from their sign-in token,
never from what the browser sends.

| Role             | Who they are                | Main job                               | Main screens                                             |
| ---------------- | --------------------------- | -------------------------------------- | -------------------------------------------------------- |
| 🏬 **Centre**    | Staff at a donation centre  | Keep stock up to date, hand items over | Stock · Claims · Ledger                                  |
| 🏠 **Shelter**   | Staff at a homeless shelter | Ask for items, confirm they arrived    | My requests · New request · Request detail               |
| 🚗 **Volunteer** | A driver with a phone       | Claim a task, pick up, deliver         | Task board · My deliveries · Proof Lab                   |
| 🛡️ **Admin**     | Runs the network            | Approve sign-ups, watch everything     | Dashboard · Stock · Deliveries · Sign-ups · Orgs · Tools |

### What each role can do

<table>
<tr>
<th width="25%">🏬 Centre</th>
<th width="25%">🏠 Shelter</th>
<th width="25%">🚗 Volunteer</th>
<th width="25%">🛡️ Admin</th>
</tr>
<tr valign="top">
<td>

- Add and adjust stock
- See claims made on its stock
- Mark a claim **Picked up** when the volunteer collects
- Read its stock ledger with the running balance

</td>
<td>

- Create a request: item, quantity, urgency
- Lower the need or cancel; extra claims are trimmed automatically
- View the delivery photo
- **Confirm** that the delivery arrived

</td>
<td>

- See a ranked task board with "Why this match"
- **Claim** a task (one tap)
- Mark **In transit**
- Upload a photo and mark **Delivered**
- Try the Proof Lab

</td>
<td>

- Approve or reject new sign-ups
- Verify organisations
- See all stock and deliveries
- Run background jobs on demand
- Override the weather (for demos)
- Reset the demo data (local only)

</td>
</tr>
</table>

### Access rules in one picture

| The caller...                                | Gets                                               | Why                                                                        |
| -------------------------------------------- | -------------------------------------------------- | -------------------------------------------------------------------------- |
| has no token, or a bad one                   | **401**                                            | not signed in                                                              |
| has the wrong role (e.g. a shelter claiming) | **403**                                            | the answer is about the caller, so nothing leaks                           |
| asks for another org's data by id            | **404**                                            | identical to "does not exist", so it does not even confirm the data exists |
| signed up but is not approved yet            | **403 `NO_ROLE`**                                  | must wait for an admin                                                     |
| is an admin                                  | passes every ownership check, but **cannot claim** | claiming is for volunteers only                                            |

The full route-by-role table is in [docs/AUTH_MATRIX.md](docs/AUTH_MATRIX.md), and a test
fails if the code and the table ever disagree.

### Getting an account

```mermaid
flowchart LR
  A[Sign up<br/>email + password] --> B[Confirm<br/>6-digit email code]
  B --> C[Choose role<br/>and organisation]
  C --> D{Admin reviews}
  D -->|Approve| E[✅ Role granted<br/>org created]
  D -->|Reject| F[❌ May apply again]
```

Locally there is also **one-click demo sign-in** for each role (centre, shelter, two
volunteers, admin). It does not exist on AWS.

---

## 🚚 One delivery, start to finish

```mermaid
sequenceDiagram
    autonumber
    actor S as 🏠 Shelter
    actor V as 🚗 Volunteer
    actor C as 🏬 Centre
    participant API as WinterRelief API
    participant DB as DynamoDB

    S->>API: Need 20 blankets, urgency HIGH
    API->>DB: save request (remaining = 20)
    V->>API: open task board
    API-->>V: ranked tasks + "Why this match"
    V->>API: Claim 10 blankets
    API->>DB: ONE transaction: stock, request, claim, ledger
    API-->>V: ✅ Claimed (or a friendly "someone beat you" screen)
    C->>API: Picked up
    V->>API: In transit
    V->>API: Upload photo → Delivered
    API->>DB: check the photo is real, then save
    S->>API: Confirmed ✅
```

### Claim states

```mermaid
stateDiagram-v2
    direction LR
    [*] --> CLAIMED: volunteer claims
    CLAIMED --> PICKED_UP: centre
    PICKED_UP --> IN_TRANSIT: volunteer
    IN_TRANSIT --> DELIVERED: volunteer + photo
    DELIVERED --> CONFIRMED: shelter
    CLAIMED --> EXPIRED: not picked up in time (job)
    CLAIMED --> TRIMMED: shelter lowered need
    PICKED_UP --> TRIMMED: shelter lowered need
    IN_TRANSIT --> TRIMMED: shelter lowered need
    CONFIRMED --> [*]
```

Each step can be taken by **one role only**, and only by the person who owns the claim.
Anything else returns `409` (wrong step) or `404` (not yours).

### What happens to stock

A centre's item count is always `available + reserved`.

| Event                             | Available | Reserved | Plain words                     |
| --------------------------------- | :-------: | :------: | ------------------------------- |
| Claimed                           |   − qty   |  + qty   | set aside for this volunteer    |
| Picked up                         |     –     |  − qty   | left the building               |
| Expired, or trimmed before pickup |   + qty   |  − qty   | back on the shelf               |
| Trimmed after pickup              |   + qty   |    –     | volunteer brings the items back |
| Delivered / Confirmed             |     –     |    –     | no change (already left)        |

### Request status (always calculated, never stored)

| Status               | When                              |
| -------------------- | --------------------------------- |
| ⚫ Cancelled         | the shelter cancelled it          |
| ✅ Completed         | everything needed was confirmed   |
| 🟢 Covered           | volunteers have claimed all of it |
| 🟡 Partially covered | some of it is claimed             |
| 🔵 Open              | nothing claimed yet               |

---

## 🧮 How matching works

The task board is **calculated live** for each volunteer, not stored. Every task gets a
score from 0 to 100:

| Factor      | Max | How it is scored                                                           |
| ----------- | :-: | -------------------------------------------------------------------------- |
| 🚨 Urgency  | 40  | Critical 40 · High 30 · Normal 15 · Low 5                                  |
| 🥶 Cold     | 20  | cold boost of the shelter's area: ≤ 5 °C → 20 · ≤ 10 °C → 12 · ≤ 15 °C → 5 |
| 📍 Distance | 25  | 25 points at 0 km, falling to 0 at 20 km (volunteer → centre)              |
| ⏳ Waiting  | 15  | grows over 24 hours since the request was made                             |

The volunteer sees this breakdown in the **"Why this match"** panel, so the ranking is
never a black box. Urgency is always shown as an **icon and a label**, never colour alone.

---

## 🏗️ System design

### The big picture (on AWS)

```mermaid
flowchart LR
  B["📱 Browser<br/>React app"]
  AMP["Amplify Hosting"]
  COG["Cognito<br/>sign-in + roles"]
  API["API Gateway<br/>HTTP API + JWT check"]
  FN["Lambda<br/>Fastify API"]
  DB[("DynamoDB<br/>one table")]
  S3[("S3<br/>proof photos")]
  SNS["SNS<br/>email alerts"]
  SCH["EventBridge<br/>Scheduler"]
  JOBS["3 job Lambdas<br/>expiry · weather · shortages"]
  CW["CloudWatch<br/>logs · metrics · dashboard · alarm"]

  AMP -->|serves the app| B
  B -->|sign in| COG
  B -->|HTTPS + token| API
  API --> FN
  FN --> DB
  FN -->|signed URLs| S3
  B -->|upload photo directly| S3
  FN --> SNS
  SCH --> JOBS
  JOBS --> DB
  JOBS --> SNS
  FN --> CW
  CW -->|alarm| SNS
```

### Local first, AWS-ready

The **same business logic and the same API** run on your laptop and on AWS. Only the
"adapters" at the edges change, picked by one setting (`APP_ENV`).

| Job            | Local (`APP_ENV=local`)           | AWS (`APP_ENV=aws`)               |
| -------------- | --------------------------------- | --------------------------------- |
| Database       | DynamoDB Local in Docker          | Amazon DynamoDB                   |
| Sign-in        | demo login + local email accounts | Amazon Cognito                    |
| Photo storage  | disk, with signed local URLs      | Amazon S3, with presigned URLs    |
| Alerts         | console + in-app                  | in-app + Amazon SNS email         |
| Scheduled jobs | node-cron                         | EventBridge Scheduler + Lambda    |
| Metrics        | no-op                             | CloudWatch Embedded Metric Format |
| API host       | Fastify on port 3000              | Fastify inside Lambda             |

> The local database is the **real DynamoDB API**, never a fake, so the race-proof claim is
> tested exactly as it runs in production.

### Hexagonal code layout

```mermaid
flowchart TB
  HTTP["http/<br/>Fastify routes<br/>validate → call core → respond"]
  CORE["core/<br/>pure business rules<br/>claim · lifecycle · reconcile · scoring · jobs"]
  PORTS["ports/<br/>interfaces<br/>Db · Storage · Notifier · Auth · Clock · …"]
  LOCAL["adapters/local<br/>DynamoDB Local · disk · demo auth · cron"]
  AWS["adapters/aws<br/>Cognito · S3 · SNS · EMF"]

  HTTP --> CORE
  CORE --> PORTS
  LOCAL -.implements.-> PORTS
  AWS -.implements.-> PORTS
```

The `core` folder may not import Fastify, the AWS SDK, the file system or `process.env`.
This is **enforced by ESLint**, and a test proves the rule fires.

---

## ☁️ AWS services used

All infrastructure is code, in [template.yaml](template.yaml) (AWS SAM). The region is
**ap-southeast-2 (Sydney)**.

| Service                       | What it does in WinterRelief                                            | Why this choice                                                          |
| ----------------------------- | ----------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| 🗄️ **DynamoDB**               | One table for everything: orgs, stock, requests, claims, ledger, alerts | Conditional transactions make double-booking impossible; pay per request |
| ⚡ **Lambda** (×4)            | 1 API function + 3 scheduled jobs. Node 22 on arm64                     | Same Fastify app as local; arm64 is cheaper for the same work            |
| 🚪 **API Gateway** (HTTP API) | Public HTTPS endpoint, CORS, throttling, token check                    | Bad tokens are rejected before any Lambda runs                           |
| 🔐 **Cognito**                | Sign-up, sign-in, email codes, 4 role groups, org binding               | The API trusts only a verified token                                     |
| 🪣 **S3**                     | Private delivery-proof photos                                           | The phone uploads directly, so photos never pass through Lambda          |
| 📣 **SNS**                    | Email alerts: shortages, expired claims, API errors                     | Alerts reach people outside the app                                      |
| ⏰ **EventBridge Scheduler**  | Runs the 3 jobs (every 1, 15 and 30 min)                                | Replaces node-cron on AWS                                                |
| 📊 **CloudWatch**             | Logs, business metrics, a 5-widget dashboard, an error alarm            | One page shows "no double-booking" live                                  |
| 🔑 **Secrets Manager**        | Generates the storage signing secret                                    | No secret is ever stored in the repo                                     |
| 🌐 **Amplify Hosting**        | Builds and serves the React app ([amplify.yml](amplify.yml))            | Static hosting with HTTPS                                                |
| 🛂 **IAM**                    | One least-privilege role per function                                   | e.g. the weather job can only read and put rows, nothing else            |

### The 3 background jobs

| Job                | Runs every | What it does                                                                                 |
| ------------------ | :--------: | -------------------------------------------------------------------------------------------- |
| ⌛ Expire claims   |   1 min    | Releases claims nobody picked up in time and puts the stock back on the shelf                |
| 🌡️ Update weather  |   30 min   | Fetches each shelter area's temperature and sets its cold boost                              |
| 🚨 Check shortages |   15 min   | Alerts admins and the shelter once about Critical/High requests still uncovered after 60 min |

### Proven on live AWS (2026-12-19)

| Check                                       | Result                                         |
| ------------------------------------------- | ---------------------------------------------- |
| 20 parallel claims on 10 blankets           | **1 success, 19 safe rejections**, 5 of 5 runs |
| Live smoke test                             | **30 / 30 pass**                               |
| Contract tests against real DynamoDB and S3 | **36 / 36 pass**                               |
| Photo upload → Delivered → Confirmed        | ✅ identical bytes downloaded by the shelter   |

More detail: [docs/AWS_EXPLAINED.md](docs/AWS_EXPLAINED.md) explains every resource in
plain words, and [docs/CUTOVER_CHECKLIST.md](docs/CUTOVER_CHECKLIST.md) holds the live results.

---

## 🗂️ How the data works

### One table, many kinds of rows

Everything lives in **one DynamoDB table** with keys `PK` and `SK` and four indexes.
Every read is a direct lookup or a single-partition query: no scans in normal use.

| Row          | PK                | SK                    | Holds                                           |
| ------------ | ----------------- | --------------------- | ----------------------------------------------- |
| Organisation | `ORG#<orgId>`     | `PROFILE`             | name, type, area, map location                  |
| Stock        | `ORG#<centreId>`  | `STOCK#<itemId>`      | `available`, `reserved`                         |
| Ledger       | `ORG#<centreId>`  | `LEDGER#<time>#<id>`  | one immutable stock movement                    |
| Request      | `REQ#<reqId>`     | `META`                | item, qty needed, remaining, urgency            |
| Claim        | `CLAIM#<claimId>` | `META`                | who, what, status, proof photo key              |
| User / alert | `USER#<userId>`   | `PROFILE` / `NOTIF#…` | profile and in-app alerts                       |
| Catalog      | `CATALOG`         | `ITEM#<itemId>`       | item names (size is in the id, e.g. `JACKET-L`) |
| Sign-up      | `REG#<userId>`    | `META`                | pending / approved / rejected                   |

Stock and ledger share the centre's partition, so one query returns either.
Full design and all 26 access patterns: [docs/DATA_MODEL.md](docs/DATA_MODEL.md).

### The claim transaction (the heart of the app)

A claim is **one `TransactWriteItems` with 4 operations**. Either all succeed or none do.

| #   | Writes to | Only if...                           | Change                          |
| --- | --------- | ------------------------------------ | ------------------------------- |
| 1   | Stock     | `available >= qty`                   | available − qty, reserved + qty |
| 2   | Request   | `remaining >= qty` and not cancelled | remaining − qty                 |
| 3   | Claim     | this claim id does not exist yet     | new claim, status `CLAIMED`     |
| 4   | Ledger    | always                               | new immutable row               |

**Why 20 people can't double-book 10 blankets:** DynamoDB checks each condition against the
value _at the moment of writing_. The first claim drops `available` to 0, so every later
claim fails its condition and is cancelled whole. The loser sees a designed
"someone beat you to it" screen with the next best task.

**Why double-clicking is safe:** the browser creates the claim id once and reuses it.
The same id always gets the same answer and is never applied twice.

### Rules that keep the data honest

- 📒 **Every stock change writes a ledger row.** There is no stored balance; the screen
  adds the rows up when it reads them.
- 🧮 **Request status is calculated on read**, never saved, so it can never go stale.
- ✂️ **Lowering a need follows one code path:** trim the newest claims first, return the
  stock, write ledger rows, alert the volunteers. Delivered or confirmed claims are never trimmed.
- 🧪 **Proof Lab data is hidden** from the task board, map and KPIs.

---

## 🔒 Security

| Layer             | What it checks                                                                                   |
| ----------------- | ------------------------------------------------------------------------------------------------ |
| 1. API Gateway    | token signature, issuer and audience; bad tokens get 401 before Lambda runs                      |
| 2. Inside the API | token checked again, exactly one role, right role for the route                                  |
| 3. Ownership      | the row's org or user must match the token, otherwise 404                                        |
| 4. Input          | every body and query is validated with zod                                                       |
| 5. Photos         | only the claim's own volunteer gets an upload URL; the file must really be a JPEG/PNG under 5 MB |

Also in place:

- The S3 bucket is fully private, encrypted, and accepts HTTPS only.
- CORS allows one origin only.
- Role, user id and org id come **only** from the verified token, never the request body.
- No secrets in the repo; the demo login is refused at startup on AWS.

---

## 🚀 Run it locally

**You need:** Node ≥ 20 and Docker Desktop running.

```bash
# 1. install
npm install

# 2. start DynamoDB Local and wait for it
npm run ddb:up && npm run ddb:wait

# 3. load the sample data (safe to run twice)
npm run seed

# 4. start the API and the web app together
npm run dev

# 5. open http://localhost:5173 and press "Try as Volunteer"
```

Step 4 starts DynamoDB by itself, so steps 2 and 3 are only needed the first time
(or after `npm run reset`).

| URL                          | What             |
| ---------------------------- | ---------------- |
| http://localhost:5173        | Web app          |
| http://localhost:3000/health | API health check |
| http://localhost:8000        | DynamoDB Local   |

<details>
<summary><b>Useful commands</b></summary>

| Command            | What it does              |
| ------------------ | ------------------------- |
| `npm run dev`      | API + web app together    |
| `npm run reset`    | wipe the table and reseed |
| `npm run seed`     | load sample data          |
| `npm run ddb:down` | stop DynamoDB Local       |
| `npm run verify`   | typecheck + lint + tests  |

</details>

<details>
<summary><b>Configuration</b></summary>

No `.env` is needed for a local run. `backend/src/config.ts` defaults to `APP_ENV=local`
and `DDB_ENDPOINT=http://localhost:8000`, and locally turns on the admin "Reset demo data"
button (`ALLOW_DEMO_RESET`, off by default on AWS).

Nothing reads a `.env` file: [.env.example](.env.example) documents every variable, and you
override one by setting it in your shell before `npm run dev`.

</details>

<details>
<summary><b>Without Docker</b></summary>

DynamoDB Local also ships as a Java jar. Any DynamoDB-compatible endpoint works:

```bash
DDB_ENDPOINT=http://localhost:8000 npm run seed
```

</details>

<details>
<summary><b>Languages</b></summary>

The header has a language switcher with 7 languages: English, Hindi, Bengali, Gujarati,
Marathi, Tamil and Telugu. Item names come from the catalog in DynamoDB, not from the
translation files. The choice is remembered in `localStorage` and also sets `<html lang>`.

Alert and activity-feed sentences are written by the server and stay in English; see
[docs/PROGRESS.md](docs/PROGRESS.md) for why.

</details>

<details>
<summary><b>Deploy to AWS</b></summary>

See [docs/DEPLOY_STEPS.md](docs/DEPLOY_STEPS.md) for the full `sam deploy` walkthrough and
[docs/CUTOVER_CHECKLIST.md](docs/CUTOVER_CHECKLIST.md) for the checks to run afterwards.

</details>

---

## 🧪 Testing

```bash
npm run verify       # typecheck + lint + unit/integration tests
npm run verify:all   # the above, then the Playwright end-to-end suite
```

`npm run test` needs DynamoDB Local running: database tests talk to the real DynamoDB API,
never a mock.

| Suite                   | Count (Phase 12)                 |
| ----------------------- | -------------------------------- |
| Backend                 | 616 passed, 4 skipped (AWS-only) |
| Frontend                | 167 passed                       |
| End-to-end (Playwright) | 6 passed                         |

<details>
<summary><b>End-to-end tests</b></summary>

```bash
npx playwright install chromium   # once
npm run ddb:up && npm run ddb:wait
npm run e2e                       # or: npm run e2e:ui
```

Playwright starts its own API (port 3100) and web server (port 5174) against a separate
`WinterRelief-e2e` table, so it never touches your dev data. Scheduled jobs are off in E2E
so nothing expires mid-test.

| Spec                        | What it proves                                                                        |
| --------------------------- | ------------------------------------------------------------------------------------- |
| `e2e/a-full-flow.spec.ts`   | claim → picked up → in transit → proof → delivered → confirmed, across three browsers |
| `e2e/b-race.spec.ts`        | two volunteers, one bundle: one wins, the other gets the lost-race screen             |
| `e2e/c-reconcile.spec.ts`   | a shelter lowers its need mid-route; the volunteer is alerted and stock returns       |
| `e2e/d-idempotency.spec.ts` | double-clicking Claim, or reloading mid-claim, books exactly once                     |
| `e2e/e-language.spec.ts`    | the language switch reaches the real screens and survives a reload                    |

> ⚠️ Do not run `npm run ddb:up` while `npm run test` is running: Docker can recreate the
> container and every running suite fails with socket hang-ups that look like real bugs.

</details>

---

## 📁 Project structure

```
backend/src/core            pure business logic (claim, lifecycle, reconcile, scoring, jobs)
backend/src/ports           interfaces: Db, Storage, Notifier, Auth, Clock, IdGen, Scheduler, Metrics
backend/src/adapters/local  DynamoDB Local, disk storage, console notifier, demo auth, cron
backend/src/adapters/aws    Cognito, S3, SNS, EMF metrics
backend/src/http            Fastify app; thin routes
backend/src/lambda          Lambda entry points (API + 3 jobs)
frontend/                   Vite + React + Tailwind; talks only to VITE_API_URL
frontend/src/i18n           translations for 7 languages
scripts/                    seed, reset, wait-for-ddb, AWS helpers
e2e/                        Playwright specs
template.yaml               all AWS infrastructure (SAM)
docs/                       design and progress documents
```

---

## 📚 More docs

| Document                                               | Read it for                                  |
| ------------------------------------------------------ | -------------------------------------------- |
| [docs/DATA_MODEL.md](docs/DATA_MODEL.md)               | single-table design and every access pattern |
| [docs/AUTH_MATRIX.md](docs/AUTH_MATRIX.md)             | every route × every role, enforced by a test |
| [docs/AWS_EXPLAINED.md](docs/AWS_EXPLAINED.md)         | every AWS resource in plain words            |
| [docs/DEPLOY_STEPS.md](docs/DEPLOY_STEPS.md)           | how to deploy                                |
| [docs/CUTOVER_CHECKLIST.md](docs/CUTOVER_CHECKLIST.md) | live AWS verification results                |
| [docs/DEMO_SCRIPT.md](docs/DEMO_SCRIPT.md)             | the demo walkthrough                         |
| [docs/PROGRESS.md](docs/PROGRESS.md)                   | what was built, decisions, known issues      |
| [AGENTS.md](AGENTS.md)                                 | the rules this project is built to           |

<div align="center">

_Event-driven alerts with a 5-second refresh. All accounts and data shown are sample data._

</div>
