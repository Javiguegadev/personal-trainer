# 028 — AI jobs, premium access in the beta, and the plan container

- Status: approved on 2026-12-17 (the human accepted the assumptions as written)
- Phase: E7 (first spec; `docs/plans/e7-e8-health.md`, D2 and D3; ADR 009)
- Tier: mixed (the jobs and the access are for premium features; the plan container is free)

## Problem / user story

As the team, we want one way to run the long AI work of E7 (a meal plan, a workout program), to decide
who may use it during the beta without a paywall, and to keep it from spending the budget of the AI that
every user needs to log, so that 025c, 030 and the rest only add their own model call.

As a user who accepted a proposed menu, I want to see which planned meals came from it and remove the
rest of it in one tap, so that a plan I no longer want does not stay in my week item by item.

## Decisions taken with the human (2026-12-17)

- **Budget share:** the premium (Opus) features stop when the day's total AI spend reaches **75 %** of
  `AI_DAILY_BUDGET_USD` (spec 018); the remaining 25 % stays for the standard (Haiku) features.
- **Lab access in the database:** a `lab` mark on the invite list, set with
  `pnpm --filter @pt/db beta:invite lab <email>`, without a redeploy; `PREMIUM_AI_ACCESS=beta` opens
  the premium features to every beta user, with a lower cap.
- **The plan container is visible now:** an origin line on planned items and "Quitar este menú". The
  proposed menu of spec 025 (part b) writes the container from this spec on.

## Assumptions (to confirm in the review)

