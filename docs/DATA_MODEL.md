# Data model — single table, four indexes

Table name from `TABLE_NAME` (default `WinterRelief`). Keys `PK` / `SK`.
Indexes `GSI1`–`GSI4`, each `<name>PK` / `<name>SK`, projection ALL. On-demand billing.
TTL attribute: `ttl` (activity feed only).

Every key string in the codebase is built by [`backend/src/core/keys.ts`](../backend/src/core/keys.ts).
Nothing else concatenates a `#`.

## Entities

| Entity | PK | SK | Indexes |
|---|---|---|---|
| ORG | `ORG#<orgId>` | `PROFILE` | GSI2: `ORG_<type>` / `<area>#<orgId>` |
| USER | `USER#<userId>` | `PROFILE` | GSI2: `ROLE_<role>` / `<orgId\|NO_ORG>#<userId>` |
| ITEM (catalog) | `CATALOG` | `ITEM#<itemId>` | — |
| STOCK | `ORG#<centreId>` | `STOCK#<itemId>` | GSI1: `ITEM#<itemId>` / `CENTRE#<centreId>` |
| REQUEST | `REQ#<reqId>` | `META` | GSI1: `SHELTER#<shelterId>` / `<createdAt>#<reqId>`<br>GSI2: `REQ_ALL` / `<createdAt>#<reqId>` |
| CLAIM | `CLAIM#<claimId>` | `META` | GSI1: `VOL#<volunteerId>` / `<createdAt>#<claimId>`<br>GSI2: `REQ#<requestId>` / `<createdAt>#<claimId>`<br>GSI4: `CENTRE#<centreId>` / `<createdAt>#<claimId>`<br>**GSI3 (sparse)**: `OPEN_CLAIM` / `<expiresAt>#<claimId>` |
| LEDGER | `ORG#<centreId>` | `LEDGER#<isoTs>#<ulid>` | GSI4: `REF#<refId>` / `<isoTs>#<ulid>` |
| NOTIF | `USER#<userId>` | `NOTIF#<isoTs>#<ulid>` | — |
| ACTIVITY | `ACTIVITY` | `<isoTs>#<ulid>` | — (TTL on `ttl`) |
| AREA | `AREA#<area>` | `WEATHER` | — |
| WEATHER OVERRIDE | `WXOVR#<area>` | `META` | — (TTL on `ttl`; expiry also checked in code). Phase 8, S6: shared by every Lambda instance |
| STATS | `STATS` | `GLOBAL` | — |
| REGISTRATION (sign-up) | `REG#<userId>` | `META` | GSI2: `REG_<status>` / `<createdAt>#<userId>` (status PENDING, APPROVED or REJECTED; moves when an admin decides) |
| LOCAL ACCOUNT (APP_ENV=local only) | `LOCALACCT#<email>` | `META` | GSI2: `LOCALACCT_ALL` / `<email>`. scrypt password hash, SHA-256 code hash, attempts. On AWS Cognito holds this |

## Access patterns

Every pattern is a `GetItem` or a single-partition `Query`. The only `Scan` in the
codebase is `deleteAll`, used by reset and tests.

Each row has a passing test in
[`backend/test/access-patterns.test.ts`](../backend/test/access-patterns.test.ts).

