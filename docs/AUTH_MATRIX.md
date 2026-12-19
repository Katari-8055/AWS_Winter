# Auth matrix

Every route the API registers, and the status each kind of caller gets. Enforced by
`backend/test/auth-matrix.test.ts`, which:

1. enumerates the routes Fastify actually registers and fails if any route is missing
   from this table, or if this table names a route that is not registered;
2. fires every row's probe as each of the five callers below, against real DynamoDB
   Local with freshly seeded sample data, and fails on any status that differs;
3. builds the app with `APP_ENV=aws` and checks that exactly the rows marked
   **local only** are absent there.

Editing a cell here without changing the code, or the code without changing the cell,
fails `npm run verify`.

## Callers

| Column    | Token                                                | Org            |
| --------- | ---------------------------------------------------- | -------------- |
| volunteer | `vol-demo`                                           | none           |
| shelter   | `shelter-demo`                                       | `shelter-a`    |
| centre    | `centre-demo`                                        | `centre-north` |
| admin     | `admin-demo`                                         | none           |
| anonymous | no `Authorization` header                            |                |

## Rules

- **No or invalid token → 401.** Missing, malformed, tampered, expired, or signed with any
  key the verifier does not trust. On AWS that includes every demo (HS256) token.
- **Wrong role → 403.** The answer is about the caller, so it leaks nothing about the row.
- **Another org's resource, addressed by id → 404**, with the same body as an id that does
  not exist ("that exists but is not yours" is itself a leak). This covers `:id` in the
  path AND an org id the caller names in the query or body (`centreId`, `shelterId`).
- **Routes that act on the caller's own org** (no id given) answer 403 when the role is
  wrong or the account has no org.
- **Admin passes every ownership check**, but not every role check: an admin cannot claim
  (`POST /claims` is volunteer-only) or read the volunteer task board.
- Role, user id and org id come ONLY from the verified token (AGENTS.md rule 11).
- **A token with no role** (signed up, waiting for an admin) is a 403 `NO_ROLE` on every
  route except `GET /registrations/me` and `POST /registrations`, the only two that accept
  it. Every caller in the table holds a role, so `POST /registrations` is a 409 for all of
  them: signing up again never changes an existing role (`backend/test/registration.test.ts`
  covers the role-less caller).

## Probes

A probe names the fixture a row is fired at. Ids below are seeded sample data.

| Probe                     | What is fired                                                                           |
| ------------------------- | --------------------------------------------------------------------------------------- |
| `-`                       | the route with no id and an empty or minimal valid body                                  |
| `own`                     | an id or org that belongs to the column's caller (`req-a-blanket`, `centre-north`, ...) |
| `other-org`               | an id or org that belongs to someone else (`req-b-blanket`, `centre-south`, `shelter-b`) |
| `pickup-own`              | `PICKED_UP` on a CLAIMED claim at `centre-north`                                         |
| `pickup-other-centre`     | `PICKED_UP` on a CLAIMED claim at `centre-south`                                         |
| `transit-other-volunteer` | `IN_TRANSIT` on `vol-demo-2`'s PICKED_UP claim                                           |
| `confirm-other-shelter`   | `CONFIRMED` on a DELIVERED claim for `shelter-b`                                         |
| `other-volunteer`         | a proof upload URL for `vol-demo-2`'s IN_TRANSIT claim                                   |
| `unsigned`                | `/local-storage/proofs/...` with no signature (the bearer token is ignored)              |
| `pending`                 | a PENDING sign-up written for the row (a fresh user id each time)                        |

## Matrix

Statuses are for `APP_ENV=local`. The test app is built with `ALLOW_DEMO_RESET=true` so
the reset row can be exercised; with it off, an admin gets 404 there (see
`backend/test/admin.test.ts`).

<!-- matrix:start -->