- **Where the work runs (ADR 009):** a feature's route creates an `ai_jobs` row, answers 202 and does the
  work after the response with `waitUntil` (240 s limit, under Vercel Hobby's 300 s); the app polls the
  job. The daily Vercel cron deletes expired jobs; the weekly batches of 031 and 035 join it later.
- **No AI feature here.** The first job kinds are `meal_plan` (025c) and `workout_program` (030); this spec
  tests the jobs with a fake runner. The wait screen (`WaitingSteps` driven by the job's `step`) and the
  "Tu menú está listo" card on Today ship with 025c, the first consumer.
- **Three beta plans** until E6 maps the paid tiers: `beta` (today's caps, no premium feature),
  `beta_premium` (every beta user once `PREMIUM_AI_ACCESS=beta`: 1 meal plan and 1 workout program a
  day) and `beta_lab` (accounts marked `lab`: 5 of each a day). A plan's cap of 0 means "not entitled"
  (403), a cap used up means 429. `PREMIUM_AI_ACCESS` is `off`, `lab` (the default: only lab accounts)
  or `beta`.
- **The cap counts jobs, not model calls**: the day's jobs of that kind (UTC day, like every cap),
  cancelled and failed ones included, except a job the budget refused (it cost nothing).
- **`mealPlanMode` stays `core` for every plan** until 025c ships the AI plan; 025c flips it for
  `beta_premium` and `beta_lab`.
- **Origin is set by the API, never by the app:** an item gets the origin of its container (`menu`, later
  `ai`), `professional` when it comes from a proposal (spec 022), else `manual`. A copy (spec 013 "copy
  day / week") is a new hand-made item: `manual`, no container. Editing an item keeps its origin and
  container.
- **"Quitar este menú" removes what is pending:** the container's items that are not logged, on any day
  of the menu. Logged items and the items the user added by hand stay. The app works it out from the
  planner it already loads for those days (at most 7), so it works offline like every planner write.
- **Retention:** a job (input, snapshot, result) is deleted 30 days after it was created. The snapshot is
  the minimal slice the model saw, built by each feature (never the name, email or birth date).

## Acceptance criteria

### Jobs (ADR 009)

- **AC1** — Given an entitled user under the cap, when a feature's route starts a job, then the API
  stores an `ai_jobs` row (`running`, step `reading`, the validated input and the snapshot), answers
  **202** with the job at once, and runs the work after the response; the work stops itself after
  240 s. _(premium)_
- **AC2** — Given a retry with the same `clientRequestId`, then the API returns the same job and never
  starts a second one. Given another start of the same kind while one is running, then **409**
  `job_running` with the running job, so the app follows it. _(premium)_
- **AC3** — Given `GET /me/ai-jobs/{id}`, then the owner gets its status, its step (`reading`,
  `choosing`, `checking`), and its result (validated by the kind's schema) or its failure reason; another
  user's job is 404. Given a job still `running` 300 s after it started, then it is stored and returned
  as `failed` with reason `timeout`. _(premium)_
- **AC4** — Given a job that finished while the app was closed or on another screen, then
  `GET /me/ai-jobs?unseen=true` lists the user's finished jobs of the last 24 h not yet marked seen, and
  `POST /me/ai-jobs/{id}/seen` marks one. _(premium)_
- **AC5** — Given `POST /me/ai-jobs/{id}/cancel` on a running job, then it becomes `cancelled`; a result
  that arrives later is discarded; the job still counts against the cap. On a finished job: **409**.
  _(premium)_
- **AC6** — Given a model failure, a budget refusal, an output that fails its schema or an unexpected
  error, then the job ends `failed` with `ai_unavailable`, `budget`, `invalid_output` or `error`. Every
  model call of a job records its `ai_usage` row with the job's id, so a job's cost is the sum of its
  rows. Sentry gets the job id and kind, never its input, snapshot or result. _(premium)_
- **AC7** — Given the daily cron (`GET /internal/cron/daily` with `Authorization: Bearer CRON_SECRET`),
  then jobs created more than 30 days ago are deleted and the route answers 200 with the count; without
  the secret, or with a wrong one, 401. Given `CRON_SECRET` unset, the route always answers 401.
  _(premium)_

### Premium access in the beta (D2)

- **AC8** — Given an account marked `lab` on the invite list, then its plan is `beta_lab`; otherwise,
  with `PREMIUM_AI_ACCESS=beta`, `beta_premium`; otherwise `beta`. `PREMIUM_AI_ACCESS=off` gives `beta`
  to everyone, lab included. The same email in another case finds its row (emails are lower case).
  _(all)_
- **AC9** — Given `PLANS`, then `beta` keeps today's caps and has 0 for `meal_plan` and
  `workout_program`; `beta_premium` adds 1 a day of each, `beta_lab` 5 a day of each; the standard caps
  are the same on the three plans. Given a premium feature with cap 0, then its route answers **403**
  `not_entitled` before anything else; given the cap used up, **429** `cap_reached`. _(all)_
- **AC10** — Given `GET /me/entitlements`, then the app gets the plan, whether premium is on, each capped
  feature's cap and what is left today, and `mealPlanMode`. The app caches it for offline use and
  refreshes it on app open and after a 403 or 429 from a capped route. _(all)_
- **AC11** — Given `beta:invite lab <email>` (and `beta:invite unlab <email>`), then the invite row's
  mark changes and the script prints the email with its mark; an email not on the list is added with
  the mark; `beta:invite list` shows the mark. _(human tool)_
- **AC12** — Given Profile, then the account section shows "Plan: Beta" or "Plan: Beta con IA avanzada"
  (both premium plans), from the cached entitlements. es and en. _(all)_

### Budget share

- **AC13** — Given `AI_DAILY_BUDGET_USD`, when the day's total spend reaches 75 % of it, then every
  premium feature's model call is refused before it is made (the job fails with `budget`, no `ai_usage`
  row, no use of the cap), while the standard features keep running until 100 %. Monitoring sends one
  warning per UTC day when the spend crosses 75 % ("premium AI paused"), next to the existing 80 % and
  100 % ones. Without a budget (dev), nothing changes. _(premium)_

### The plan container (ADR 006)

- **AC14** — Given "Añadir al plan" of a proposed menu (spec 025 AC8), then the same single write stores a
  container (`meal`, origin `menu`, the menu's first and last day) and its items point to it; the API
  sets each item's origin to `menu`. Offline, the write is queued as one. "Deshacer" removes the items
  and the container. _(free)_
- **AC15** — Given a planned item with a container, then the planner shows a muted line under it, "Del
  menú propuesto", in the day's planned list and in the item's sheet. Professional items keep "Propuesto
  por …" (spec 022); hand-made items show no line. Screen readers read the line with the item. _(free)_
- **AC16** — Given the sheet of an item with a pending menu, then "Quitar este menú" asks for
  confirmation, naming how many planned meals are pending and the menu's days ("Se quitarán 14 comidas
  pendientes del menú del 15 al 21 dic. Lo que ya registraste se queda."); confirming removes exactly
  those items and marks the container removed; "Deshacer" for 10 s brings back exactly them. Logged
  items and the items added by hand to those days stay. Offline, it is queued like any planner write.
  _(free)_
- **AC17** — Given any write of a planned item, then the API sets the origin (AC14, `professional` for a
  proposal's item, else `manual`) and ignores any origin sent by the app; a container id that is not the
  user's is 400; copies of spec 013 are `manual` without a container; editing an item keeps its origin
  and container. Existing items with a proposal become `professional`, the rest `manual`. _(free)_

### Privacy

- **AC18** — Given the data export, then it includes the user's jobs (kind, status, dates, input,
  snapshot, result) and the plan containers. Given the account deletion, then jobs and containers are
  deleted, and the `ai_usage` rows keep their cost without the user or the job. _(all)_

## Data changes

| Table                 | Column                                          | Type                                                                             | Notes                                              |
| --------------------- | ----------------------------------------------- | -------------------------------------------------------------------------------- | -------------------------------------------------- |
| ai_jobs (new)         | id                                              | uuid pk default random                                                           |                                                    |
|                       | user_id                                         | uuid not null → profiles, on delete cascade                                      |                                                    |
|                       | kind                                            | text not null                                                                    | `AiJobKindSchema` (`meal_plan`, `workout_program`) |
|                       | status                                          | enum `ai_job_status` (running, succeeded, failed, cancelled)                     | default `running`                                  |
|                       | step                                            | text null                                                                        | `reading` · `choosing` · `checking`                |
|                       | failure                                         | text null                                                                        | `AiJobFailureSchema`                               |
|                       | client_request_id                               | uuid not null                                                                    | unique with `user_id` (AC2)                        |
|                       | input                                           | jsonb not null                                                                   | the kind's request schema                          |
|                       | snapshot                                        | jsonb null                                                                       | what the model saw (minimal)                       |
|                       | result                                          | jsonb null                                                                       | the kind's result schema                           |
|                       | started_at                                      | timestamptz not null default now()                                               |                                                    |
|                       | finished_at                                     | timestamptz null                                                                 |                                                    |
|                       | seen_at                                         | timestamptz null                                                                 | AC4                                                |
|                       | created_at                                      | timestamptz not null default now()                                               | retention, cap                                     |
| plan_containers (new) | id                                              | uuid pk (from the app, like planned items)                                       |                                                    |
|                       | user_id                                         | uuid not null → profiles, on delete cascade                                      |                                                    |
|                       | kind                                            | enum `plan_kind` (meal, training)                                                | training is for 030                                |
|                       | origin                                          | enum `planned_origin`, check in (menu, ai)                                       |                                                    |
|                       | ai_job_id                                       | uuid null → ai_jobs, on delete set null                                          | for `ai` (025c, 030)                               |
|                       | from_date, to_date                              | date not null, check to ≥ from and ≤ from + 27 days                              |                                                    |
|                       | recorded_at, deleted_at, created_at, updated_at | as the planner tables (spec 013 AC23)                                            | a removed menu is a tombstone                      |
| planned_meal_items    | container_id                                    | uuid null → plan_containers, on delete set null                                  | partial index where not null                       |
|                       | origin                                          | enum `planned_origin` (manual, menu, ai, professional) not null default `manual` | set by the API                                     |
| planned_workouts      | container_id, origin                            | same                                                                             |                                                    |
| ai_usage              | job_id                                          | uuid null → ai_jobs, on delete set null                                          | the cost of a job (AC6)                            |
| beta_invites          | lab                                             | boolean not null default false                                                   | AC8, AC11                                          |

Indexes: `ai_jobs` unique `(user_id, client_request_id)`; unique `(user_id, kind) where status =
'running'` (AC2); `(user_id, created_at desc)`; `(created_at)` for the cron. One migration (`0027`); its
backfill (`origin = 'professional'` where `proposal_id is not null`, on both planner tables) is pasted
by the human into the generated file before `db:migrate` (the hook blocks editing migrations).

RLS: `ai_jobs` and `plan_containers` are readable by their owner only; every write goes through
apps/api. `beta_invites` keeps no policies.

## API contracts

- `@pt/contracts`:
  - `entitlements.ts`: `PlanIdSchema` gains `beta_premium`, `beta_lab`; `CappedFeatureSchema` gains
    `meal_plan`, `workout_program`; `PremiumFeatureSchema`; `PremiumAccessSchema` (`off`, `lab`, `beta`);
    `PREMIUM_LIMITS` (caps per plan, `budgetShare: 0.75`); `EntitlementsResponseSchema`.
  - `ai-jobs.ts`: `AI_JOB_LIMITS` (`runMs` 240 000, `staleMs` 300 000, `retentionDays` 30, `unseenHours`
    24, `pollMs` 2 000); `AiJobKindSchema`, `AiJobStatusSchema`, `AiJobStepSchema`,
    `AiJobFailureSchema`, `AiJobSchema` (`result` is `unknown` until each kind adds its schema),
    `AiJobStartResponseSchema`, `AiJobListQuerySchema`, `AiJobListResponseSchema`,
    `CronDailyResponseSchema`.
  - `plan.ts`: `PlannedOriginSchema`, `PlanContainerSchema`, `PlanContainerUpsertSchema`; planned items
    gain `containerId` and `origin` (read only); `PlanMealChangesRequestSchema` and
    `PlanWorkoutChangesRequestSchema` gain `containers` (upserts) and `containerDeletes`;
    `PlanResponseSchema` gains `containers` (those that overlap the range).
- Routes (each with happy path + 401 + 403 tests; 403 is also not invited or no consent, as today):
  - `GET /me/entitlements` → 200 / 401 / 403
  - `GET /me/ai-jobs/{id}` → 200 / 401 / 403 / 404
  - `GET /me/ai-jobs?unseen=true` → 200 / 401 / 403
  - `POST /me/ai-jobs/{id}/seen` → 204 / 401 / 403 / 404
  - `POST /me/ai-jobs/{id}/cancel` → 200 / 401 / 403 / 404 / 409
  - `GET /internal/cron/daily` → 200 / 401 (bearer `CRON_SECRET`; not under `/me`, no user)
  - `POST /me/plan/meal-items` and `POST /me/plan/workouts` (spec 013) accept containers → 200 / 400 /
    401 / 403
  - The routes that start jobs belong to 025c and 030: 202 / 400 / 401 / 403 (`not_entitled`) / 409
    (`job_running`) / 429 (`cap_reached`).
- `@pt/core`: `PLANS` with `caps`, `premium` and `mealPlanMode` per plan; `planFor({ lab, access })`;
  `canUse` unchanged in shape; `aiBudget(spent, budget, tier)` with the 75 % share; `budgetAlerts`
  gains 75; `jobView(job, now)` (stale → `timeout`); `isJobExpired(job, now)`;
  `pendingMenuItems(container, items)`.
- `@pt/ai`: each feature declares `tier: 'standard' | 'premium'` in `FEATURES`; `withAiBudget` passes it.
- `apps/api`: `services/ai-jobs.ts` (`startAiJob(deps, user, kind, request, run)` with the cap, the
  running check and `deps.background`), `services/entitlements.ts` reads the lab mark and
  `PREMIUM_AI_ACCESS`; env `PREMIUM_AI_ACCESS`, `CRON_SECRET`; `vercel.json` gains
  `crons: [{ path: '/internal/cron/daily', schedule: '0 3 * * *' }]`.
- `@pt/api-client`: `useEntitlements`, `useAiJob(id)` (polls every `pollMs` while running),
  `useUnseenAiJobs`, `useCancelAiJob`, `useMarkAiJobSeen`; the planner hooks carry containers; the mock
  backend gets entitlements (a key to pick the plan in E2E), jobs and containers.

## UI

- Planner (spec 013 day screen and the planned item sheet): the origin line (AC15) and "Quitar este
  menú" with its confirmation and "Deshacer" (AC16). States: online, offline (queued), a menu with
  nothing pending (the action is hidden).
- Profile: the "Plan" row (AC12), from the cache; while loading it shows nothing.
- i18n (es reference, en): `plan.origin.menu`, `plan.origin.ai` (for 025c),
  `plan.removeMenu.{action,title,body,confirm,cancel,done,undo}`, `profile.plan.{label,beta,premium}`.
- No job screen here (025c).

## Safety & edge cases

- `ed_soft_stop`: menus are not proposed (spec 025 AC14), but a container from before can still be
  removed; the origin line and the confirmation carry no numbers (meal counts only, no kcal).
- Minors and other flags: each job kind lists the safety flags that stop it (decided in its spec); the
  check runs before the cap, so a blocked user never spends a use. No kind exists yet.
- A function that dies mid-job leaves a `running` row: read as `timeout` after 300 s (AC3), and the
  start of a new job expires the user's stale ones first, so the "one running per kind" index never
  locks a user out.
- Two devices starting the same kind: the second gets 409 with the running job and follows it.
- A budget refusal in the middle of a job (several calls): the job fails with `budget`; the feature
  decides its fallback (025c: the free plan).
- Caps and the budget use the UTC day (as specs 014 and 018); "unseen" uses the last 24 h.
- Retention and privacy: 30 days, export, deletion (AC7, AC18); no job content in logs or Sentry.
- Removing a menu never touches logs; a removed container's logged items keep their origin line.

## Out of scope

- Any AI feature: the AI meal plan (025c), workout programs (030), adaptive training (031), memory (032),
  coach chat (033). Their caps above are placeholders that each spec confirms.
- The wait screen and the "ready" card on Today (025c); notifications when a job finishes (034).
- Message Batches and the weekly work (031, 035): ADR 009 only sets where they run.
- Payments, the `entitlements` table and RevenueCat (E6); a free preview of premium features (each
  feature's spec).
- Containers for a professional's proposals and "Planificar con mi rutina" (they keep their own undo).
- Moving `ASSISTANT_LAB_EMAILS` (spec 019) to the lab mark.
- Automatic retries of failed jobs, and a queue service (ADR 009 decision 5).

## Open questions

- Caps: 1 a day of each premium kind for `beta_premium`, 5 for `beta_lab` (to confirm in 025c and 030).
- Should a cancelled job count against the cap (assumed yes: its model calls cost money)?
- The cron hour: 03:00 UTC (Vercel Hobby may run it any time within that hour).

## Progress

- [x] contracts (a25c617) · [x] db (e4cfce6, `0027` applied on dev 2026-12-17) · [x] core (d2df49f)
      · [x] api (0120514, 5d6fa43) · [x] client (88e870b) · [x] ui (c095300) · [x] e2e (bf8bbea,
      `plan-container.spec.ts`; full run 119/119 on 2026-12-17) · [x] close
- Every AC is covered: AC1–AC10, AC13, AC18 by `apps/api/src/routes/me/ai-jobs.test.ts` and the
  api-client `ai-jobs.test.ts`; AC9 and AC13 also by `@pt/core`; AC11 by `beta:invite` in `@pt/db`;
  AC12, AC14–AC16 by `plan-container.spec.ts`; AC14–AC17 by `apps/api/src/routes/plan/plan.test.ts`
  and the api-client tests; AC18 also by the account deletion integration test.
- Left for the human:
  - Before the merge: migration `0027` on production (with its backfill of `origin`).
  - Vercel (production): `CRON_SECRET` (a long random value) and `PREMIUM_AI_ACCESS=lab`; the cron
    in `vercel.json` runs on the production deployment only. After the deploy, `GET
/internal/cron/daily` with the bearer answers `{ "deletedJobs": 0 }`.
  - `beta:invite lab <email>` on production for the lab accounts.
  - The phone check in Expo Go: the origin line, "Quitar este menú" and its confirmation, "Deshacer",
    "Plan: Beta" in Profile.
  - A read of the copy (es and en): `plan.origin`, `plan.removeMenu`, `profileTab.plan`.
  - No feature starts a job yet: 025c (the AI menu) and 030 use `startAiJob`.
- Decisions taken during implementation:
  - D1: the premium or standard tier of a call comes from `PremiumFeatureSchema` in the contracts
    (`isPremiumFeature`), not from a `tier` field in `@pt/ai`'s `FEATURES`.
  - D2: a used-up premium cap reuses the code `ai_cap_reached` (429), not a new `cap_reached`.
  - D3: `GET /me/entitlements` needs a token and the invite, not the consent: it holds no health
    data and the app reads it on open. The AI job routes need the consent (a job holds health data).
  - D4: the standard features count against `beta` (their caps are the same on the three plans), so
    their routes do not read the invite list; only `/me/entitlements` and the job starts do.
  - D5: a job asks the premium share of the budget before its work starts; past 75 % it fails with
    `budget` without calling the work. The runner records a failed model call from the thrown
    `AiUnavailableError`; the work records its answered calls with `context.recordCall`.
  - D6: a container's AI job that is not the user's (or expired) is stored as null, like a stale link;
    a container of the other kind is 400 `containers.N.kind`; a removed container takes no new row.
  - D7: `vercel.json` sets `maxDuration: 300` on the function and the daily cron at 03:00 UTC.
  - D8: "Quitar este menú" removes the menu's pending meals from today on; the past days of the menu
    stay as they were (the planner no longer changes past days), as do the logged meals and the meals
    added by hand. The confirmation names the days from today (or the menu's first day) to its last.
  - D9: the confirmation of "Quitar este menú" is a warning notice inside the item's sheet (as the
    sign-out one in Profile), not a new screen; the copy keys are `plan.removeMenu.{action, bodyOne,
bodyOther, range, oneDay, confirm, cancel, done}` ("Deshacer" is the planner toast's own).
  - D10: the plan line sits under the Profile title, `profileTab.plan.{label, beta, premium}` (there
    is no `profile` key or account section in Profile).
  - D11: one origin line for planned rows (`usePlannedOrigin`): "Propuesto por …" for a proposal,
    "Del menú propuesto", "Del plan con IA" (025c, 030); it is also read with the row by screen
    readers. The test ids became `meal-planned-origin` and `day-plan-item-origin`.
  - D12: the mock backend picks the plan from the storage key `pt.mock-plan.v1`
    (`{ "plan": "beta_lab" }`), as the lab mark and `PREMIUM_AI_ACCESS` do on the API; the mock DB
    key is now `pt.mock-db.v20`. No route starts a job yet, so the job tests seed the mock database.
  - D13: the app reads the entitlements when the signed-in app opens and comes back to the front
    (`EntitlementsRefresh`), and both clients call `onCapRefusal` on a 403 `not_entitled` or a 429
    `ai_cap_reached`, which marks them stale.
  - The account deletion integration test failed before this spec on the weight `source` of spec 027;
    fixed with the spec 028 checks (it now takes about 90 s on the dev pooler).
