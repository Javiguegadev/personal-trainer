# 018 — Beta readiness: production, invitations, Sign in with Apple, errors and AI cost

- Status: approved (2026-12-01)
- Phase: the beta without paywall (BLUEPRINT §7, after E5b; ADR 003, ADR 006, ADR 007).
- Tier: free (infrastructure; nothing premium).

## Problem / user story

As the product owner, I want a closed beta that runs on production services (iOS, Android and web),
lets in only the people I invite, reports its errors without leaking health data and cannot spend more
on AI than I allow, so that real people can use the app for weeks while I learn from it.

As an invited tester, I want to install the app from TestFlight or Google Play (or open the web app),
sign in with my email code, Google or Apple, and receive the code in my inbox, not in spam.

Today everything runs on the dev Supabase project and a local API: there is no production environment,
no store build, no error reporting, Supabase's built-in email sender (rate-limited, spec 001), no Apple
sign-in (App Store rule 4.8, spec 001), and anyone with the app could create an account and use the
AI within the per-user caps.

## Decisions taken with the human

- 2026-12-01: **closed beta by invitation, on mobile and web**: a list of invited emails (about 50
  people); TestFlight, Google Play testing and the web app on Vercel. Someone not invited sees a message
  and keeps no account.
- 2026-12-01: **a global daily AI budget plus an alert**, on top of the per-user daily caps: past the
  budget every AI feature answers as "AI unavailable" (the forms and fixed replies keep working), and
  Sentry warns. The Anthropic console spend limit is the last line.
- 2026-12-01: **Sign in with Apple is part of this spec** (spec 001 had left it for a later spec).
- 2026-12-01 (review): the app name is **Personal Trainer**; the global AI budget is **2 USD per UTC
  day** (`AI_DAILY_BUDGET_USD=2` in production); `DELETE /me` works without an invite. The rest
  approved as written.

## Assumptions (to confirm in the review)

