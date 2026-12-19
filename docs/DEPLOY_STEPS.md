# Deploy steps (you run these; nothing here was run against AWS)

Stack `winterrelief` in region **`ap-southeast-2` (Sydney)**. The project account's SCP allows
only this region: every `aws` and `sam` command below names it, and the scripts read it from
`samconfig.toml` / the stack outputs, never from a hardcoded default. Run every command from the repo
root, in this order. "Expected" shows the important lines, not every line.
`docs/AWS_EXPLAINED.md` explains each resource.

## 0. One-time setup

1. **Install the tools.**
   - AWS CLI v2: `winget install -e --id Amazon.AWSCLI`, or the MSI from
     https://awscli.amazonaws.com/AWSCLIV2.msi.
   - SAM CLI: `winget install -e --id Amazon.SAM-CLI` (already installed here: 1.175.0).
   - Open a new terminal afterwards so PATH picks both up.
2. **Set up credentials yourself** with `aws configure` or `aws configure sso`. Use an
   IAM user or role that may create CloudFormation stacks, IAM roles, Lambda, API
   Gateway, DynamoDB, S3, SNS, Cognito, Secrets Manager, EventBridge Scheduler and
   CloudWatch resources. Then check the account:

   ```
   aws sts get-caller-identity
   ```
   Expected: your `Account` and `Arn`.
3. **Check your Lambda concurrency quota.** A new account may be limited to 10:

   ```
   aws lambda get-account-settings --region ap-southeast-2
   ```
   Expected: `"AccountLimit": { ..., "ConcurrentExecutions": 1000, ... }`.
   - The same number is in the console: Service Quotas → AWS Lambda → "Concurrent
     executions".
   - If it says **10**, the browser Proof Lab (20 parallel requests) will see some 429s.
     Use the server-side burst in step 7, or ask for an increase in Service Quotas (it is
     free and usually approved within a day).
4. `npm ci` at the repo root, if you haven't already.

## 1. Check locally first (no AWS calls)

```
npm run verify
"C:\Program Files\Amazon\AWSSAMCLI\bin\sam.cmd" validate --lint --region ap-southeast-2
```
Expected: verify exits 0, then `template.yaml is a valid SAM Template`.

## 2. Build

```
sam build
```
Expected: four `Building codeuri: ...backend runtime: nodejs22.x architecture: arm64`
lines with `esbuild`, then `Build Succeeded`. The output is in `.aws-sam/` (gitignored).

## 3. First deploy (guided)

```
sam deploy --guided --stack-name winterrelief --region ap-southeast-2
```
Answer the prompts:

| Prompt | Answer |
| --- | --- |
| Parameter CorsOrigin | **Enter** (keeps `http://localhost:5173`; step 6 replaces it) |
| Parameter ClaimTtlSeconds | Enter (900) |
| Parameter ShortageWaitMinutes | Enter (60) |
| Parameter AllowDemoReset | **`true`** for the judged demo stack: it holds sample data only, and Admin → "Reset demo data" puts it back in one click, keeping the demo users' Cognito ids. Leave `false` on any stack that might hold real data |
| Parameter WeatherMode | Enter (`live`) |
| Parameter AlertEmail | your email |
| Confirm changes before deploy | `y` |
| Allow SAM CLI IAM role creation | `y` |
| Disable rollback | `n` |
| ApiFunction has no authentication. Is this okay? | `y`: this means `/health`. Every other route has the Cognito JWT authorizer |
| Save arguments to configuration file | `y` (writes `samconfig.toml`) |

Expected:
- A change set listing about 40 resources. Type `y`.
- After about 3 to 6 minutes: `Successfully created/updated stack - winterrelief in
  ap-southeast-2`, then the Outputs (`ApiUrl`, `UserPoolId`, ...).
- Within a minute, an email titled "AWS Notification - Subscription Confirmation".
  **Click the link**, or no alerts arrive.

Quick check (replace with your `ApiUrl`). On Windows, curl may fail with exit 35 (schannel
cannot reach the certificate revocation list): add `--ssl-no-revoke`.
```
curl --ssl-no-revoke https://<api-id>.execute-api.ap-southeast-2.amazonaws.com/health
```
Expected: `{"ok":true,"env":"aws",...}`. A protected route without a token, such as
`curl .../tasks`, returns 401.

