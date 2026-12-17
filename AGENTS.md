# WinterRelief: AGENTS.md (master rules, read before every task)

## Your role
Act as a senior software engineer with strong backend, full-stack and AWS experience, working on a
hackathon (Amazon AWS Winter Hack) with a real deadline. Write correct, tested, boring code.
Never say something works unless you ran it. If a requirement is ambiguous or risky, ask before coding.
If a test fails, fix the code or explain the cause. Never weaken or delete a test to make it pass.

## Product
WinterRelief matches donated winter items (blankets, jackets, sweaters, socks) from Donation Centres to
Shelters that need them, through Volunteers who claim delivery tasks.
Core loop: Collect > Match > Claim > Deliver > Verify.
Pitch: donated warmth reaches the shelter that needs it most, with no double-booking, no wasted stock,
and a proof trail for every delivery. Roles: centre, shelter, volunteer, admin.
Judged on: idea/impact, AWS integration, design/usability, execution, demo video.
Judges will click around and try to break it.

## Build strategy: LOCAL FIRST, AWS-READY
1. Build and fully test everything locally first. AWS comes only in the last phases.
2. Local DB = DynamoDB Local (docker, port 8000), single table, real DynamoDB API.
   Never use SQLite or in-memory fakes. Never mock the claim transaction.
3. Hexagonal layout:
   backend/src/core            pure business logic. NO imports of fastify, @aws-sdk, node:fs, adapters, process.env
   backend/src/ports           interfaces: Db, Storage, Notifier, Auth, Clock, IdGen, Scheduler, Metrics
   backend/src/adapters/local  DynamoDB Local, disk storage with signed local URLs, console+in-app notifier,
                               demo JWT auth, node-cron scheduler, no-op metrics
   backend/src/adapters/aws    Cognito, S3, SNS, EventBridge handlers, EMF metrics (AWS phases ONLY)
   backend/src/http            Fastify app. Routes are thin: zod validate > call core > respond
4. Config only via src/config.ts (zod-validated env). APP_ENV=local|aws. No hardcoded localhost URLs,
   no AWS keys, no secrets in the repo.
5. ESLint no-restricted-imports enforces rule 3. A violation fails `npm run verify`.
6. Frontend talks only to VITE_API_URL and uses an AuthClient interface (local demo-login now, Cognito later).
7. Each port has ONE shared contract-test suite, run against local adapters now and AWS adapters later.
8. User IDs are opaque strings. Never assume their format (Cognito uses UUID `sub`).

## Domain rules (do not change)
1. The server is the source of truth. The UI never fakes a claim success.
2. ALL stock/claim changes use TransactWriteItems with ConditionExpressions. Never read-then-write stock.
3. Claim = ONE transaction, 4 operations: (1) stock: condition available >= qty, available -= qty,
   reserved += qty; (2) request: condition remaining >= qty AND attribute_not_exists(cancelledAt),
   remaining -= qty; (3) put claim: condition attribute_not_exists(PK); (4) put ledger row.
4. claimId is a client-generated idempotency key. Same claimId = same result, never double-applied.
5. Task board is computed live, not stored. score (0-100) = urgency + cold + distance + waiting:
   urgency (0-40): CRITICAL 40, HIGH 30, NORMAL 15, LOW 5
   cold (0-20): AREA(shelter.area).coldBoost, capped at 20
   distance (0-25): 25 * (1 - min(km,20)/20), haversine from volunteer location to centre
   waiting (0-15): 15 * min(hoursSinceCreated, 24) / 24
   Return a per-factor breakdown [{factor, points, max, reason}] for the "Why this match" panel.
6. Claim states: CLAIMED > PICKED_UP (centre) > IN_TRANSIT (volunteer) > DELIVERED + proof (volunteer)
   > CONFIRMED (shelter). Plus EXPIRED (only from CLAIMED, by job) and TRIMMED (qty reduced to 0).
   Enforce role AND ownership on every transition. Invalid transition = 409.
7. Stock lifecycle (item = available + reserved):
   claim: available -q, reserved +q | PICKED_UP: reserved -q | EXPIRED or trimmed while CLAIMED: available +q, reserved -q
   | trimmed after pickup: available +q (volunteer returns goods) | DELIVERED/CONFIRMED: no stock change.
8. Request status is DERIVED, never stored: Cancelled if cancelledAt; Completed if confirmedQty == qtyNeeded;
   Covered if remaining == 0; Partially covered if remaining < qtyNeeded; else Open.
   Invariant: remaining = qtyNeeded - sum(qty of claims in CLAIMED, PICKED_UP, IN_TRANSIT, DELIVERED, CONFIRMED).
9. Reconciliation (shelter lowers need or cancels) is ONE code path: trim newest claims first, return stock,
   mark TRIMMED, ledger rows, notify volunteers. Never trim DELIVERED or CONFIRMED claims.
10. Every stock change writes an immutable ledger row (deltaAvailable, deltaReserved, reason, refId).
    No stored balance. The UI computes the running balance when reading.
11. Validate all input with zod. Role, userId and orgId come ONLY from the verified token, never the body.
    Every route checks ownership (no IDOR: a user must never read or change another org's data).
12. Wording: "event-driven alerts" with 5-second polling. Never claim "real-time".
13. All demo accounts and data are labelled sample data. Proof Lab data (lab=true) is hidden from the task
    board, map and KPIs.

## UX rules
One main action per screen. Volunteer = mobile-first, centre/admin = desktop-first.
Colours: navy #0B1F33 headers, ice blue #EAF2F8 background, amber #F5A524 primary buttons.
Urgency chips (Critical red, High orange, Normal blue, Low grey) always with icon + label, never colour alone.
Inter font, Lucide icons, cards, generous spacing. Skeleton loaders, friendly empty states, clear error text.
The lost-race (409) screen is a designed feature, not an error page.

## Out of scope (do NOT build)
Multi-centre trip planning engine, human approval of each allocation, an ASSIGNED state,
size/condition fields (size is part of the item id, e.g. JACKET-L), "real-time" claims.

## Working protocol (every phase)
1. First write a short plan: files to touch, risks, open questions. WAIT for my "approved".
2. Code in small steps. Do not refactor unrelated files.
3. Run `npm run verify` (typecheck + lint + tests). Report pass/fail honestly with real output.
4. Append to docs/PROGRESS.md: what was built, key decisions, known issues. Then suggest a commit message.