| # | Pattern | Op | Key / index |
|---|---|---|---|
| 1 | Get org profile | GetItem | `PK=ORG#<orgId>`, `SK=PROFILE` |
| 2 | List all centres / all shelters | Query GSI2 | `GSI2PK=ORG_centre` \| `ORG_shelter` |
| 2b | Shelters in one area | Query GSI2 | + `GSI2SK begins_with <area>#` |
| 3 | Get user profile | GetItem | `PK=USER#<userId>`, `SK=PROFILE` |
| 4 | List catalog items | Query | `PK=CATALOG`, `SK begins_with ITEM#` |
| 5 | Centre stock, all items | Query | `PK=ORG#<centreId>`, `SK begins_with STOCK#` |
| 6 | One stock row | GetItem | `PK=ORG#<centreId>`, `SK=STOCK#<itemId>` |
| 7 | Which centres hold item X | Query GSI1 | `GSI1PK=ITEM#<itemId>` |
| 8 | A shelter's requests | Query GSI1 | `GSI1PK=SHELTER#<shelterId>` |
| 9 | All requests | Query GSI2 | `GSI2PK=REQ_ALL` |
| 10 | Get one request | GetItem | `PK=REQ#<reqId>`, `SK=META` |
| 11 | Get one claim | GetItem | `PK=CLAIM#<claimId>`, `SK=META` |
| 12 | A volunteer's claims | Query GSI1 | `GSI1PK=VOL#<volunteerId>` |
| 13 | Claims of a request | Query GSI2 | `GSI2PK=REQ#<requestId>` |
| 14 | Claims of a centre | Query GSI4 | `GSI4PK=CENTRE#<centreId>` |
| 15 | Expired CLAIMED claims | Query GSI3 | `GSI3PK=OPEN_CLAIM`, `GSI3SK < <nowIso>` |
| 16 | Centre ledger, newest first | Query | `PK=ORG#<centreId>`, `SK begins_with LEDGER#`, desc |
| 17 | Ledger rows for one claim | Query GSI4 | `GSI4PK=REF#<refId>` |
| 18 | User notifications | Query | `PK=USER#<userId>`, `SK begins_with NOTIF#`, desc |
| 19 | Recent activity | Query | `PK=ACTIVITY`, desc, `Limit n` |
| 20 | Area weather | GetItem | `PK=AREA#<area>`, `SK=WEATHER` |
| 21 | Stats | GetItem | `PK=STATS`, `SK=GLOBAL` |
| 21b | Area weather override | GetItem (eventually consistent) | `PK=WXOVR#<area>`, `SK=META` |
| 22 | Every user holding a role | Query GSI2 | `GSI2PK=ROLE_<role>` |
| 23 | The users of one org | Query GSI2 | `GSI2PK=ROLE_<role>`, `GSI2SK begins_with <orgId>#` |
| 24 | One user's sign-up | GetItem | `PK=REG#<userId>`, `SK=META` |
| 25 | Sign-ups by status, oldest first (admin queue) | Query GSI2 | `GSI2PK=REG_<status>` |
| 26 | Local account by email | GetItem | `PK=LOCALACCT#<email>`, `SK=META` |

## Design notes

### GSI3 is sparse, and that is load-bearing

`GSI3PK` / `GSI3SK` exist on a claim **only while `status === 'CLAIMED'`**. The expiry
sweep is therefore one query over just the claims that can still expire, rather than a
scan with a filter.

The cost: every transition out of `CLAIMED` **must** `REMOVE` both attributes in the same
transaction. `claimToRow` writes them conditionally, and the contract suite asserts both
that a sparse row appears and that removing the key drops it out of the index.

### Users are indexed by role, with the org id leading the sort key

Notifications go to USERS, but requests and stock belong to ORGS, so every alert needs a
translation from "this shelter" to "these people". Putting the role in `GSI2PK` and the
**org id first** in `GSI2SK` answers both questions this app actually asks from one index
entry:

- *tell the admins* - query the `ROLE_admin` partition (pattern 22).
- *tell this shelter's staff* - the same partition, `begins_with <orgId>#` (pattern 23).

A user with no org (volunteers, admins) sorts under the literal `NO_ORG`, so the key is
always well formed and the partition is never ragged. No new index was added for this.

`core/audience.ts` is the only code that performs the translation; everything that notifies
a group goes through it.

### Request status is derived, never stored

`Cancelled` if `cancelledAt`; `Completed` if `confirmedQty === qtyNeeded`; `Covered` if
`remaining === 0`; `Partially covered` if `remaining < qtyNeeded`; else `Open`.

The invariant `remaining = qtyNeeded - Σ qty of claims in CLAIMED|PICKED_UP|IN_TRANSIT|DELIVERED|CONFIRMED`
is maintained transactionally; status is computed on read.

### The ledger has no balance column

Every stock change writes an immutable row with `deltaAvailable` / `deltaReserved`.
The running balance is computed when reading. GSI4 (`REF#<refId>`) returns the full
movement history of a single claim in one query — the proof trail.

### Object storage: proof photos

Not DynamoDB, but part of the data model. Keys are
`proofs/<claimId>/<ulid>.<ext>`, `<ext>` being `jpg` or `png`.

The claim id is **in the key**, which is what makes "is this photo yours?" a string
comparison instead of a lookup. A volunteer cannot attach a photo issued for a different
delivery, and the key cannot name a path outside its own claim.