## 4. Write the env files from the stack outputs

```
npm run outputs:env
```
Expected:
- `wrote .env.aws and frontend/.env.production from stack winterrelief (ap-southeast-2)`.
- The first time: `NOW: open .env.aws and set DEMO_PASSWORD`.

Then:
1. Open `.env.aws` and set `DEMO_PASSWORD`: 12+ characters with upper case, lower case
   and a digit.
   - **It is a throwaway demo password.** It ends up in the public frontend bundle as
     `VITE_DEMO_PASSWORD`, so anyone can sign in to the demo accounts.
   - **Never reuse it anywhere else.**
2. Run the same command again. It keeps your `DEMO_PASSWORD` and copies it into
   `frontend/.env.production`.

## 5. Seed the demo data and the Cognito users

```
npm run seed:aws
```
What it does:
- Creates or updates 5 Cognito users: `demo-volunteer`, `demo-shelter`, `demo-centre`,
  `demo-admin` and `lab-runner`.
- Sets their permanent password (never printed), their group and `custom:orgId`.
- Reads each `sub` and seeds the table with those ids. Everything is labelled sample data.

Expected: `wrote <n> rows to winterrelief-...` and `password: the DEMO_PASSWORD in
.env.aws (not printed)`.

- **Running it again is safe** while the table holds no claims.
- **If the table already holds claims, it refuses** and exits with code 2. Seeding over
  claims would break the stock books (pre-flight S1). Reset instead:

  ```
  npm run reset:aws -- --yes
  ```
  This wipes the table and reseeds it with the same Cognito ids. It runs from your
  laptop with your credentials, so it works even with `AllowDemoReset=false`.
  With `AllowDemoReset=true` (the judged stack), Admin → "Reset demo data" in the app
  does the same: it reads the demo users' ids first and reseeds with them.

## 6. Frontend on Amplify Hosting (console clicks)

1. Push the repo to GitHub (Amplify builds from git).
2. AWS console → **AWS Amplify** → region **Asia Pacific (Sydney) ap-southeast-2** → **Create new app** →
   **GitHub** → authorise → pick the repo and branch `main`.
3. Tick **"My app is a monorepo"** and set the root directory to `frontend`. Amplify
   finds `amplify.yml` at the repo root.
4. **Advanced settings → Environment variables:** paste the lines `outputs:env` printed:
   - `AMPLIFY_MONOREPO_APP_ROOT=frontend`
   - `VITE_API_URL`
   - `VITE_AUTH_MODE=cognito`
   - `VITE_AWS_REGION`
   - `VITE_COGNITO_USER_POOL_ID`
   - `VITE_COGNITO_CLIENT_ID`
   - `VITE_DEMO_PASSWORD` (the throwaway value from `.env.aws`)
5. **Save and deploy.** Expected: Provision, Build and Deploy turn green in about 3 to 5
   minutes, and you get a URL like `https://main.d1abc2def3.amplifyapp.com`.
   - **Check that the repo's `amplify.yml` is the one used.** The build log's preBuild must
     start with `amplify.yml (repo) in use`, then `node --version`, `npm --version`, `open
     files limit ...`, then `npm ci --workspace frontend --include-workspace-root`.
   - **If the log shows plain `npm install` / `npm run build` instead** (Phase 9: it did),
     Amplify is running its own build spec. Check: the app is a monorepo with root
     directory `frontend`; `AMPLIFY_MONOREPO_APP_ROOT=frontend` is set; and **Hosting →
     Build settings** shows the repo's spec (`applications:` → `appRoot: frontend`), not
     a spec edited under "Customize build settings". Remove any such override, save, and
     redeploy. The monorepo setting cannot be added to an existing app: recreate it.
   - **`EMFILE: too many open files` during `vite build`** was the Phase 9 failure: the
     build machine's open-files limit. Fixed in the code (fonts declared per script in
     `frontend/src/fonts.css`, Rollup `maxParallelFileOps: 64`), with `ulimit` in
     `amplify.yml` as a safety net. Reproduce on Linux:
     `docker run --ulimit nofile=1024:1024 ... node:22` with the repo copied in (not a
     Windows bind mount), then the `amplify.yml` commands from `frontend/`.
