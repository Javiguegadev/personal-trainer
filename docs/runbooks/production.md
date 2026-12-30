# Production runbook (closed beta, spec 018)

Everything a human does to run the closed beta on production services, in order. Production actions
stay human-only (CLAUDE.md). Commands run from the repo root in PowerShell unless a step says otherwise.

## Decisions (2026-12-01)

| What          | Choice                                                                                          |
| ------------- | ----------------------------------------------------------------------------------------------- |
| Domain        | `personal-trainer-app.es`, registered at DonDominio (DNS edited there)                          |
| Web app       | `https://app.personal-trainer-app.es` (Vercel project `personal-trainer-web`, root `apps/app`)  |
| API           | `https://api.personal-trainer-app.es` (Vercel project `personal-trainer-api`, root `apps/api`)  |
| Legal pages   | `https://app.personal-trainer-app.es/legal/<es\|en>/<privacy\|terms>` (`apps/app/public/legal`) |
| Sign-in email | `no-reply@personal-trainer-app.es` through Brevo (EU) as Supabase's custom SMTP                 |
| Plans         | Supabase Free, Vercel Hobby (no daily backups; move to paid plans before charging anyone)       |
| Errors        | Sentry, EU region (Frankfurt), two projects: `personal-trainer-api`, `personal-trainer-app`     |
| Google Play   | closed testing for the testers (12 testers × 14 days before production); internal for you       |
| iOS           | TestFlight                                                                                      |
| Deploys       | Vercel deploys `main` only (`ignoreCommand` skips previews); JS fixes to the apps by EAS Update |
| AI budget     | `AI_DAILY_BUDGET_USD=2`; Anthropic console spend limit 75 USD/month as the last line            |

Free-plan risks accepted for the beta: Supabase Free pauses a project after a week without activity
(restore it from the dashboard) and keeps no daily backups; Vercel Hobby is for non-commercial use.

## Variables

Where each value lives. `EXPO_PUBLIC_*` values are inlined into the app bundles: they are public.

| Variable                        | Vercel API | Vercel web | EAS `production` | Value                                                        |
| ------------------------------- | :--------: | :--------: | :--------------: | ------------------------------------------------------------ |
| `APP_ENV`                       |     ✓      |     ✓      |   ✓ plain text   | `production`                                                 |
| `SUPABASE_URL`                  |     ✓      |            |                  | `https://<prod-ref>.supabase.co`                             |
| `SUPABASE_SERVICE_ROLE_KEY`     | ✓ (secret) |            |                  | Supabase → Project Settings → API keys → secret/service_role |
| `DATABASE_URL`                  | ✓ (secret) |            |                  | Supabase → Connect → **Session** pooler (port 5432)          |
| `ANTHROPIC_API_KEY`             | ✓ (secret) |            |                  | a production key (not the dev one)                           |
| `WEB_ORIGINS`                   |     ✓      |            |                  | `https://app.personal-trainer-app.es`                        |
| `SENTRY_DSN`                    |     ✓      |            |                  | DSN of Sentry project `personal-trainer-api`                 |
| `AI_DAILY_BUDGET_USD`           |     ✓      |            |                  | `2`                                                          |
| `BETA_INVITE_ONLY`              |     ✓      |            |                  | `true`                                                       |
| `OFF_CONTACT_EMAIL`             |     ✓      |            |                  | a contact address for Open Food Facts                        |
| `ASSISTANT_LAB_EMAILS`          |     ✓      |            |                  | optional: your account's email (spec 019 thinking switch)    |
| `APPLE_CLIENT_ID`               |     ✓      |            |                  | `com.javiguegadev.personaltrainer`                           |
| `APPLE_TEAM_ID`                 |     ✓      |            |                  | Apple Developer → Membership                                 |
| `APPLE_KEY_ID`                  |     ✓      |            |                  | the Sign in with Apple key (step 6)                          |
| `APPLE_PRIVATE_KEY`             | ✓ (secret) |            |                  | the `.p8` file's content (PEM, line breaks kept)             |
| `EXPO_ACCESS_TOKEN`             | ✓ (secret) |            |                  | expo.dev → Access tokens, for the pushes (step 7, point 8)   |
| `EXPO_PUBLIC_API_URL`           |            |     ✓      |   ✓ plain text   | `https://api.personal-trainer-app.es`                        |
| `EXPO_PUBLIC_SUPABASE_URL`      |            |     ✓      |   ✓ plain text   | `https://<prod-ref>.supabase.co`                             |
| `EXPO_PUBLIC_SUPABASE_ANON_KEY` |            |     ✓      |   ✓ plain text   | Supabase → API keys → anon/publishable                       |
| `EXPO_PUBLIC_LEGAL_URL`         |            |     ✓      |   ✓ plain text   | `https://app.personal-trainer-app.es/legal`                  |
| `EXPO_PUBLIC_SENTRY_DSN`        |            |     ✓      |   ✓ plain text   | DSN of Sentry project `personal-trainer-app`                 |
| `SENTRY_ORG`                    |     ✓      |     ✓      |   ✓ plain text   | your Sentry organization slug                                |
| `SENTRY_PROJECT`                |  `…-api`   |  `…-app`   |    ✓ `…-app`     | the Sentry project slug                                      |
| `SENTRY_AUTH_TOKEN`             | ✓ (secret) | ✓ (secret) |     ✓ secret     | Sentry organization token (uploads source maps)              |

