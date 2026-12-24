# 031 — Adaptive training

- Status: approved on 2026-12-22 (the human accepted the assumptions as written)
- Phase: E7 (`docs/plans/e7-e8-health.md`, row 031; after 028, 029, 030 and 032)
- Tier: premium (`beta_premium`, `beta_lab`); `beta` keeps its routine as today

## Problem / user story

As a user who follows a routine, I want a short weekly proposal that tells me where to add weight or reps,
where to hold or step back, and when to take a lighter week, so that my routine moves with what I really
do instead of staying the same for months.

As the team, we want `@pt/core` to compute every change from the logs (BLUEPRINT §4), and the AI only to
explain it and to swap an exercise when a rule asks for it.

## Decisions taken with the human (2026-12-22)

- **The AI runs when the user opens the proposal, not in a weekly batch.** `core`'s proposal shows at once
  with fixed wording; Claude Opus 5.5 explains it, and picks the swaps, in a job (spec 028) that takes
  seconds. Only the proposals somebody looks at cost money. This changes row 031 of the plan and point 4
  of ADR 009 (the batch stays an option for 035): both have a note since 2026-12-22.
- **The user accepts per exercise.** A list of ticked changes ("Press de banca: 60 → 62,5 kg"); the user
  unticks what they do not want and taps "Aplicar 5 cambios", with "Deshacer".

## Assumptions (to confirm in the review)

### What is adapted

- **Any routine of the user** (starter, by hand or AI), with one exception: while a professional with the
  training scope is linked (spec 022), nothing is proposed. "Tu entrenador lleva tu rutina", as the
  calorie review does with the nutritionist's targets.
- **Loads go up, volume never does.** The proposal can change weight, reps, time and one exercise for
  another; the only change in sets is downwards (the lighter week). No extra set, exercise, session, day
  or minute. Raising volume waits for the professional review.
- **The routine has no weight today**: a session is prefilled with last time's values (spec 010 AC18). An
  accepted change stores a **next target** (weight, reps or time) on the routine's exercise. It prefills
  that exercise until the user logs it once; from then on last time's values rule again. So a target the
  user ignores disappears by itself.
- **Effort is known per session, not per set** (spec 009). The rules use the session RPE when there is
  one, and never ask for more data.

### The rules (`adaptation-v1`, provisional, `ADAPTATION_RULES` in `@pt/contracts`)

The window is the reviewed week (Monday to Sunday) and the three before. "Session" below is a logged
session of that exercise with the routine's sets done.

| Change         | When                                                                                                    | What                                                                   |
| -------------- | ------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| `raise_weight` | the last 2 sessions reached the top of the rep range in every set with the same weight or more, RPE ≤ 8 | one step (2.5 kg or 5 lb), reps back to the bottom of the range        |
| `raise_reps`   | the same, without weight, or when one step is over 10 % of the weight                                   | the range goes up by 2 (at most 20 reps)                               |
| `raise_time`   | the last 2 sessions reached the time in every set, RPE ≤ 8                                              | + 10 s (at most 120 s)                                                 |
| `lower_weight` | the last 2 sessions were under the bottom of the range in at least half of the sets                     | about 5 % less, at least one step                                      |
| `swap`         | 4 sessions over at least 3 weeks without more weight, reps or time, and no `lower_weight` pending       | another exercise for the same muscles (the AI picks it)                |
| `deload`       | two of the three tiredness signs below, and no lighter week in the last 4 weeks                         | one week with a set less per exercise (never under 2) and 10 % less kg |

- **The weight step stays within the source** (`g-resistance-05`, ACSM: 2 to 10 % after one or two extra
  reps on two sessions in a row). We ask for the top of the range twice, which is close but not the same:
  for the professional review.
- **Tiredness signs:** (1) a mean session RPE of 9 or more over at least 3 sessions in the last 2 weeks;
  (2) at least half of the exercises done in both of the last 2 weeks went down in weight or reps; (3) 4
  or more days with under 6 h of sleep or high stress in the reviewed week.
- **A lighter week replaces everything else**: with `deload` there are no other changes. It is one
  choice ("Hacer una semana más suave"), it lasts from the day it is accepted to 7 days later, and it does
  not touch the routine: the sessions start lighter and then go back by themselves. With a low readiness
  the same day (spec 011) the cut is made once, never twice.
- **Nothing goes up** in a week with 3 or more days of little sleep or high stress, or with the
  `high_training_load` flag; the review says why. Lowering and the lighter week are not blocked.
- **An exercise that loads a stored injury area** (spec 030) is never raised and is never a swap
  candidate. Without areas but with the `injury` flag, nothing goes up and the screen says why.