- **Apple only on iOS.** "Continuar con Apple" shows on iOS (native sheet), not on Android or web:
  App Store rule 4.8 concerns the iOS app, and Apple on Android and web needs a Services ID and a client
  secret that expires every 6 months. A user who signed up with Apple can still sign in elsewhere with
  the email code sent to the same address (Apple's relay forwards it, AC11).
- **The invitation is checked by the API**, from the email in the Supabase token (lower-cased), not by a
  Supabase auth hook: the app can explain the refusal (AC7), and the rule has tests. An uninvited
  sign-in leaves no account (the API removes an auth user that never stored anything).
- **EAS Update** ships JavaScript fixes to installed beta builds without a new store review (channel
  `production`, runtime version = app version). A change of native code still needs a new build.
- **Sentry, EU region, errors only**: no performance tracing, no session replay, no profiling in the
  beta. The only user data is the account id (UUID).
- **No consent change**: error reports and the invite list are not health data; the privacy policy
  (AC17) names Sentry and the email provider. `CONSENT_VERSION` stays `2026-11-v11`.
- **Deploys**: Vercel's Git integration deploys `main` to production (API and web); pull requests get
  preview deploys against the dev Supabase. The human merges, and runs the production migrations before
  merging code that needs them (production actions stay human-only, CLAUDE.md).
- **Production data starts empty**: no copy from dev. The knowledge base (foods, exercises, guidelines)
  is loaded with the existing importers.

## Human prerequisites (before the implementation steps that need them)

- The iOS bundle identifier and the Android package name (cannot change after the first store upload;
  the app name is "Personal Trainer"), and a domain (for the email sender, the web app and the legal
  pages). Spec 016 also waits for the bundle identifier.
- Accounts and plans: Apple Developer (paid), Google Play Console (one-time fee), Supabase production
  project in the EU, Vercel project(s) in `fra1`, Sentry (EU), an email provider with an EU region.
  DPAs signed with each (BLUEPRINT §8), Anthropic included.
- The license review of every imported knowledge-base source (spec 005: the catalog review and the
  BEDCA request; wger; Open Food Facts ODbL, spec 006).
- The privacy policy and beta terms texts (es and en), ideally checked by a lawyer (AC17).
- The professional review and the support helplines that earlier specs mark "before the beta"
  (specs 001–004, 009–017).

## Acceptance criteria

### Production environment

- **AC1** — Given the production Supabase project (EU) and an empty database, when the human runs the
  repo's migrations and the knowledge-base importers against it, then every migration up to the latest
  applies in order, RLS is on for every user table, and the foods, exercises and guidelines load with
  the same counts as on dev. The steps are written in `docs/runbooks/production.md`. _(free)_
- **AC2** — Given the API deployed on Vercel (Node, `fra1`), then the same `createApp` and dependencies
  as the local server answer every route; the database is reached through Supabase's transaction pooler.
  Given `APP_ENV=production` and a required variable missing (Supabase URL, service role key,
  `DATABASE_URL`, `ANTHROPIC_API_KEY`, `WEB_ORIGINS`, `SENTRY_DSN`, `AI_DAILY_BUDGET_USD`,
  `BETA_INVITE_ONLY`), then `GET /health` answers 503 `misconfigured` with the missing **names** (never
  values) and every other route answers 503, instead of today's "serving /health only". _(free)_
- **AC3** — Given the web app deployed on Vercel, then every path serves the single-page app (a deep
  link such as `/settings/privacy` opens), and the API's CORS list holds the production web origin.
  Given a production build (web or native) with `EXPO_PUBLIC_MOCK_BACKEND` set, or without the API URL
  and Supabase values, then the build fails with a message naming what is wrong. _(free)_
- **AC4** — Given `eas.json`, then a `production` profile builds iOS and Android with the EAS
  `production` environment variables, increments the build number remotely, and `eas submit` sends the
  builds to TestFlight and to Google Play's internal testing track; a `preview` profile builds an
  internal-distribution app against production for the human's own checks. _(free)_
- **AC5** — Given a JavaScript-only fix, when the human publishes it with EAS Update to the `production`
  channel, then installed beta builds of the same app version run it after their next cold start(s);
  a build whose runtime version differs never receives it. _(free)_
- **AC6** — Given `pnpm smoke <api-url> <web-url>`, then it checks that `/health` answers 200 with the
  expected version, that a CORS preflight from the web origin passes, that `/me` without a token answers
  401, and that the web app's root and a deep link answer 200; it exits non-zero on any failure. It is
  run after every production deploy (by the human, or by CI later). _(free)_

### Invitations

- **AC7** — Given `BETA_INVITE_ONLY=true` and a valid token whose email is not in `beta_invites`, when
  any authenticated route except `DELETE /me` is called, then the API answers 403 `not_invited` (after
  401 for a missing or invalid token, before `consent_required`), stores nothing, and deletes that auth
  user when the account has no profile and no consent (it never used the app). Given an invited email
  (compared lower-cased), then every route works as today. Given the flag off (dev, tests, E2E), nothing
  changes. Given an invite removed later from an account that holds data, then every route except
  `DELETE /me` and `GET /me/export` answers 403 `invite_removed` and the data stays until the person
  deletes it; the export still works, so the person can take their data (`not_invited` is still
  refused there). _(free)_
- **AC8** — Given 403 `not_invited`, then the app shows "Esta beta es solo por invitación" with the email
  used, a line for Apple's "Ocultar mi correo" ("Si entraste con Apple ocultando tu correo, vuelve a
  entrar compartiéndolo o con tu código por email") and "Salir" (signs out, back to sign-in). Given 403
  `invite_removed`, then it says the invitation ended and offers "Descargar mis datos" (the existing
  export), "Borrar mi cuenta" (the existing deletion confirmation) and "Salir". It does not retry by
  itself and shows no app data. Same on iOS, Android and web; es and en. _(free)_
- **AC9** — Given `pnpm --filter @pt/db beta:invite add|remove|list [email]`, then it adds (normalised
  to lower case, idempotent), removes or lists invites in the database of the `DATABASE_URL` it runs
  with. Given "Borrar mi cuenta", then the matching invite row is deleted too (nothing of the person
  stays). _(free)_

### Sign in with Apple (iOS)

- **AC10** — Given the sign-in screen on iOS, then "Continuar con Apple" shows as Apple's system button
  (the shape and wording Apple's design rules allow), next to "Continuar con Google" and the email code.
  It opens the native Apple sheet asking only for the email (not the name), signs in to Supabase with
  the identity token and a nonce, and continues as the other methods do (consent, onboarding). A
  cancelled sheet returns quietly; a failure shows the existing sign-in error. Not shown on Android or
  web. Works in Expo Go and in builds. _(free)_
- **AC11** — Given an Apple sign-in, then the app sends Apple's one-time authorization code to
  `POST /me/apple/authorization`; the API exchanges it with Apple for a refresh token and stores it
  server-side only (`apple_tokens`, never returned or exported). Given "Borrar mi cuenta" with a stored
  token, then the API revokes it with Apple before deleting the auth user; a failed revoke is reported to
  Sentry and never blocks the deletion. Given the email provider's sending domain registered with
  Apple's Private Email Relay, then the email code reaches a relay address. _(free)_

### Errors

- **AC12** — Given a `SENTRY_DSN` (API) or `EXPO_PUBLIC_SENTRY_DSN` (app), then unhandled exceptions,
  native crashes and React render errors are sent to Sentry (EU) with the release (app version and
  build or update id), the platform and the account id (UUID) only. Never sent: email, names, request or
  response bodies, query strings, typed or dictated text, foods, weights, safety flags, AI prompts or
  answers; breadcrumbs keep the route and the status, not the URL's data. Without a DSN (dev, tests,
  E2E) nothing is sent. A pure `scrubEvent` function enforces the list and has tests. _(free)_
- **AC13** — Given the API, then every unexpected exception (500) reaches Sentry with the route pattern
  (`/me/weights/:id`, not the id) and a request id that the 500 response also returns; 4xx answers and
  AI fallbacks (503 `ai_unavailable`) are not reported. Source maps of the API bundle and of the app
  builds and updates are uploaded, so stack traces point at the TypeScript lines. _(free)_

### AI cost guard

- **AC14** — Given `AI_DAILY_BUDGET_USD`, when an AI feature is about to call the model, then the API
  sums `ai_usage.cost_usd` of the current UTC day over all users; at or above the budget it does not
  call the model and answers as "AI unavailable" (503 `ai_unavailable`): the label and the sentences fall
  back to the forms, the daily feedback uses its fixed wording (spec 008 AC15), the assistant shows its
  unavailable state while its safety replies keep working (they never call the model, spec 015). A
  refused call records no `ai_usage` row and does not count against the user's daily cap. Without the
  variable (dev), there is no global budget. `aiBudget(spentUsd, budgetUsd)` in `@pt/core` decides it.
  _(free)_
- **AC15** — Given a model call that takes the day's spend past 80 % and past 100 % of the budget, then
  the API sends one Sentry warning per threshold and UTC day (fingerprint with the date). _(free)_

### Email

- **AC16** — Given the production Supabase project with the custom SMTP of the chosen provider, then the
  sign-in code arrives from `no-reply@<domain>` with SPF, DKIM and DMARC passing, in the inbox of Gmail
  and Outlook (not spam), with the es and en templates of spec 001, and Supabase's email rate limit is
  raised to fit the beta (human check, recorded in the runbook). _(free)_

### Legal pages

- **AC17** — Given the privacy policy and the beta terms (es and en) published at public URLs on the
  domain, then the consent screen, "Privacidad y datos" and the not-invited screen link to them (opened
  in the in-app browser on native), and the line "La política de privacidad completa estará disponible
  antes del lanzamiento" goes. The texts name every processor (Supabase, Vercel, Anthropic, Sentry, the
  email provider, Apple and Google sign-in) and its region. _(free)_