6. **Hosting → Rewrites and redirects → Manage → Add rewrite:**
   - source `</^[^.]+$|\.(?!(css|gif|ico|jpg|jpeg|js|png|txt|svg|woff|woff2|ttf|map|json|webp|webmanifest)$)([^.]+$)/>`
   - target `/index.html`
   - type `200 (Rewrite)`

   Without this, reloading `/tasks` gives a 404.

## 7. Second deploy: allow the Amplify origin

The API refuses every browser origin except `CorsOrigin` (pre-flight S5). Deploy again
with the Amplify URL (`https://...`, no trailing slash):

```
sam build
sam deploy --stack-name winterrelief --region ap-southeast-2 --parameter-overrides CorsOrigin=<AMPLIFY_URL> ClaimTtlSeconds=900 ShortageWaitMinutes=60 AllowDemoReset=true WeatherMode=live AlertEmail=<your-alert-email> --save-params
```
- `--parameter-overrides` **replaces** the saved list for that run, so give all 6 values.
- `--save-params` writes them to `samconfig.toml`, so a later plain `sam deploy` keeps the
  Amplify origin instead of putting `localhost:5173` back.
- Phase 9 used exactly this, with `CorsOrigin=https://aws-winter-eqfum9.amplify.app`
  (Amplify's newer `*.amplify.app` domain: use exactly what the browser shows).

Expected: a change set that **modifies** `HttpApi`, `ProofBucket` (its CORS) and the
functions' environment, then `Successfully created/updated stack`.

Then record the origin in `.env.aws`:
```
npm run outputs:env -- --cors-origin <AMPLIFY_URL>
npm run smoke:aws -- --origin <AMPLIFY_URL>      # 30 checks incl. CORS from that origin
```

## 8. Smoke test in the browser

1. Open the Amplify URL → **Try as Shelter** → create a request.
2. **Try as Volunteer** → claim it.
3. **Try as Centre** → mark it picked up.
4. Volunteer → in transit → upload a JPEG → delivered.
5. Shelter → confirm.
6. Check the dashboard (`DashboardUrl` output): `ClaimSuccess` rises. EMF metrics appear
   1 to 3 minutes after the first claim.

## 9. Proof Lab on AWS: two paths, both through the real claim code

Both paths reset the lab first. Neither mocks anything: each claim is the unchanged
`createClaim` and one real DynamoDB transaction. Expected: **1 × 201, 19 × 409**, and the
books balance.

| Path | How | Use when |
| --- | --- | --- |
| **Server burst** (default on AWS since Phase 9) | Proof Lab → "Fire 20 simultaneous claims" as Volunteer or Admin: one `POST /admin/lab/burst` (admin and volunteer); one Lambda fires the 20 claims with `Promise.all`, as `lab-runner`. CLI: `npm run proof-lab:aws -- --server [--runs 5]` | Always on AWS; required with a quota of 10 |
| **Browser burst** (local default; option on AWS) | Proof Lab → "Run from this browser instead": the page signs `lab-runner` in on a separate in-memory session and fires 20 parallel `POST /claims`, so up to 20 Lambda instances at once. CLI: `npm run proof-lab:aws [-- --runs 5]` | Lambda concurrency quota ≥ about 25 (step 0.3). Phase 9 with quota 10: 503 ×9–10 in 4 of 5 runs |

- **CLI version of the browser burst:** `npm run proof-lab:aws`, without `--server`.
- **What a 429 or 503 means:** on the browser path, it means API Gateway or the Lambda
  quota refused the request before the claim code ran. It is not a lost race. Switch to
  the server burst.

## 10. Remove everything (when the hackathon is over)

```
aws s3 rm s3://<BucketName> --recursive
sam delete --stack-name winterrelief --region ap-southeast-2
```
- **Empty the bucket first:** CloudFormation cannot delete a bucket that still holds
  photos.
- **`sam delete` removes:** the table (with its data), the user pool and users, the
  logs and everything else in the stack.
- **The Amplify app is separate:** delete it in the Amplify console.

## What costs money while it runs (rough, a quiet demo)
- **Secrets Manager:** about USD 0.40 a month.
- **DynamoDB:** on-demand plus PITR, cents.
- **Lambda:** the 1-minute expiry job is about 43,000 invocations a month, inside the
  free tier.
- **CloudWatch dashboard:** USD 3 a month after the first three dashboards.
- **Amplify hosting:** cents at demo traffic.