| Method | Path                         | Probe                   | volunteer | shelter | centre | admin | anonymous | Ownership rule                                                                                       |
| ------ | ---------------------------- | ----------------------- | --------- | ------- | ------ | ----- | --------- | ---------------------------------------------------------------------------------------------------- |
| GET    | /health                      | -                       | 200       | 200     | 200    | 200   | 200       | public; no data                                                                                      |
| POST   | /auth/demo-login             | -                       | 200       | 200     | 200    | 200   | 200       | **local only**; token ignored; signs in seeded `sample` accounts only                                 |
| GET    | /auth/me                     | -                       | 200       | 200     | 200    | 200   | 401       | the caller's own token claims                                                                        |
| POST   | /auth/local/signup           | -                       | 201       | 201     | 201    | 201   | 201       | **local only**; token ignored; creates an unconfirmed email + password account (Cognito's job on AWS) |
| POST   | /auth/local/resend           | -                       | 200       | 200     | 200    | 200   | 200       | **local only**; token ignored; a new code for an unconfirmed account                                 |
| POST   | /auth/local/confirm          | -                       | 200       | 200     | 200    | 200   | 200       | **local only**; token ignored; the 6-digit code confirms the email; idempotent                       |
| POST   | /auth/local/login            | -                       | 200       | 200     | 200    | 200   | 200       | **local only**; token ignored; role in the token only once an admin approved the account             |
| POST   | /auth/local/refresh          | -                       | 200       | 200     | 200    | 200   | 401       | **local only**; a fresh token for the caller from the table now (role once approved)                |
| GET    | /registrations/me            | -                       | 200       | 200     | 200    | 200   | 401       | the caller's own sign-up only (id from the token); accepts a token with no role yet                  |
| POST   | /registrations               | -                       | 409       | 409     | 409    | 409   | 401       | a token with NO role only (else 409); identity and email from the token; never admin                 |
| GET    | /admin/registrations         | -                       | 403       | 403     | 403    | 200   | 401       | admin only                                                                                           |
| POST   | /admin/registrations/:userId/approve | pending         | 403       | 403     | 403    | 200   | 401       | admin only; grants the role and creates the org                                                      |
| POST   | /admin/registrations/:userId/reject  | pending         | 403       | 403     | 403    | 200   | 401       | admin only                                                                                           |
| GET    | /activity                    | -                       | 200       | 200     | 200    | 200   | 401       | network feed; Proof Lab rows hidden from non-admins                                                  |
| GET    | /stats                       | -                       | 200       | 200     | 200    | 200   | 401       | network KPIs; no per-org data                                                                        |
| GET    | /catalog                     | -                       | 200       | 200     | 200    | 200   | 401       | public catalogue                                                                                     |
| GET    | /orgs                        | -                       | 200       | 200     | 200    | 200   | 401       | names and map pins of all orgs; Proof Lab orgs hidden from non-admins                                |
| PATCH  | /orgs/:id/verify             | other-org               | 403       | 403     | 403    | 200   | 401       | admin only                                                                                           |
| GET    | /tasks                       | -                       | 200       | 403     | 403    | 403   | 401       | volunteer only; computed for the caller                                                              |
| POST   | /claims                      | -                       | 201       | 403     | 403    | 403   | 401       | volunteer only; volunteer id from the token                                                          |
| GET    | /claims                      | -                       | 200       | 200     | 200    | 200   | 401       | scoped: own claims / own centre's / own shelter's / all                                              |
| PATCH  | /claims/:id/status           | pickup-own              | 403       | 403     | 200    | 200   | 401       | each step has one role (rule 6); owner of that role, else 404                                        |
| PATCH  | /claims/:id/status           | pickup-other-centre     | 403       | 403     | 404    | 200   | 401       | another centre's claim is not found                                                                  |
| PATCH  | /claims/:id/status           | transit-other-volunteer | 404       | 403     | 403    | 200   | 401       | another volunteer's claim is not found                                                               |
| PATCH  | /claims/:id/status           | confirm-other-shelter   | 403       | 404     | 403    | 200   | 401       | another shelter's delivery is not found                                                              |
| GET    | /claims/:id/proof-url        | own                     | 200       | 200     | 200    | 200   | 401       | the claim's volunteer, centre and shelter, and admin                                                 |
| GET    | /claims/:id/proof-url        | other-org               | 404       | 404     | 404    | 200   | 401       | anyone else: not found                                                                               |
| POST   | /uploads/proof-url           | own                     | 201       | 403     | 403    | 201   | 401       | the claim's own volunteer (or admin)                                                                 |
| POST   | /uploads/proof-url           | other-volunteer         | 404       | 403     | 403    | 201   | 401       | another volunteer's claim is not found                                                               |
| POST   | /centre/stock                | own                     | 403       | 403     | 200    | 403   | 401       | own centre; an admin must name `centreId` (no org of its own: 403)                                   |
| POST   | /centre/stock                | other-org               | 403       | 403     | 404    | 200   | 401       | another centre is not found                                                                          |
| GET    | /centre/stock                | own                     | 403       | 403     | 200    | 400   | 401       | own centre; an admin must name `centreId` (400)                                                      |
| GET    | /centre/stock                | other-org               | 403       | 403     | 404    | 200   | 401       | another centre is not found                                                                          |
| GET    | /centre/ledger               | own                     | 403       | 403     | 200    | 400   | 401       | own centre; an admin must name `centreId` (400)                                                      |
| GET    | /centre/ledger               | other-org               | 403       | 403     | 404    | 200   | 401       | another centre is not found                                                                          |
| POST   | /requests                    | own                     | 403       | 201     | 403    | 403   | 401       | own shelter; an admin must name `shelterId` (no org of its own: 403)                                 |
| POST   | /requests                    | other-org               | 403       | 404     | 403    | 201   | 401       | another shelter is not found                                                                         |
| GET    | /requests                    | -                       | 200       | 200     | 200    | 200   | 401       | shelter: own; volunteer/centre: all non-lab; admin: all                                              |
| PATCH  | /requests/:id                | own                     | 403       | 200     | 403    | 200   | 401       | the owning shelter (or admin)                                                                        |
| PATCH  | /requests/:id                | other-org               | 403       | 404     | 403    | 200   | 401       | another shelter's request is not found                                                               |
| POST   | /requests/:id/cancel         | own                     | 403       | 200     | 403    | 200   | 401       | the owning shelter (or admin); cancelling twice is a 200 no-op                                       |
| POST   | /requests/:id/cancel         | other-org               | 403       | 404     | 403    | 200   | 401       | another shelter's request is not found                                                               |
| GET    | /notifications               | -                       | 200       | 200     | 200    | 200   | 401       | the caller's own inbox only                                                                          |
| POST   | /notifications/read          | -                       | 200       | 200     | 200    | 200   | 401       | the caller's own inbox only; foreign ids are simply not found                                        |
| GET    | /admin/jobs                  | -                       | 403       | 403     | 403    | 200   | 401       | admin only                                                                                           |
| POST   | /admin/jobs/:name/run        | -                       | 403       | 403     | 403    | 200   | 401       | admin only                                                                                           |
| GET    | /admin/stock                 | -                       | 403       | 403     | 403    | 200   | 401       | admin only; Proof Lab stock excluded                                                                 |
| GET    | /admin/deliveries            | -                       | 403       | 403     | 403    | 200   | 401       | admin only; Proof Lab claims excluded                                                                |
| POST   | /admin/weather/override      | -                       | 403       | 403     | 403    | 200   | 401       | admin only                                                                                           |
| POST   | /admin/reset-demo            | -                       | 403       | 403     | 403    | 200   | 401       | admin only, AND 404 unless `ALLOW_DEMO_RESET`                                                        |
| POST   | /admin/lab/burst             | -                       | 200       | 403     | 403    | 200   | 401       | admin and volunteer (Phase 9; the Proof Lab page on AWS); fires the 20 lab claims server-side as the lab volunteer; no input |
| POST   | /lab/reset                   | -                       | 200       | 403     | 403    | 200   | 401       | admin and volunteer (deliberate: the volunteer Proof Lab page resets); lab fixtures only, no input   |
| GET    | /lab/state                   | -                       | 200       | 403     | 403    | 200   | 401       | admin and volunteer; lab fixtures only                                                               |
| PUT    | /local-storage/\*            | unsigned                | 403       | 403     | 403    | 403   | 403       | **local only**; the HMAC signature is the authorisation, as with an S3 presigned URL                 |
| GET    | /local-storage/\*            | unsigned                | 403       | 403     | 403    | 403   | 403       | **local only**; as above                                                                             |

<!-- matrix:end -->

## On AWS

`APP_ENV=aws` registers every row above **except** the ones marked **local only**:
`POST /auth/demo-login` and `/auth/local/*` do not exist (Cognito signs people up and in), and `/local-storage/*`
does not exist (the browser talks to S3 directly). The test checks this. The demo token
verifier is refused at startup on AWS, so a token signed with the published local secret
is a 401 on every protected route (`backend/test/auth-env.test.ts`).