## Data changes

| Table          | Column          | Type                      | Notes                                                     |
| -------------- | --------------- | ------------------------- | --------------------------------------------------------- |
| `beta_invites` | `email`         | `text` PK                 | lower-cased (check `email = lower(email)`)                |
|                | `note`          | `text` null               | who they are, for the human ("gym friend"); max 200 chars |
|                | `created_at`    | `timestamptz` default now |                                                           |
| `apple_tokens` | `user_id`       | `uuid` PK → `auth.users`  | on delete cascade                                         |
|                | `refresh_token` | `text`                    | Apple's refresh token, used only to revoke it             |
|                | `created_at`    | `timestamptz` default now |                                                           |
| `ai_usage`     | (index)         | `created_at`              | `ai_usage_created_idx`, for the day's sum (AC14)          |

RLS: on for both new tables with **no** policy for `authenticated` or `anon` (only the API's service
connection reads and writes them). Export: neither table (an invite is the human's list; a token is a
credential). Deletion: `apple_tokens` by cascade after the revoke; the invite by email (AC9). The
deletion test's table list follows.

## API contracts

- `ApiErrorCodeSchema` gains `not_invited` (403), `invite_removed` (403) and `misconfigured` (503).
- The 503 `misconfigured` (`/health` and every route) is an `ApiErrorSchema` body whose `fields` map
  each missing variable name to `missing` (names only); `ApiErrorSchema` gains `requestId` (AC13).