Locally the objects live on disk under `UPLOAD_DIR` (gitignored) with a `.meta.json`
sidecar holding the stored content type, reached through HMAC-signed URLs served at
`PUT|GET /local-storage/*`. On AWS the same keys become S3 objects behind presigned URLs,
and those routes disappear. `claim.proofKey` holds the key, never a URL: a URL expires,
a key does not.

### Reconciliation reads claims from a GSI, which is eventually consistent

`GSI2` (`REQ#<requestId>`) is how reconciliation finds a request's claims, and **every
global secondary index is eventually consistent** — a claim written a moment ago may not
be in it yet.

This is why `remaining` is never recomputed from that list and written back. Step 2 pins
`qtyNeeded` and `remaining` in its condition and adjusts them with arithmetic it already
holds; any correction afterwards is an `ADD` of a number already known, not a balance
derived from a possibly stale read. A missed claim can mean one less claim gets trimmed,
which the next pass picks up; it can never mean a wrong balance is written.

### Sign-ups: one row per user, and approval is one transaction

A sign-up is keyed by the user id from the verified token (the Cognito `sub`,
or the local account id), so a user has at most one. `POST /registrations`
writes it with `attribute_not_exists(PK) OR status = REJECTED`: a second
submit while waiting is 409, and a rejected user may apply again.

Approval is one TransactWriteItems: the sign-up goes PENDING to APPROVED
(condition `status = PENDING`, so two admins cannot both decide), the USER row
is put (`attribute_not_exists`), and for a centre or shelter a new ORG row is
put (`verified: true`, a fresh `org-<ulid>` id). Only after it commits does the
server add the Cognito group and `custom:orgId`. If that call fails the API says
502 DIRECTORY_FAILED; approving again repeats only the Cognito step.

`POST /admin/reset-demo` reads the REG and LOCALACCT partitions and the
non-sample USER and ORG rows first and writes them back after the reseed, so a
reset never deletes a real person's account. Their stock, requests and claims
are still wiped (see PROGRESS.md, known issues).

### Known trade-offs

- `PK=ACTIVITY` is a single hot partition. Fine at demo scale; shard by date
  (`ACTIVITY#<yyyy-mm-dd>`) if write volume ever justifies it.
- `STATS` counters must be updated with `ADD`, never read-then-write, or they drift
  under concurrent Proof Lab traffic.
- Ids must not contain `#`. `keys.ts` enforces this; Cognito `sub` is a UUID, so it holds.
- There is no "all claims" partition, so an admin's claim list fans out over `REQ_ALL`
  and then per request. Demo scale only; a `CLAIM_ALL` GSI would be the fix if it mattered.
- `deliveredQty` (the floor under `qtyNeeded`) is computed from that same eventually
  consistent index, so a delivery confirmed in the same instant as an edit can slip under
  the check. `remaining` stays correct either way; see the known issues in PROGRESS.md.

## Seed data

`backend/src/core/seed.ts`. Delhi NCR coordinates, fixed readable ids, every row
labelled `sample: true`.

Seeding is **idempotent**: every key is deterministic. Ledger rows in particular use a
fixed `SEED_TS` and a derived id rather than a fresh ULID — otherwise a second seed
would append duplicate ledger rows instead of overwriting them.

Request `createdAt` *is* relative to "now" so the waiting factor of the match score looks
alive in a demo. That is safe: a request's key is `REQ#<reqId>` / `META`, so a changed
`createdAt` updates the row in place.

| Fixture | Detail |
|---|---|
| Centres | `centre-north` (Pitampura), `centre-south` (Saket), `centre-lab` (Okhla, `lab=true`) |
| Stock | north 60/40/30/100, south 45/35/25/80, **lab exactly 10 BLANKET** |
| Shelters | `shelter-a`..`shelter-d` (Okhla, Seelampur, Rohini, Dwarka), mixed `verified`; `shelter-lab` |
| Requests | a: 50 BLANKET CRITICAL (40 people), b: 40 BLANKET HIGH, c: 30 JACKET-L NORMAL, d: 100 SOCKS LOW, lab: 20 BLANKET |
| Users | `vol-demo` (Karol Bagh), `shelter-demo`, `centre-demo`, `admin-demo` |
| Catalog | BLANKET कंबल, JACKET-L जैकेट, SWEATER-M स्वेटर, SOCKS मोज़े |

`seedDemoData(db, { userIds })` overrides the demo user ids, so the AWS phase can pass
Cognito `sub` values without touching the seed data itself.