A release bundle (web on Vercel, EAS builds of `production`/`preview`, `APP_ENV=production`) refuses
to build without the five `EXPO_PUBLIC_*` values above, with a dev URL, or with
`EXPO_PUBLIC_MOCK_BACKEND` (`apps/app/scripts/release-env.js`). The API answers 503 `misconfigured`
with the missing names when one of its required variables is missing (`apps/api/src/env.ts`).

Add the new names (no values) to `.env.example` by hand (the file is hook-protected): `APP_ENV`,
`SUPABASE_URL`, `SENTRY_DSN`, `AI_DAILY_BUDGET_USD`, `BETA_INVITE_ONLY`, `APP_VERSION`, `APPLE_CLIENT_ID`,
`APPLE_TEAM_ID`, `APPLE_KEY_ID`, `APPLE_PRIVATE_KEY`, `EXPO_ACCESS_TOKEN`, `EXPO_PUBLIC_LEGAL_URL`,
`SENTRY_AUTH_TOKEN`,
`SENTRY_ORG`, `SENTRY_PROJECT`.

## 0. Accounts to open first (some take days)

1. **Apple Developer Program** (99 USD/year, individual). Identity checks can take 1–2 days.
2. **Google Play Console** (25 USD once, personal account). Identity verification can take days.
3. **Sentry** (Developer plan, free): create the organization in the **EU (Frankfurt)** region; the
   region cannot change later.
4. **Brevo** (free plan): company details; Brevo may review a new account before it sends.
5. **Vercel** (Hobby): sign up with the GitHub account that owns the repo.
6. **Anthropic console**: a `production` workspace with its own API key and a monthly spend limit of
   75 USD.
7. DPAs: accept each provider's data processing terms (Supabase, Vercel, Sentry, Brevo, Anthropic; in
   their legal or privacy settings). Keep a note of the date in BLUEPRINT §8.

## 1. Supabase production project

1. New project, region **Central EU (Frankfurt)**, a generated database password (keep it in your
   password manager).
2. Project Settings → **JWT Keys**: the current signing key must be **ECC (P-256)** (the API verifies
   tokens against the JWKS). If it shows a legacy HS256 secret, create an ECC standby key and rotate.