- `AppleAuthorizationRequestSchema` `{ authorizationCode: string (1–2000) }`.
- `POST /me/apple/authorization` → 204 / 400 / 401 / 403 (`not_invited`) / 502 `apple_unavailable` (Apple refused the
  code: the app ignores it, sign-in already succeeded).
- Every authenticated route: 403 `not_invited` or `invite_removed` when the invite list is on (AC7),
  except `DELETE /me`, which works without an invite (the person can always delete their data), and
  `GET /me/export`, which answers only `not_invited` (after a removed invite the person can still
  download their data).
- No change to the AI routes' contracts: the budget answers the existing 503 `ai_unavailable`.

## UI

- `(auth)/sign-in`: the Apple button on iOS only (`AppleSignInButton.ios.tsx`, a null component
  elsewhere). Order: Apple, Google, then the email field (Apple asks for Apple no less prominent than
  the other social option).
- `not-invited` screen (outside the tabs, reached from the auth gate on 403 `not_invited`): title, the
  email, the Apple line, links to the privacy policy and the beta terms, "Salir".
- Consent screen and `settings/privacy`: links to the two legal pages; the "pending" line goes.
- States: the not-invited screen has no loading of its own (it follows the `/me` call); the Apple
  button shows its spinner while Supabase signs in.
- i18n keys (es, en): `auth.apple.*`, `notInvited.*`, `legal.privacyLink`, `legal.termsLink`.

## Safety & edge cases

- **No health data in Sentry**: the scrubber is the only path to Sentry in both apps, and its tests cover
  bodies, query strings, breadcrumbs, the user object and extra context. Typed text (assistant,
  sentences, notes) never goes, even inside an exception message produced by our code.
- **Budget and safety**: past the budget the eating-disorder and crisis replies still appear (no model);
  the budget never turns off a rule of `@pt/core`.
- **Apple "Ocultar mi correo"**: the token's email is a relay address, so an invite made with the real
  address does not match; AC8 tells the user what to do. The human can also invite the relay address.
- **Apple gives the email only at the first sign-in**; Supabase keeps it on the auth user. The name is
  never asked.
- **A removed invite** keeps the data until the person deletes it: the not-invited screen offers
  "Descargar mis datos" and "Borrar mi cuenta" when the account holds data (`GET /me/export` and
  `DELETE /me` work after the invite is removed).
- **Minors**: unchanged (spec 001 age gate). Invited testers are adults; the beta terms say so.
- **Offline**: the not-invited screen needs no connection after the 403; the write queue never holds
  writes of an uninvited user (it is checked before the first write, at `/me`).
- **Time**: the budget day is the UTC day, as the per-user caps.
- **Clock and cache**: the sum is read on each call (no in-memory cache), so several serverless instances
  agree; the index keeps it cheap at beta volume.

## Out of scope