- **At most 6 changes and 2 swaps a week**, in routine order, so the list is read in a minute.
- **Few sessions done** (under half of the planned or declared ones for 3 weeks) gives no change but a
  line without judgement: "Has hecho 3 de las 9 sesiones. Si tu semana ha cambiado, puedes ajustarla", with
  a link to "Mi semana". The days belong to the user.

### When

- The proposal of a week is computed on the first read from its Monday (user's day start), like the
  weekly review, and stored with the numbers it used. It needs a routine and at least 3 sessions started
  from it in the last 14 days; before that, nothing shows. No backfill, no notification (034).
- It stays until the user decides or the next week's replaces it.

### The AI

- **One job a week** (`training_adaptation`, Opus 5.5, effort decided by the eval), started when the
  user opens the proposal screen. Fixed wording shows meanwhile and stays if the job fails, the budget
  is spent or there is no connection: the user is never made to wait and never sees an error for it.
- **It writes** a summary (≤ 300 characters, with cited passages) and one reason per change (≤ 140), and
  picks for each `swap` one of up to 6 candidates chosen by `core` (same main muscle, the user's
  equipment, no injured area, not in the session already), or none. It cannot add, remove or change a
  number.
- **No tool loop**: the candidates and the passages on progression, failure and deload go in the prompt.
- **What it sees:** locale, goal, focus, experience, age band; the proposed changes with their facts
  (exercise name, from, to, sessions counted, reps reached); the mean RPE; the count of days with little
  sleep or high stress; the swap candidates; the `training` memories (spec 032). Never the name, email,
  birth date, body weight, injury text or areas, dates, or the sleep hours.
- **Checks:** texts pass spec 030's screens; a number must be in the change's facts or in the cited
  passages; a failed text falls back to the fixed one; a pick that is not a candidate is dropped.
- **Consent:** the logged loads, the effort and the count of tired days reach the AI provider for this,
  so `CONSENT_VERSION` → `2026-12-v21`.

## Acceptance criteria

### The proposal

- **AC1** — Given an entitled user with a routine and at least 3 sessions started from it in the last 14
  days, when Today or the Training tab opens on or after a Monday, then a card "Tu entreno de esta semana"
  shows the proposal in one line ("5 cambios propuestos", "Te proponemos una semana más suave") with "Ver",
  until the user decides or closes it. Given the `beta` plan, then nothing shows and the API answers 403
  `not_entitled`. _(premium)_
- **AC2** — Given the logs, then `trainingAdaptation(...)` in `@pt/core` returns the changes of the rule
  table, each with its from, to and facts; the same input gives the same output, and the stored proposal
  keeps `rulesVersion`. A test runs simulated four-week histories: steady progress, a stall, a load too
  heavy, tired weeks, light dumbbells, a bodyweight routine, few sessions. _(premium)_
- **AC3** — Given no rule that applies, then the card says "Sigue igual esta semana" with the main reason
  and "Entendido"; nothing else is proposed. _(premium)_
- **AC4** — Given a raise, then the new weight is at most 10 % over the last one, on a step of the user's
  unit, and never over 500 kg; the reps and times stay within `PROGRAM_AI_BOUNDS` for the user's profile.
  _(premium)_
- **AC5** — Given 3 or more days of little sleep or high stress in the week, `high_training_load`, or an
  injury as in the Assumptions, then nothing goes up where the rule says so, and the screen gives the
  reason. _(premium)_
- **AC6** — Given a linked professional with the training scope, then no proposal is computed and the
  Training tab says who manages the routine. _(premium)_

### Explanation and swaps

- **AC7** — Given the proposal screen, then the changes show at once with fixed wording, and one
  `training_adaptation` job starts for that week; when it succeeds, its summary with sources and its
  reasons replace the fixed ones without moving the ticks. Opening the screen again never starts a second
  job for that week. _(premium)_
- **AC8** — Given a stalled exercise, then the job's pick shows as "Cambiar Press de banca por Press con
  mancuernas", **unticked**, with its reason; given no pick or a failed job, then the line says "Llevas 4
  sesiones sin subir en Press de banca" and links to "Mi rutina". _(premium)_
- **AC9** — Given a failed, refused or cancelled job, then the fixed wording stays and the changes can be
  applied as usual. _(premium)_

### Decision

- **AC10** — Given the list, when the user taps "Aplicar N cambios", then the routine is updated in one
  write: next targets, rep ranges, times and swaps (a swap keeps the sets, rep range and rest); session
  ids, order, planned sessions and the rotation do not change. "Ahora no" stores the rejection and
  changes nothing. With nothing ticked, "Aplicar" is disabled. _(premium)_
- **AC11** — Given an applied weight of 62.5 kg, when that exercise starts in a session, then its sets are
  prefilled with 62.5 kg and the bottom of the rep range, with "Objetivo: 62,5 kg" on the card; once the
  exercise has been logged, the next session is prefilled from the log. _(premium)_
- **AC12** — Given an accepted lighter week, then every session started from the routine in its 7 days
  has one set less in exercises with 3 or more and 10 % less weight (rounded down to a step), with
  "Semana suave hasta el 4 ene. · Entrenar normal"; after it, sessions start as before. The sessions of
  that week do not count for the rules. _(premium)_
- **AC13** — Given "Deshacer" (10 s), then the routine goes back as it was and the proposal is open again;
  given a routine changed since, then 409 `adaptation_stale`. _(premium)_
- **AC14** — Given a routine edited after the proposal was computed, then a change whose exercise is gone
  or whose target is different is marked "Tu rutina ha cambiado" and cannot be ticked; the API checks it
  again. A second decision answers 409 `adaptation_decided`; a proposal that is not the latest,
  409 `adaptation_stale`. _(premium)_

### Safety, offline, eval and privacy

- **AC15** — Given `pregnancy` or `ed_soft_stop`, then nothing is computed or shown and the API answers
  403 `programs_unavailable`. _(premium)_
- **AC16** — Given no connection, then the last proposal received shows with its fixed or AI texts, and
  "Aplicar" and "Ahora no" say "Necesita conexión". A session started offline uses the targets and the
  lighter week already received. _(premium)_
- **AC17** — Given the eval (`apps/api/evals/training-adaptation.ts`, 40 cases, 32 es and 8 en; run only
  with the human's OK, `--check` free), then: ≥ 95 % valid answers; 0 numbers outside the facts and
  passages; 0 picks outside the candidates; ≥ 90 % of the texts shown; an Opus judge scores truth and
  usefulness ≥ 4 of 5 on average; cost ≤ 0.04 USD a proposal; p90 under 30 s. _(premium)_
- **AC18** — Given the export, then it includes the proposals with their numbers and decisions; given the
  account deletion, then they are deleted. The job's snapshot holds only the slice of the Assumptions (a
  test checks its keys). `CONSENT_VERSION` is `2026-12-v21` and users are asked again. _(all)_

## Data changes

| Table                | Column                  | Type                                                                   | Notes                                        |
| -------------------- | ----------------------- | ---------------------------------------------------------------------- | -------------------------------------------- |
| training_adaptations | id                      | uuid PK default random                                                 | server-generated                             |
|                      | user_id                 | uuid FK profiles cascade                                               | unique (user_id, week_start)                 |
|                      | week_start              | date                                                                   | the Monday of the reviewed week              |
|                      | program_id              | uuid null → workout_programs, set null                                 | the routine it was computed for              |
|                      | status                  | enum `review_status` (`proposed`, `no_change`, `accepted`, `rejected`) | reused from spec 014                         |
|                      | changes                 | jsonb                                                                  | the changes, with the ones applied           |
|                      | inputs                  | jsonb                                                                  | the numbers used and the reasons for none    |
|                      | rules_version           | text                                                                   | `adaptation-v1`                              |
|                      | ai_job_id               | uuid null → ai_jobs, set null                                          | the week's job (AC7)                         |
|                      | texts                   | jsonb null                                                             | the AI's texts; they outlive the 30-day job  |
|                      | before                  | jsonb null                                                             | the changed exercises before, for "Deshacer" |
|                      | deload_from / deload_to | date null / date null                                                  | set when a lighter week is accepted          |
|                      | created_at / decided_at | timestamptz / timestamptz null                                         |                                              |
| program_exercises    | next_weight_kg          | numeric(5,2) null                                                      | check 0 to 500                               |
|                      | next_reps               | smallint null                                                          | check 1 to 100                               |
|                      | next_duration_s         | integer null                                                           | check 1 to 10800                             |
|                      | next_set_at             | timestamptz null                                                       | used while the exercise is not logged after  |

- One additive migration (`0030`). `ai_jobs.kind` is text, so the new kind needs none.
- RLS: `training_adaptations` readable only where `user_id = auth.uid()`; no write policies (writes go
  through the API).
- A routine write from the editor keeps the next target of an exercise it did not change.

## API contracts

- `@pt/contracts`:
  - `training-adaptation.ts`: `ADAPTATION_RULES`, `AdaptationChangeSchema` (discriminated by `kind`; keyed
    by session id, position and exercise id), `AdaptationReasonSchema`, `TrainingAdaptationSchema`,
    `TrainingAdaptationResponseSchema` (`{ adaptation, deload }`), `AdaptationDecisionRequestSchema`
    (`{ decision, changeIds }`), `AdaptationDecisionResponseSchema` (`{ adaptation, program }`),
    `TrainingAdaptationAiSliceSchema`, `TrainingAdaptationAiOutputSchema` (loose).
  - `training.ts`: `ProgramExerciseSchema` and its input gain `next` (null by default).
  - `entitlements.ts`: `PremiumFeatureSchema` + `training_adaptation` (`beta` 0, `beta_premium` 1, `beta_lab`
    5 a day; the one job a week is checked apart).
  - Error codes `adaptation_decided`, `adaptation_stale`. `CONSENT_VERSION` `2026-12-v21`.
- Routes (happy path + 401 + 403 tests):
  - `GET /me/training-adaptation?today=` → 200 / 400 / 401 / 403 (`not_entitled`, `programs_unavailable`,
    consent)
  - `POST /me/training-adaptation/{weekStart}/explain` → 202 (job; the same job on a repeat) / 401 / 403 /
    404 / 409 `job_running` / 429
  - `POST /me/training-adaptation/{weekStart}/decision` → 200 / 400 / 401 / 403 / 404 / 409
  - `DELETE /me/training-adaptation/{weekStart}/decision` ("Deshacer") → 200 / 401 / 403 / 404 / 409
- `@pt/core` (test-first): `training/adaptation` (`trainingAdaptation`, `swapCandidates`,
  `applyAdaptation`, `undoAdaptation`, `adaptationSlice`, `adaptationTextsFromAi`), `training/program`
  (`sessionFromProgram` reads the next target), `checkin/adjust` (one cut for the lighter week and the
  readiness).
- `@pt/ai`: the `training_adaptation` feature, its prompt and a non-strict `answer` tool (spec 021 D33).
- `@pt/api-client`: `useTrainingAdaptation` (cached offline), the job start, the decision and the undo
  (never queued, like the weekly review), which refresh the routine; mock routes with a rule-based text.

## UI

- Routes: `training/adaptation` (summary, changes with ticks, reasons, sources, "Aplicar N cambios",
  "Ahora no"). `TrainingAdaptationCard` on Today and the Training tab; "Objetivo: 62,5 kg" and the lighter
  week line in the live session.
- States: loading; proposal with fixed wording; texts arriving; no change; lighter week; blocked raises
  with the reason; routine changed; offline; applied with "Deshacer"; managed by a professional; error
  with retry.
- Copy: neutral, no praise or blame, no promise of results. "Orientativo" on the screen.
- Mobile-first 360–430 px, light and dark, touch targets ≥ 48 px.
- i18n (es reference + en): `adaptation.*`, `session.target`, `session.deload`, `consent.points`.
- E2E (`apps/e2e/tests/training-adaptation.spec.ts`, mock, seeded four-week history): untick one change and
  apply the rest, then the session starts with the new weight; "Deshacer"; a stall with its swap; a
  lighter week in the session; a tired week without raises; a failed job; the `beta` plan without the card.

## Safety & edge cases

- **Pregnancy and `ed_soft_stop`:** nothing (AC15).
- **Minors (16–17), `medical_condition` and 65+:** the cautious bounds of spec 030 and at most 3 raises a
  week; `medical_condition` adds "Consulta los cambios con tu médico".
- **Injuries:** no raise on an area, no diagnosis; the session keeps the "si algo te duele, para" line.
- **A wrong log** (600 kg for 60) cannot give a raise: a weight over 50 % above the exercise's median in
  the window is left out of the rules.
- **Weights in lb:** the step is 5 lb, computed in the user's unit and stored in kg.
- **The same exercise in two sessions** is read together and both get the same target.
- **Persistent tiredness:** signs in two proposals in a row after a lighter week show the line of spec 011
  about talking to a health professional, and no third lighter week is proposed.
- **Dates:** weeks by the user's local date and day start; `weekStart` not a Monday or in the future: 400.

## Out of scope

- More sets, exercises, sessions, days or minutes; periodisation in blocks.
- RPE or reps in reserve per set.
- Cardio, sport and other activities; changes to "Mi semana" or to the plan's dates.
- The Message Batches API; a notification when the proposal is ready (034); weekly insights (035).
- Showing the proposal to a linked professional.
- A free version: `beta` users see no change.

## Open questions

- For the professional reviewer: every number of `ADAPTATION_RULES` (two sessions at the top, RPE ≤ 8, the
  10 % cap, −5 %, the 4-session stall, the lighter week and its signs), never raising volume, the limits
  for minors, 65+ and `medical_condition`.
- For the professional reviewer, from the domain review of 2026-12-22:
  - Light loads: under 25 kg the weight never goes up (a step is over 10 %) but it can go down a lot
    (10 → 7.5 kg). Fewer reps instead? Does the lighter week round light loads too low as well?
  - `raise_weight` accepts a second session with more weight than the first. Must both be equal?
  - Must the last session be recent (14 days) for a raise? Must a weight that failed wait longer?
  - At the top of the range with RPE 9 for weeks, or at 20 reps or 120 s: a swap, or hold?
  - The performance sign counts with a single exercise done in both weeks. A minimum of 2 or 3?
  - Changes follow the routine's order. Should the loads to lower go first?
  - Swap candidates have no skill filter (Olympic lifts, muscle-ups). Leave them out for beginners?
  - Holds up to 120 s with `medical_condition`; raises on other areas after a warning sign (030).
- After E6: should `core`'s raises (no AI cost) be free, with the texts and swaps premium?

## Progress

- [x] contracts · [x] db (`0030` on dev) · [x] core · [x] ai · [x] api · [x] client · [x] ui · [x] e2e · [x] eval
- Decisions taken during implementation:
  - **D1** One change per exercise; its id is the exercise's id (`deload` for the lighter week). An
    exercise with different ranges in two sessions gets no change.
  - **D2** The exercise rules read the logs up to today, not only to the reviewed Sunday: a newer log is
    the safer one. Working sets are the heaviest ones, as many as the routine asks; a shorter session
    does not count. Raising and lowering need one weight in every set; with ramped sets the exercise is
    left alone. Cardio is left out.
  - **D3** `lower_weight` takes off 5 % rounded to the nearest step (at least one) and needs both sessions
    at the same or a higher weight. From a weight off the grid (12 kg) a raise takes a full step. After a
    lower load, the count of a stall starts again.
  - **D4** A cautious profile or a beginner whose range starts under 6 reps gets more reps, not more weight.
  - **D5** The tiredness signs start again after a lighter week. Two signs in two proposals within 6 weeks
    of it show `see_professional`; later, another lighter week. Without a lighter week to propose, two
    signs hold the raises (`raises_blocked_tired`).
  - **D6** The lighter week starts the day it is accepted and lasts 7 days. Accepting it stores each usual
    weight as the next target from the day after (04:00 UTC), so the sessions go back by themselves. The
    "Objetivo" line is hidden meanwhile.
  - **D7** Swaps come unticked and need the AI's pick; the candidates are never in the routine already.
    Unknown equipment: only what the routine uses. An injury without areas: no candidates.
  - **D8** The decision checks again: the routine, the injuries and flags, and the logs since the proposal
    (another weight, or reps that no longer ask for the change). Any of them: 409 `adaptation_stale`.
  - **D9** The slice also has which tiredness signs fired. The reasons have their own screen: advice to
    lower the load passes; more volume, failure, health, results to come and food never do.
  - **D10** No job for `no_change`. The result is also saved on the proposal, unless it was decided.
  - **D11** `few_sessions` needs a session in the first of the 3 weeks: a new user has missed nothing.
  - **D12** On the lighter week the AI's reason goes before the fixed line, which always shows what is taken
    away. "Objetivo" shows the reps too ("62,5 kg · 8 reps").
  - **D13** "Deshacer" stays on the proposal screen (10 s), also after "Ahora no". A closed card is kept on
    the device, by week.
  - **D14** Only the lighter week's summary cites a passage: asked to cite always, the model added the
    general 2 to 10 % rule to weeks it did not fit. The other texts rest on the log alone.
  - **Eval** (Claude Opus 5.5, effort medium): the first run on 2026-12-22 failed on truth (3.40;
    usefulness 4.17). Fixed: D14 in the prompt; the judge now reads the rules and passages the model has
    (it marked true facts as invented, so the two scores are not fully comparable); core's screen dropped
    "por otro ejercicio" and the 3 of "3 o más series". The second run passed: 40 of 40 valid, 0 numbers or
    picks out of place, 98 of 100 texts shown, truth 4.90, usefulness 4.72, 0.024 USD a proposal, p90 9.7 s.
  - The domain review of 2026-12-22 (core and prompt) found 15 bugs and 5 deviations. Fixed, except the
    questions above.