3. Copy the project URL, the anon/publishable key, the service_role/secret key and the **Session
   pooler** connection string (Connect → port 5432; put the password in it). Not the transaction pooler
   (6543): it lost the pipelined queries of postgres.js, and requests hung until the 300 s function
   timeout (2026-12-02). Not the direct connection either (IPv6 only on the Free plan).
   Then Database Settings → Connection pooling → **Pool Size: 40** (the Free plan's default is 15).
   On the session pooler every API connection holds a server connection, each API instance opens up
   to 3, and a full pool refuses the next one at once (`EMAXCONNSESSION`; the API answers 503
   `server_busy` and Sentry shows the warning "Database busy"). The app reads no data through
   PostgREST, so 40 leaves room for Auth, Storage and the dashboard.
4. Migrations and knowledge base, from your computer, against production (the environment variable
   wins over `.env`):

   ```powershell
   $env:DATABASE_URL = "postgresql://postgres.<prod-ref>:<password>@<pooler-host>:5432/postgres"
   pnpm db:migrate
   pnpm --filter @pt/db import:foods
   pnpm --filter @pt/db import:exercises
   Remove-Item Env:DATABASE_URL
   ```

5. Checks in the SQL editor (AC1). No table without RLS:

   ```sql
   select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity;
   ```

   Expect no rows. Then compare these counts with the same query on dev:

   ```sql
   select (select count(*) from knowledge_sources) sources, (select count(*) from foods) foods,
          (select count(*) from food_servings) servings, (select count(*) from exercises) exercises;
   ```

   The guidelines (`guidelines-v1`) ship in the code, not in the database.

6. Authentication (copy dev's settings, spec 001):
   - Sign In / Providers → Email: enabled, **email OTP length 6**, same expiry as dev.
   - Emails → Templates: copy dev's "Magic link" and "Confirm signup" templates exactly (they show
     only `{{ .Token }}`, no link). Supabase lets you edit them only once the custom SMTP is on
     (step 2). **Both** matter: a new account gets "Confirm signup" (and every first sign-in of an
     invited tester is a new account, since the API deletes the auth user of a refused sign-in), an
     existing one gets "Magic link". The default "Confirm signup" sends a link the app cannot use.
   - URL Configuration: Site URL `https://app.personal-trainer-app.es`; redirect URLs
     `https://app.personal-trainer-app.es/**` and `personaltrainer://**` (no `exp://` or localhost).
   - Rate limits: per-user interval 10 s as on dev; email sends per hour raised to at least 100 once
     the custom SMTP is on (step 2).
   - Providers → Google: the same Google Cloud **Web** OAuth client as dev; in Google Cloud add
     `https://<prod-ref>.supabase.co/auth/v1/callback` to its authorized redirect URIs. In the OAuth
     consent screen add the authorized domain `personal-trainer-app.es`, the privacy policy URL, and
     **publish** the app (in "Testing" only listed test users can sign in).
   - Providers → Apple: step 6.

## 2. Email: Brevo and the DNS at DonDominio

1. Brevo → Senders, domains → **Domains** → add `personal-trainer-app.es`. Brevo lists the records to
   create: a `brevo-code` TXT, the DKIM records and a DMARC TXT.
2. DonDominio → Domains → `personal-trainer-app.es` → **Parking & Zona DNS**: add each record exactly
   as Brevo shows it (in the host field put only the part before the domain, e.g. `_dmarc`; the root
   is an empty host). Brevo's "branded records" (`personaltrainer`, `r.…`, `img.…`) are for
   marketing links and are not needed. One SPF TXT at the root:
   `v=spf1 include:spf.brevo.com include:spf.dondominio.com ~all` (Apple's email relay checks SPF,
   step 6). DonDominio publishes its own `v=spf1 include:spf.dondominio.com` by default: delete it,
   since two `v=spf1` records make SPF fail.
3. Back in Brevo, **Authenticate** the domain (DNS can take from minutes to a few hours).
4. Brevo → Senders → add `no-reply@personal-trainer-app.es`, name `Personal Trainer`. The domain has
   no mailbox: choose "do it later" when Brevo asks for the sender's code; a sender of an
   authenticated domain is verified with it.
5. Brevo → SMTP & API → SMTP: note the server `smtp-relay.brevo.com`, port `587`, the login, and
   generate an **SMTP key** (shown only once: copy it then). Turn off Brevo's **authorised IPs**
   blocking (Security settings): Supabase sends from changing IPs, and a blocked IP sends no code.
6. Supabase production → Authentication → Emails → **SMTP settings**: enable custom SMTP with sender
   `no-reply@personal-trainer-app.es`, name `Personal Trainer`, host, port, login and SMTP key.
7. Optional: DonDominio email forwarding for `hola@` and `privacidad@personal-trainer-app.es` to your
   inbox (the privacy policy needs a contact address, and so does `OFF_CONTACT_EMAIL`).
8. Check (AC16, after step 5): sign in to the web app with a Gmail and an Outlook address. The code
   arrives in the inbox (not spam); in Gmail, "Show original" says SPF, DKIM and DMARC **PASS**.
   Record the date here.

## 3. Sentry

1. Create two projects: `personal-trainer-api` (Node.js) and `personal-trainer-app` (React Native).
   Copy both DSNs. Projects created earlier (a Hono one and a React Native one) serve as they are:
   the names do not matter, `SENTRY_PROJECT` is each one's slug. Check the region in a DSN: an EU
   organization's DSN host has `ingest.de.sentry.io`; `ingest.us.sentry.io` (or no region) is the US,
   and then a new organization must be created in the EU (the region of an organization never changes).
2. Settings → Security & Privacy (organization): **Data Scrubber** and **Use Default Scrubbers** on,
   **Prevent Storing of IP Addresses** on. The code already sends only the account id (AC12).
3. Settings → Developer Settings → **Organization Tokens**: create one; it is `SENTRY_AUTH_TOKEN`
   (source map uploads). Keep it secret. The token carries the Sentry URL and region, so no URL is
   configured anywhere (one in `app.json` made sentry-cli warn "Using https://sentry.io (embedded
   in token)").
4. Alerts: keep the default "a new issue" alert by email on the API project (the AI budget warnings,
   AC15, open one new issue per threshold and day).

## 4. Vercel: the API and the web app

Create two projects from the same GitHub repository (Add New → Project → import):

| Setting                                  | `personal-trainer-api`        | `personal-trainer-web`        |
| ---------------------------------------- | ----------------------------- | ----------------------------- |
| Root Directory                           | `apps/api`                    | `apps/app`                    |
| Framework, build, output                 | from `apps/api/vercel.json`   | from `apps/app/vercel.json`   |
| Include files outside the root directory | on (default)                  | on (default)                  |
| Node.js version (Settings → Build)       | 22.x                          | 22.x                          |
| Environment variables (Production)       | the "Vercel API" column above | the "Vercel web" column above |
| Domain (Settings → Domains)              | `api.personal-trainer-app.es` | `app.personal-trainer-app.es` |

- Each domain shows a **CNAME** to add at DonDominio (name `api` or `app`, value as Vercel shows it).
  Vercel issues the certificates itself once the DNS resolves.
- Optional: add the root `personal-trainer-app.es` to the web project as a redirect to
  `app.personal-trainer-app.es` (Vercel shows the A record for DonDominio).
- The API runs in `dub1`, next to the database (eu-west-1) (`regions` in its `vercel.json`). Only `main` deploys; branches are skipped
  by `ignoreCommand`.
- Without the Sentry variables the deploy still works (source maps are just not uploaded).
- The deploy that the import starts **fails until `main` holds the two `vercel.json` files**: without
  them Vercel guesses a backend preset ("No entrypoint found which imports express", "No entrypoint
  found. Searched for app.{js,…}"). Nothing to fix in the project: `vercel.json` sets the preset to
  "Other" and its own build and output. Add the variables and the domains, then merge (step 5).

## 5. Merge, deploy and smoke

1. Run the production migrations (step 1) from the branch **before** merging code that needs a new
   one. Then push the branch and merge it into `main`. On 2026-12-01 `main` held specs up to 011 and
   the branches are stacked, so the pull request of `feat/spec-018-beta-readiness` brings specs 012 to
   018 at once (or merge 012 → 018 in order).
2. Vercel deploys both projects from `main`. Then (AC6):

   ```powershell
   pnpm smoke https://api.personal-trainer-app.es https://app.personal-trainer-app.es (git rev-parse --short=7 HEAD)
   ```

   Every line must say `PASS`. A `503 misconfigured` on `/health` lists the missing variable names.

## 6. Sign in with Apple (iOS)

1. Apple Developer → Certificates, Identifiers & Profiles → **Keys** → new key with **Sign in with
   Apple**, primary App ID `com.javiguegadev.personaltrainer` (EAS creates the App ID at the first iOS
   build, step 7; do this step after it). Download the `.p8` (only once) and note the Key ID; the Team
   ID is in Membership.
2. Vercel API → variables `APPLE_CLIENT_ID`, `APPLE_TEAM_ID`, `APPLE_KEY_ID`, `APPLE_PRIVATE_KEY`
   (paste the whole `.p8`, BEGIN/END lines included) → redeploy.
3. Supabase production → Providers → **Apple**: enabled, Client IDs `com.javiguegadev.personaltrainer`
   (the native sheet needs no secret).
4. Apple Developer → Services → **Sign in with Apple for Email Communication** → add the domain
   `personal-trainer-app.es` and the address `no-reply@personal-trainer-app.es`. Check: an account
   created with "Hide my email" receives the sign-in code (AC11).

## 7. The apps: EAS builds, TestFlight and Google Play

From `apps/app` (`cd apps/app`), with `npx eas-cli@latest login` done once.

1. EAS variables, environment **production** (expo.dev → project → Environment variables, or
   `npx eas-cli@latest env:create`): the "EAS production" column above. `EXPO_PUBLIC_*` must be
   plain text (they are inlined); `SENTRY_AUTH_TOKEN` secret.
2. Build both platforms (the build number increases remotely):

   ```powershell
   npx eas-cli@latest build --profile production --platform all
   ```

3. **iOS → TestFlight**: `npx eas-cli@latest submit --platform ios --latest`. The first submit creates
   the App Store Connect app; if the name "Personal Trainer" is taken in the store, choose another
   store name (the name under the icon stays). In App Store Connect → TestFlight: create an
   **external** group, fill the test information (beta description, feedback email, privacy policy
   URL, a review account, below), submit the build to Beta App Review (usually about a day), then add
   testers by email or with a public link.
4. **Android → Play**: create the app in Play Console (Spanish (Spain), app, free). The first `.aab`
   is uploaded by hand: download it from the EAS build page and create a release in Testing →
   **Internal testing**. Then create a Google Cloud service account with a JSON key, invite its email
   in Play Console → Users and permissions (release permissions) and upload the key with
   `npx eas-cli@latest credentials` (Android → Google Service Account). From then on:

   ```powershell
   npx eas-cli@latest submit --platform android --latest
   ```

   sends the build to internal testing as a draft; roll it out in Play Console. For the testers:
   Testing → **Closed testing** → create the track, add the testers' emails (or a Google Group),
   promote the internal release, complete the store forms the review asks for (privacy policy, app
   access, data safety, content rating, target audience 18+, health apps declaration) and send it to
   review. 12 testers opted in for 14 days unlock production access.

5. **Review account** (Apple and Google): reviewers cannot receive your email codes. Create a Gmail
   account for them (no 2-step verification), invite it (step 8) and give its credentials in
   "Sign-in information" / "App access" with the note "Continue with Google".
6. Preview builds against production for your own checks: `--profile preview` (internal distribution,
   Android as an APK).
7. JavaScript-only fixes (AC5), after merging them:

   ```powershell
   pnpm --filter @pt/app update:production
   ```

   Installed builds of the same app version run it after one or two cold starts. A change of native
   code (a new native module, `app.json` plugins) or of `version` needs a new build. The command also
   uploads the update's source maps when `SENTRY_AUTH_TOKEN` is in your local `.env`.

8. **Notifications** (spec 034), before building version 0.3.0. The reminders of the phone need nothing;
   the pushes (a professional's proposal, a finished AI job) do:
   - iOS: in `npx eas-cli@latest credentials` (iOS → Push Notifications) let EAS create the APNs key.
   - Android: create a Firebase project with the Android app `com.javiguegadev.personaltrainer`, save its
     `google-services.json` as `apps/app/google-services.json` (it holds no secret and is committed) and
     add `"googleServicesFile": "./google-services.json"` under `android` in `app.json`. Then Firebase →
     Project settings → Service accounts → new private key, uploaded with `eas credentials` (Android →
     Google Service Account → Push Notifications FCM V1). Never commit that key.
   - expo.dev → Access tokens: create a token, put it on the Vercel API as `EXPO_ACCESS_TOKEN`, redeploy,
     and only then turn on "Enhanced security for push notifications" in the Expo project.

9. **More health data** (spec 040), version 0.4.0. Apply migration `0034` first. It needs a new build, not an EAS
   Update: the permission texts change and Android asks for four more types. Before submitting:
   - App Store Connect: the App Review notes and the privacy answers name heart rate, resting heart rate,
     variability, sleep phases and workout distance, read only and shown to the user.
   - Play Console → Health apps declaration: add heart rate, resting heart rate, heart rate variability and distance.
   - The privacy policy names the same data and says that it is not sent to the AI provider.

10. **Photos of the meals** (spec 043). JavaScript only: it runs on build 0.4.0. In this order:
    - Before the merge: apply migration `0035`, then create the private bucket (safe to run again):

      ```powershell
      $env:SUPABASE_URL = "<production project URL>"
      $env:SUPABASE_SERVICE_ROLE_KEY = "<production service role key>"
      pnpm --filter @pt/db storage:setup
      Remove-Item Env:SUPABASE_URL, Env:SUPABASE_SERVICE_ROLE_KEY
      ```

    - Right after the merge: publish the EAS Update. The consent goes to `2026-12-v25`, which a phone with the
      earlier JavaScript cannot accept.
    - The privacy policy says that a plate photo is kept only if the user asks, where, and how it is deleted. The
      App Store and Play data forms add "Photos or Videos", linked to the user, for the app's own function.
    - Once a month, look at the space used in Supabase → Storage: the Free plan gives 1 GB of files and 5 GB of
      traffic for the whole project (about 5 000 photos). The database backups do not include the files.

## 8. Legal pages

Write the privacy policy and the beta terms (es and en), ideally checked by a lawyer. They name every
processor and its region: Supabase (EU, Frankfurt), Vercel (EU, Frankfurt functions), Anthropic,
Sentry (EU), Brevo (EU), Apple and Google sign-in, Expo (EAS Update). They say testers are adults.
Hand the texts to Claude to publish them as `apps/app/public/legal/{es,en}/{privacy,terms}.html`
(served at `https://app.personal-trainer-app.es/legal/es/privacy` and so on). They must be online
before the first invite and before the store reviews.

## 9. Invitations and launch checks

1. Invite testers (lower-cased, idempotent; AC9):

   ```powershell
   $env:DATABASE_URL = "<production session pooler URL>"
   pnpm --filter @pt/db beta:invite add persona@example.com
   pnpm --filter @pt/db beta:invite list
   Remove-Item Env:DATABASE_URL
   ```

2. Launch checks, recorded below with dates:
   - [x] smoke passes on production (step 5): 2026-12-02, version `304e089`
   - [ ] sign-in code in Gmail and Outlook inbox, SPF/DKIM/DMARC pass (AC16): Gmail inbox on
         2026-12-02; Outlook and the "Show original" headers still to check
   - [x] an email off the list sees "Esta beta es solo por invitación" (AC7, AC8): 2026-12-02 on the
         web
   - [ ] Apple sign-in on an iPhone with "Hide my email" receives the code by email too (AC10, AC11)
   - [ ] a deliberate error reaches Sentry with the account id only and readable TypeScript frames
         (AC12, AC13)
   - [ ] an EAS Update reaches an installed TestFlight build (AC5)
   - [ ] the legal links open from consent, "Privacidad y datos" and the not-invited screen (AC17)
   - [ ] the professional review and the helplines that earlier specs mark "before the beta"

## Log

- 2026-12-01: runbook written; domain `personal-trainer-app.es` (DonDominio); plans Free/Hobby; Brevo;
  Play closed testing.
- 2026-12-01: Sentry, Brevo and Vercel accounts open; Supabase production project created with Google
  sign-in; Apple Developer enrollment in review. The Vercel projects' first deploys failed as expected
  (`main` at spec 011, without `vercel.json`).
- 2026-12-02: domains `app.` and `api.` verified on Vercel (CNAMEs at DonDominio); the API needed its
  own variables (the web's `EXPO_PUBLIC_*` had been added to it by mistake) and a redeploy; smoke
  passes (5/5).
- 2026-12-02: Brevo domain authenticated, custom SMTP on in Supabase production; the first sign-in
  of a new account received the default "Confirm signup" link until that template showed
  `{{ .Token }}`. The code arrives (inbox or spam not checked yet) and an invited account signs in on
  `app.personal-trainer-app.es`.
- 2026-12-08: Sentry error `EMAXCONNSESSION` on `GET /me/foods/favourites` (release `82ed432`): the
  session pooler's 15 connections were full. `pg_stat_activity` showed no API connection left open
  (load bursts, not a leak). Pool Size raised to 40 in the dashboard; the API now answers 503
  `server_busy` with `Retry-After`, and Sentry records a warning instead of an error.
- 2026-12-10: Sentry error `column ... does not exist` in `loadFoods` (release `8c7a36b`): spec 020 had
  been merged without applying its migration `0018` on production, so the food search, favourites,
  plate photo and meal sentence failed. Applied by hand the same day. The `release-check` skill now
  lists the production steps of step 5 against `origin/main` before every merge.