- Payments, paywall, RevenueCat, Paddle (E6); plan-based caps beyond `beta`.
- Apple sign-in on Android and web; linking identities in the app (Apple + Google on one account).
- A waitlist or self-service invitations; public TestFlight links are allowed but managed by the human.
- Performance tracing, session replay, product analytics (PostHog), uptime monitoring.
- The landing page (E9), store listings, screenshots and store review submissions for public release.
- Maestro native E2E (before the store launch, BLUEPRINT §1).
- Writing the privacy policy and the terms themselves (the human's, AC17 only links them).
- A copy of dev data to production; backups policy beyond the plan the human picks.

## Open questions

- Plans and their cost: Supabase Free pauses inactive projects and has no daily backups (Pro has them);
  Vercel Hobby is for non-commercial use (Pro otherwise). Which plans for the beta?
- The Anthropic console spend limit (above the 2 USD/day budget, as the last line).
- The email provider (EU region: for example Brevo, or Resend or Amazon SES in an EU region).
- Google Play: internal testing (up to 100 testers, no review) is enough for the beta; a new personal
  developer account needs a closed test with at least 12 testers for 14 days before production, so the
  closed track could start with the beta. Which track?

## Progress

- [x] contracts · [x] db · [x] core · [x] api · [x] client · [x] ui · [x] e2e · [x] infra (Vercel,
      EAS, Sentry, runbook, smoke) · [ ] human (prerequisites, production setup, checks: see
      `docs/runbooks/production.md`)
- Decisions taken during implementation:
  - Plan approved by the human (2026-12-01, "si"): contracts → db (migration `0017`) → core → api →
    client → ui → e2e → infra (Vercel, EAS, runbook, smoke) → close, on `feat/spec-018-beta-readiness`.
    Bundle identifier and package name: `com.javiguegadev.personaltrainer` (both). The domain comes
    before the infra step.
  - Contracts: `auth.ts` (`AppleAuthorizationRequestSchema`, `BETA_INVITE_LIMITS`); error codes
    `not_invited`, `invite_removed` (403), `misconfigured` (503) and `apple_unavailable` (502), with
    es/en copy and the mock backend's maps; `ApiErrorSchema.requestId`. The 503 carries the missing
    names in `fields` instead of a new `missing` field on `HealthResponseSchema` (one error shape for
    every route).
  - DB: migration `0017_beta_readiness` (create only: `beta_invites`, `apple_tokens`, both RLS on with
    no policy; the `ai_usage_created_idx` index), applied to dev. `apple_tokens` points at `auth.users`
    (the Apple sign-in comes before the profile). `InviteEmailSchema` (contracts) trims and lower-cases
    an invited email for the script and the API. `pnpm --filter @pt/db beta:invite add|remove|list`
    (checked on dev). The account deletion integration test covers `apple_tokens` (passed on dev);
    the invite's deletion comes with the API step.
  - Core: `entitlements/budget.ts` (`aiBudget`, `budgetAlerts` with the 80 % and 100 % lines, each
    crossed by one call) and `safety/scrub.ts` (`scrubEvent`, `redactUrl`, `redactText`): the user
    keeps only its id; request bodies, query strings, cookies, headers, `extra`, unknown contexts,
    breadcrumb messages and stack-frame variables go; URLs keep their path with ids, dates, codes and
    encoded text as `:id`; messages lose quoted values and emails (an error may quote what the user
    typed, as `JSON.parse` does).
  - API, in four commits (2026-12-01): `src/env.ts` `readEnv` (AC2): production requires the eight
    variables of AC2; an invalid value (`AI_DAILY_BUDGET_USD` not a number ≥ 0, `BETA_INVITE_ONLY`
    not `true`/`false`, a `WEB_ORIGINS` entry that is not an origin) is an error in any environment;
    `AI_DAILY_BUDGET_USD=0` is allowed (turns every AI feature off); the version is `APP_VERSION`, else
    the Vercel commit. Misconfigured: every route, `/openapi.json` and unknown paths included,
    answers 503 with the names in `fields`, CORS still applies. `src/runtime.ts` `appFromEnv` builds
    the app for the local server (`index.ts`) and for Vercel (`vercel.ts`, default export with
    `fetch`; tsup builds both). Every answer has `x-request-id`; a 500 returns it as `requestId`.
  - Sentry (`@sentry/node` 11, `src/monitor.ts`): v11 collects user info, headers, cookies, bodies,
    query strings and AI inputs **by default**, so every `dataCollection` category is off, only
    error integrations are on (no request data, console, HTTP or local-variable integrations), no
    transactions, and `scrubEvent` is `beforeSend` (the app must do the same). `scrubEvent` now accepts
    any object (SDK event types are interfaces). The 500 report carries the route pattern
    (`/me/weights/:localDate`), the method, the request id and the account id.
  - Invites: `requireAuth(deps, { invite })` on every route (a test walks `/openapi.json`); only
    `DELETE /me` passes `invite: 'off'`. 2026-12-01 (human): `GET /me/export` passes
    `invite: 'or-removed'`, so a person whose invite was removed can still download their data
    (AC7, AC8 and the contracts updated; `not_invited` is still refused there).
    `deleteAccount` (revoke → auth user → invite) is shared with the dev-DB deletion test.
  - Budget: `withAiBudget` (in `createApp`) wraps the five model dependencies, so no route can skip
    it; a refusal is an `AiBudgetRefusal` (an `AiUnavailableError`) and `recordAiFailure` stores no row
    for it. `recordAiCall` reads the day's sum after its insert (of two calls at once only the one that
    crossed the line warns); fingerprint `['ai-budget', '80' | '100', <UTC date>]`.
  - Apple: `APPLE_CLIENT_ID`, `APPLE_TEAM_ID`, `APPLE_KEY_ID`, `APPLE_PRIVATE_KEY` (all or none; not
    in AC2's required list, so web can deploy first; a warning at start without them). Without the
    key, `POST /me/apple/authorization` answers 502 and a deletion reports the skipped revoke.
  - Human: add to `.env.example` (hook-protected) the new variables: `APP_ENV`, `SUPABASE_URL`,
    `SENTRY_DSN`, `AI_DAILY_BUDGET_USD`, `BETA_INVITE_ONLY`, `APP_VERSION` and the four `APPLE_*`.
  - Client (2026-12-01): `api.appleAuthorization`; `betaRefusal(error)` and the option
    `onAccessRefused(code)`, called on every 403 `not_invited` or `invite_removed` from any route (a
    refused write sends the app to the not-invited screen too). `/me` already never retries a 4xx;
    queued writes count a refusal as rejected (dropped, not retried): the invitation is over, and the
    export reads the server's data. Mock backend: the invite list lives under `pt.mock-beta.v1`
    (`{ "invites": [...] }`, read on each call; without the key, no list), with the API's rule,
    `exportData` with a removed invite, `deleteAccount` without one (and its invite removed).
  - UI (2026-12-01), in two commits. The refusal (`lib/betaAccess.ts`) is kept per user on the device
    (`pt.beta-refusal.v1.<userId>`) until "Salir" or the deletion, so the app reopens on the
    not-invited screen offline and never calls `/me` again by itself (the root guard disables it);
    the route `/not-invited` comes before consent. After `invite_removed` the screen reuses the
    export and deletion cards of "Privacidad y datos" (`AccountDataCards`). Legal links:
    `EXPO_PUBLIC_LEGAL_URL` + `/<locale>/privacy` and `/<locale>/terms` (no links without it; the
    mock start sets a placeholder), in-app browser on native and a real link (new tab) on web.
    Apple: `expo-apple-authentication` (plugin, `usesAppleSignIn`, and the bundle identifier and
    package in `app.json`); the native sheet asks only the email, with the SHA-256 of a random nonce,
    and Supabase gets the raw nonce (`signInWithIdToken`). The sign-in screen puts Apple, then
    Google ("Continuar con Google"), then "o con tu email" and the email field, on every platform.
    The code goes to `POST /me/apple/authorization` without waiting; a failure is ignored. The mock
    signs in `apple.demo@privaterelay.appleid.com` with no sheet.
  - Web check with the Playwright MCP (2026-12-01, mock, 390 px light and dark, 1280 px): sign-in
    without Apple on web; `not_invited` leaves no account and survives a reload; "Salir" clears it;
    `invite_removed` after consent offers the export (file downloaded) and the deletion (back to
    sign-in, refusal gone); links open `…/es/privacy` and `…/es/terms` in a new tab. A reload on `/`
    of a refused account mounted the tabs for a moment (dev error `ROUTE_NAMES_CHANGED`): the
    refusal is now read from the device in the first render (`useBetaRefusal(userId)`).
  - E2E (2026-12-01, `apps/e2e/tests/beta.spec.ts`, mock with the invite list in `pt.mock-beta.v1`):
    no Apple button on the web (AC10); an email off the list (any case) sees the not-invited screen
    with its email and the Apple line, no export, no tabs, the legal links in a new tab, keeps no
    account, survives a reload, and "Salir" leads back to sign-in; invited later, consent opens with
    the legal links (AC7, AC8, AC17); a removed invite after consent keeps the data, downloads the
    export and deletes the account, then the same sign-in is simply not invited (AC7, AC8); an invited
    account onboards as today and deleting it from "Privacidad y datos" deletes its invite, the others
    untouched (AC7, AC9, AC17). The Playwright MCP check of the same screens was done in the UI step.
  - Infra (2026-12-01). The human chose: domain `personal-trainer-app.es` (DonDominio), Supabase
    Free and Vercel Hobby (no daily backups, accepted for the beta), Brevo for the email, Google Play
    closed testing for the testers (internal for the human). Layout: web `app.`, API `api.`, legal
    pages under the web app (`/legal/<locale>/<page>`, `apps/app/public/legal`, so
    `EXPO_PUBLIC_LEGAL_URL=https://app.personal-trainer-app.es/legal`).
    - Vercel, two projects. API (`apps/api/vercel.json`): framework "Other", `api/index.js`
      re-exports the tsup bundle (`dist/vercel.js`, Web `fetch` export), every path rewritten to it,
      `fra1`, a `public/robots.txt` as the static output (so no repo file is served). Web
      (`apps/app/vercel.json`): `expo export`, every path to the single page. Both skip non-production
      deploys (`ignoreCommand`): a preview web could not reach a matching preview API, so the
      spec's "preview deploys against dev" is dropped for the beta.
    - AC3's release guard is in Metro's config (`scripts/release-env.js`, tests beside it), so it runs
      wherever a bundle is made (Vercel, EAS builds, EAS Update): a release (`APP_ENV=production`,
      `VERCEL_ENV=production`, EAS profile `production`/`preview`) needs the API, Supabase, legal and
      Sentry public values, https and not a LAN host, and refuses `EXPO_PUBLIC_MOCK_BACKEND`.
    - Sentry in the app (`@sentry/react-native` 8.28, `lib/monitor.ts`): only with
      `EXPO_PUBLIC_SENTRY_DSN` and never with the mock; `sendDefaultPii` off, no tracing, profiling,
      replay, logs, screenshots or view hierarchy; `scrubEvent` as `beforeSend`, console breadcrumbs
      dropped (`monitorOptions.ts`, tested); the account id set from the root layout, which is
      wrapped by `Sentry.wrap`. Source maps (AC13): Sentry's Metro serializer adds Debug IDs; native
      builds upload through the config plugin (the URL comes from the token), the web build and `update:production` through
      `scripts/sentry-sourcemaps.mjs` (deletes the maps so the web never serves them), the API through
      `sentry-cli inject` + `upload` after tsup. Without `SENTRY_AUTH_TOKEN` nothing is uploaded.
      `@sentry/cli` is allowed to run its install script (`pnpm-workspace.yaml`).
    - EAS (`eas.json`): `development` (dev client, Sentry upload off), `preview` (internal, production
      environment, APK), `production` (remote auto-increment, channel `production`); submit to Play's
      internal track as a draft (a new Play app accepts only drafts), promoted to closed testing by
      hand. `expo-updates` with `runtimeVersion` policy `appVersion` (AC5). iOS declares no non-exempt
      encryption (no export question per build).
    - `pnpm smoke <api-url> <web-url> [version]` (`apps/api/src/smoke.ts`, tested with a fake fetch).
    - Checked: release guard refuses a dev environment; `pnpm build` (web) passes and removes 46
      maps; the built `api/index.js` answers `/health` 200 and `/me` 401 with dev env, and 503
      `misconfigured` with the eight names under `APP_ENV=production`; expo-doctor 20/20.
  - Production incident (2026-12-02): requests hung until the 300 s function timeout (the app showed
    "No hay conexión"), and a later query failed with `statement timeout`. `pg_stat_activity` showed a
    server connection `active` in `ClientRead` for minutes: through the transaction pooler (6543),
    the pipelined queries of postgres.js arrived incomplete, the server waited 2 min and its error
    reached the next query on that connection. Fix: the **session** pooler (5432) for `DATABASE_URL`,
    at most 3 connections per API instance, idle connections closed after 5 s and the instance kept
    awake that long after each request (`waitUntil` in `vercel.ts`), the function moved to `dub1`
    (the project is in eu-west-1, not Frankfurt). Sentry's `beforeSendTransaction` dropped (v11 warns
    it is ignored; no tracing anyway). The Sentry report itself showed the scrubbing works
    (identifiers and parameters redacted, account id only); its frames are bundle lines until the API
    project gets the Sentry upload variables (AC13).
  - Production incident (2026-12-08): `EMAXCONNSESSION`, the session pooler's 15 connections full
    during a burst of instances (no connection left open by the API in `pg_stat_activity`). Pool Size
    raised to 40 by the human; the API answers 503 `server_busy` with `Retry-After: 2` (the app
    retries a 5xx) and reports one Sentry warning, `db-busy`, instead of an error per route.
  - Next: the human's steps in `docs/runbooks/production.md`, then the launch checks there.
