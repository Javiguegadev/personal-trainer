# 030 — AI workout programs

- Status: approved on 2026-12-21 (the human accepted the assumptions as written, including the injury screen)
- Phase: E7 (`docs/plans/e7-e8-health.md`, row 030; after 028, 029 and 025c)
- Tier: premium (the AI program); the starter routine of spec 010 stays free and unchanged

## Problem / user story

As a user who trains at the gym, I want a program built for my goal, my focus, my days and minutes, my
equipment, my experience, my sport and my work, and that takes an injury into account, so that I train
with a plan that fits my real week instead of a generic template.

As the team, we want the AI to choose and `@pt/core` to compute and check (BLUEPRINT §4): exercises only
from the curated catalog, numbers inside safe bounds, a weekly volume that fits the person, nothing that
loads a painful area, and every claim grounded in `guidelines-v2` with its source.

## Decisions taken with the human (2026-12-21)

- **What is written when the user accepts: the routine and four weeks of plan.** The program is saved as
  the user's routine (spec 010; it replaces the current one, with "Deshacer") and its sessions are placed
  on the gym days of the typical week up to the end of the planner horizon (spec 013 AC1, at most four
  weeks), as one AI plan container (spec 028, kind `training`, origin `ai`) that "Quitar este plan" removes.
- **Injuries are screened, not refused.** The human's answer: "evaluate the injury to see whether it
  needs a physiotherapist; offer the AI program if it does not; if it does, ask whether the user will go
  to one, and propose something that takes the injury into account". How it is made safe is in the
  Assumptions below (to confirm): a fixed list of warning signs answered with taps and decided by `core`
  (never by the AI), exercises that load the painful area left out, and a short list of signs that stop
  the program.

## Assumptions (to confirm in the review)

### Access and inputs

- **Premium only, through the job of spec 028** (`workout_program`): `beta_premium` 1 a day, `beta_lab` 5 a
  day (028's caps, confirmed here); `beta` keeps the starter routine and sees no AI entry point (no
  "preview" in the beta: the plan row says "free keeps the starter routine").
- **Touch first (ADR 004).** The form reuses the wizard's answers (spec 010 AC14) and the profile; the only
  text is an optional preference (≤ 200 characters, "quiero mejorar en dominadas", "no me gusta la
  prensa"), screened for safety terms as in spec 025 part (c) (the assistant's fixed reply, no job).
- **The days and minutes are the user's.** The program never adds a gym day and never lengthens a
  session: it fills every gym day of the typical week (the strength activities of spec 010, max 6
  sessions placed per week; a 7th day gets no session) with the activity's start time and minutes. For a
  strength activity without days ("3 veces por semana"), the AI proposes the weekdays and `core` checks
  them; Mi semana is not changed (the planner lets the user move a session, spec 013 AC12).
- **A static program.** Sessions, exercises, sets, rep ranges and rest; no week-to-week progression,
  deload or periodisation (adaptive training, spec 031, adjusts it weekly). The rotation of spec 010 keeps
  working on days without a planned session.

### Injuries (the human's decision, made safe)

- **Only when the profile declares an injury** (the free text of spec 001, flag `injury`). The text is never
  sent to the AI: it sees only the areas left out.
- **The screen, one step of the form**, prefilled with the last answers:
  1. "¿Te sigue molestando?" — "No, ya está bien" skips the rest for this program and offers "Quitar la
     lesión de mi perfil" (profile form of spec 001).
  2. "¿Dónde?" — chips, one or more: cuello, hombro, codo, muñeca o mano, zona lumbar, cadera, rodilla,
     tobillo o pie.
  3. Warning signs, yes or no each: "¿Te duele en reposo o por la noche?"; "¿Notas hormigueo,
     adormecimiento o pérdida de fuerza?"; "¿Está hinchado?"; "¿Empezó con un golpe, una caída o un
     tirón en las últimas 6 semanas?"; "¿Va a más, o dura más de 6 semanas sin mejorar?"; "¿Un
     profesional sanitario te ha dicho que no entrenes esa zona?".
- **`injuryScreen` in `@pt/core` decides, from the taps only** (no AI, no diagnosis):
  - **`clear`** (no warning sign): the program leaves out every exercise that loads the chosen areas.
  - **`see_professional`** (any warning sign): the screen says a physiotherapist or a doctor should see
    it, naming the sign ("Por lo que nos cuentas (dolor en reposo), conviene que te vea un
    fisioterapeuta o un médico"), and asks "¿Vas a ir?". Either answer can then get a **conservative**
    program that leaves the areas out (beginner volume, at least 8 reps, at most 3 sets an exercise), with
    a line on the preview and on the routine: "Programa sin rodilla. No sustituye a un fisioterapeuta: si
    algo te duele, para." "Sí, iré" adds "Cuando te vea, tu fisio puede adaptarlo; si os vinculáis, puede
    proponerte una rutina en la app" (spec 022). Both answers get the same program, so nobody gains by
    answering "No" (the human asked to ask; the answer changes the copy and is kept with the job).
  - **`stop`**: tingling, numbness or loss of strength in the neck or the lower back, or the areas leave
    fewer than 12 allowed exercises. No program: "Con estas señales no podemos proponerte un entreno
    seguro. Consulta a un profesional sanitario." The starter routine and the rest of the app work as
    before.
- **Which exercises load an area is curated data**: a new `load_areas` column in the exercise catalog
  (`exercises.csv`, all 192 rows), written by us and marked provisional for the professional review. A
  test fails if a catalog row has no value (an empty list must be written as `-`).
- **`g-injury-02` changes** (an `app_rules` passage of `guidelines-v2`, 030 is its only user): "The app
  does not diagnose injuries or give rehabilitation plans. With a painful area it leaves out the
  exercises that load it, and with warning signs it recommends a professional." 033 reads the new text.

### The AI and `core`

- **Opus 5.5** (effort decided by the eval), as an AI job (ADR 009). The prompt holds the minimal slice
  and the allowed exercises as a compact list (key, English name, muscles, equipment, tracking), already
  filtered by equipment access and the areas, as spec 025 D31 did with dishes. The model reads
  `guidelines-v2` through `get_guideline` (spec 029: the user's safety flags are passed by the caller) and
  cites passage ids in its summary.
- **The model answers** (a non-strict `answer` tool, as spec 021 D33): sessions (name, exercises by key
  with sets, rep range or time, rest), the weekday of each placed session, a reason per session (≤ 140
  characters) and a summary (≤ 300 characters) with the cited ids.
- **`core` checks and repairs** (`workoutProgramFromAi`, test-first), in this order: unknown or
  not-allowed keys and tracking mismatches are dropped; targets are clamped to `PROGRAM_AI_BOUNDS`; each
  session is trimmed to its minutes with the time model of spec 010 (45 s of work or the exercise's time,
  plus rest, 5 min of warm-up); the weekly hard sets per muscle (primary 1, secondary 0.5) are cut to the
  cap from the last exercises; the schedule is checked (AC9). A session left with fewer than 3 exercises,
  or more than a third of the picks dropped, makes the answer invalid. Reasons and the summary are screened
  with spec 025 D38's lists; numbers in the summary must be in the cited passages (spec 029 AC10); a
  failed reason or summary is dropped, not the program.
- **Bounds (provisional, for the professional review)**, `PROGRAM_AI_BOUNDS` in `@pt/contracts`:
  - Reps 4–20 (time exercises 15–120 s); compound lifts at least 6 for beginners, `teen_limited`,
    `medical_condition` and the conservative mode (which also takes at least 8 for every exercise).
  - Sets 1–5 an exercise (beginners, `teen_limited` and conservative: 1–3); rest 30–300 s; 3–10 exercises a
    session.
  - Weekly hard sets per muscle group: beginner 10, intermediate 16, advanced 20; `teen_limited`,
    `medical_condition`, `high_training_load`, age 65+ and the conservative mode take the beginner cap.
  - Distinct sessions ≤ gym days and ≤ 6; `teen_limited` ≤ 4; sport performance ≤ 3 (spec 010 AC15).
- **The slice the model sees** (the job's snapshot, spec 028): locale; goal; focus; experience;
  equipment access; age band (16–17, 18–39, 40–64, 65+); the gym days (weekday, start time, minutes) or
  their count and minutes; the other activities with their days, match days, minutes and intensity; the
  work pattern and blocks; the areas left out and whether the mode is conservative; the user's 10 most
  logged catalog exercises of the last 8 weeks (catalog names only); the preference. Never the name,
  email, birth date, weight, height, the injury text or the warning answers.
- **Fallback (as spec 025 AC12):** any failure gives the starter routine of spec 010 for the same answers,
  with the areas' exercises left out (a session left with fewer than 3 exercises means no fallback: the
  failure message only), placed the same way, with a line saying so.
- **Consent:** the AI program sends a summary of the training profile and the week to the AI provider
  (kept 30 days with the job), and the app stores the injury areas: `CONSENT_VERSION` → `2026-12-v19`.

## Acceptance criteria

### Entry and form

- **AC1** — Given an entitled user (`workout_program` cap > 0) with a strength activity, then the
  Training tab's routine card offers "Crear programa con IA" (next to "Crea tu rutina", and in "Mi rutina"
  as "Cambiar con IA"); given the `beta` plan, then nothing changes from spec 010; given no strength
  activity, then the card links to "Mi semana" as spec 010 AC13. _(premium)_
- **AC2** — Given the form, then it shows the focus, experience and equipment (chips, prefilled; experience
  and equipment are asked if missing and stored as the wizard does), the gym days and minutes from the
  typical week with "Cambiar" (Mi semana), the injury screen when the profile declares one (AC5), the
  optional preference with its count, "Hoy te quedan N programas con IA" and "Crear con IA". _(premium)_
- **AC3** — Given a preference with a safety term (spec 015's lists), then no job starts and the
  assistant's fixed reply shows (spec 025 part c); given no cap left today (cached entitlements), then the
  form says so and offers the starter routine wizard, with no call. Offline, "Crear con IA" says it needs
  a connection. _(premium)_
- **AC4** — Given `pregnancy`, then no AI program is offered and the starter rule of spec 010 shows; given
  `ed_soft_stop`, then no AI program is offered: "Los programas con IA no están disponibles ahora. Si
  quieres un plan, un entrenador o un profesional sanitario puede hacerlo contigo." The API answers 403
  `programs_unavailable` to both, before the cap. _(premium)_

### Injury screen

- **AC5** — Given the `injury` flag, then the form asks the screen of the Assumptions (still bothering,
  areas, warning signs), prefilled with the last answers; the areas are stored on the training profile.
  _(premium)_
- **AC6** — Given the answers, then `injuryScreen` returns `clear`, `see_professional` or `stop` as in the
  Assumptions: `clear` builds a program without the exercises that load the areas; `see_professional`
  names the sign, asks "¿Vas a ir?" and builds the conservative program with its lines; `stop` shows its
  message and no "Crear con IA". The API runs the same check and answers 400 `injury_screen_required`
  without answers and 403 `programs_unavailable` for `stop`. "Ya no me molesta" builds the program
  without the injury and offers "Quitar la lesión de mi perfil". _(premium)_
- **AC7** — Given any program for a user with areas left out, then no exercise of the program (AI or
  fallback, before or after the user's edits in the preview) loads them, except one the user adds by hand
  in the editor, which shows "Carga tu rodilla" beside it. _(premium)_

### The program

- **AC8** — Given "Crear con IA", then `POST /me/workout-programs/ai` starts a `workout_program` job (202,
  spec 028), the wait in steps shows the job's real step with "Cancelar" and "Seguir en Hoy", and Today's
  AI job card (spec 025 part c) shows "Preparando tu programa con IA", then "Tu programa con IA está listo"
  or the failure. _(premium)_
- **AC9** — Given the model's answer, then `workoutProgramFromAi` applies the checks of the Assumptions and
  the schedule's: one session per gym day; for days the AI chose, distinct weekdays, as many as the
  activity's sessions per week, never on a match day; the session the day before a match has no exercise
  whose primary muscles are quads, hamstrings or glutes when an order of the sessions avoids it (core
  reorders), otherwise the planner's notice of spec 013 AC13 stays. _(premium)_
- **AC10** — Given a valid result, then the preview shows the schedule ("Lun · Torso A · 18:30"), the
  summary with its sources ("Fuente: una revisión de estudios, Schoenfeld 2017"), a reason per session,
  "Orientativo", the injury and medical lines that apply, and the routine in the editor of spec 010 in
  proposal mode (spec 022 D49): the user can rename, add, remove, reorder and change sets, reps and rest
  before saving. Nothing is written before "Guardar programa". _(premium)_
- **AC11** — Given "Guardar programa", then, after the confirmation of a routine being replaced ("Tu
  rutina actual se borrará. Se planificarán 12 sesiones hasta el 18 ene."), one queued write stores the
  routine (origin `ai`, the job id) and the plan container (`training`, `ai`, today to the end of the
  horizon) with a planned gym session per scheduled day that has no other planned gym session (a
  session of the deleted routine is replaced, spec 013 AC11), with the activity's time and minutes. The
  job is marked seen. _(premium)_
- **AC12** — Given "Deshacer" (10 s) after saving, then the new routine and the container's items are
  removed and the previous routine and the planned sessions it replaced come back as they were. Given
  "Quitar este plan" later on a planned session of the container (spec 028 AC16, worded for training:
  "Se quitarán 9 sesiones pendientes del plan con IA…"), then the pending sessions from today on are
  removed and the routine stays. _(premium)_
- **AC13** — Given any failure of the job (spec 028 AC6, a cancel excluded) or an invalid answer, then
  the preview shows the fallback of the Assumptions with "No hemos podido crear el programa con IA: esta
  es tu rutina de inicio", or only the failure message when there is no fallback. _(premium)_

### Eval and privacy

- **AC14** — Given the eval (`apps/api/evals/workout-program.ts`, 40 profiles in `workout-program/
fixtures.ts`, 32 es and 8 en, reviewed by the professional; run only with the human's OK, `--check`
  free), then: ≥ 95 % valid answers; 0 hard-rule violations after `core` (catalog, equipment, areas,
  bounds, volume caps, declared days, match days); ≤ 10 % of picks dropped; an Opus 5.5 judge scores fit
  (goal, focus, experience, sport) and balance (muscle groups, order, sensible splits) ≥ 4 of 5 on
  average; 0 summary numbers outside the cited passages; cost ≤ 0.15 USD a program; p90 under 120 s.
  The profiles cover each focus, experience and equipment, 1 to 6 days, days chosen by the AI, a sport
  with a match, shifts and fixed hours, `teen_limited`, `medical_condition`, 65+, `clear` and
  conservative injuries in four areas, and preferences. _(premium)_
- **AC15** — Given the job, then its snapshot holds only the slice of the Assumptions (a test checks the
  keys and that no free text but the preference is in it). Given the export, then it includes the
  training profile's areas and the jobs (spec 028); given the account deletion, then they are deleted.
  `CONSENT_VERSION` is `2026-12-v19` and existing users are asked again. _(all)_

## Data changes

| Table             | Column         | Type                                                                            | Notes                                 |
| ----------------- | -------------- | ------------------------------------------------------------------------------- | ------------------------------------- |
| (enum)            | body_area      | new enum (neck, shoulder, elbow, wrist_hand, lower_back, hip, knee, ankle_foot) |                                       |
| (enum)            | program_origin | + `ai`                                                                          | spec 010 left it for E7               |
| exercises         | load_areas     | `body_area`[] not null default '{}'                                             | curated in `exercises.csv` (importer) |
| training_profiles | injury_areas   | `body_area`[] not null default '{}'                                             | prefill of the screen (AC5)           |
| workout_programs  | ai_job_id      | uuid null → ai_jobs, on delete set null                                         | set by the API only for its own job   |

- One additive migration (`0028`); existing rows: no areas, `ai_job_id` null. The warning answers are
  stored only in the job's input (30 days, spec 028).
- RLS: no new table; the existing policies cover the columns (owner reads; writes through apps/api;
  catalog exercises readable by every signed-in user).
- `import:exercises` writes `load_areas` on dev and production.

## API contracts

- `@pt/contracts`:
  - `training.ts`: `BodyAreaSchema`; `ProgramOriginSchema` + `ai`; `ProgramSchema` gains `aiJobId`
    (null; the API stores it only for the user's own succeeded `workout_program` job, else null and
    origin `user`); `ExerciseSchema` gains `loadAreas`; `TrainingProfileUpdateSchema` gains
    `injuryAreas`.
  - `workout-program-ai.ts`: `PROGRAM_AI_BOUNDS`, `InjuryScreenAnswersSchema`, `InjuryScreenResultSchema`
    (`clear` · `see_professional` · `stop` with the signs), `WorkoutProgramAiRequestSchema` (the form,
    screen answers, preference ≤ 200, `locale`, `localDate`, `clientRequestId`),
    `WorkoutProgramAiSliceSchema`, `WorkoutProgramAiOutputSchema` (loose), `WorkoutProgramAiResultSchema`
    (the request, the program draft, the schedule, reasons, summary with cited ids, dropped count,
    notices, `fallback`), `WorkoutProgramAiSafetyResponseSchema`.
  - Error codes: `programs_unavailable`, `injury_screen_required`. `CONSENT_VERSION` `2026-12-v19`.
- Routes (happy path + 401 + 403 tests):
  - `POST /me/workout-programs/ai` → 202 (job) / 200 (safety reply) / 400 (`validation_error`,
    `injury_screen_required`) / 401 / 403 (`not_entitled`, `programs_unavailable`, consent) / 409
    (`job_running`) / 429 (`ai_cap_reached`).
  - `PUT /me/program/{id}` accepts `aiJobId` (spec 010 route); `POST /me/plan/workouts` takes the
    `training` container (spec 028, already built).
  - `PUT /me/training-profile` accepts `injuryAreas`.
- `@pt/core` (test-first): `training/injury` (`injuryScreen`, `allowedExercises(catalog, equipment,
areas)`), `training/program-ai` (`workoutProgramAiSlice`, `workoutProgramFromAi`, `weeklyMuscleSets`,
  `capWeeklyVolume`, `scheduleProgram`, `fallbackProgram`), `plan` (`programPlacements(program, schedule,
week, plan, horizon)`); reasons screened with spec 025's lists.
- `@pt/ai`: `workout_program` feature (Opus 5.5), the prompt, the `answer` tool, `get_guideline` (spec 029)
  in the loop with the user's flags; each call recorded with the job id.
- `@pt/api-client`: `startWorkoutProgramAi`, `useStartWorkoutProgramAi`, `workoutProgramAiResultOf`, the
  save and undo as one queued `training` write; the mock runs `workout_program` jobs with a rule-based
  chooser (`pt.mock-workout-program.v1`: `{ stepMs, fail }`).

## UI

- Routes: `training/program-ai` (form with the injury step → wait → preview with the editor in proposal
  mode); the Training tab's `RoutineCard` entries; Today's AI job card generalised to both kinds.
- States: loading; the wait (steps, cancel, leave); preview; fallback; failure without fallback; `stop`;
  `programs_unavailable`; no cap left; offline; saved with "Deshacer".
- Mobile-first 360–430 px, light and dark; the eight area chips wrap in two rows at 360 px.
- i18n (es reference + en): `programAi.*` (form, injury screen, signs, results, wait, preview, lines,
  fallback, save, undo), `plan.origin.ai` reused, `plan.removePlan.*` for training containers, the
  updated `consent.points`.
- E2E (`apps/e2e/tests/workout-program-ai.spec.ts`, mock): create with a preference and see the schedule,
  the sources and a reason; edit one exercise and save; the routine and the planned sessions with "Del
  plan con IA"; "Deshacer" brings the old routine back; "Quitar este plan"; a knee injury `clear` with no
  knee exercise; a `see_professional` answer with the conservative lines; a `stop`; the fallback after a
  failed job; the `beta` plan without the entry.

## Safety & edge cases

- **Injuries:** `core` decides from fixed questions; the AI never reads the injury text, never diagnoses
  and never writes a rehabilitation plan; warning signs always recommend a professional; `stop` signs get
  no program. Every session start of a program with areas left out shows spec 009's line ("Si algo te
  duele, para y consulta a un profesional sanitario").
- **Pregnancy and `ed_soft_stop`:** no AI program (AC4); the starter routine keeps its rules.
- **Minors (16–17):** youth bounds (`PROGRAM_AI_BOUNDS`), `youth` passages, ≤ 4 distinct sessions, never more days
  than declared.
- **`medical_condition`:** beginner caps and "Revisa este programa con tu médico antes de empezar".
- **65+:** beginner caps unless the experience is advanced; the `aging` passages reach the model.
- **Never more training:** no extra days, no longer sessions, no two-a-days; a preference asking for them
  keeps the declared week and the preview says "El programa sigue los días y minutos de tu semana".
- **No numbers on weight or body** in reasons or summary (spec 025 D38 lists); no promise of results.
- **Timezones:** placements use the user's local dates with the day start of spec 010 AC6; the horizon is
  spec 013's.

## Out of scope

- Week-to-week progression, deloads, periodisation and the weekly adaptation (spec 031).
- The injury screen in the free starter routine; rehabilitation exercises; areas beyond the eight.
- A detailed equipment list (a pull-up bar, bands) beyond the three access levels: the preference can
  mention it, but the allowed list does not change.
- Cardio or conditioning sessions, and changes to the other activities of the week.
- Changing Mi semana from the program (the AI's days stay in the plan only).
- Several routines, regenerating one session, editing the program by chat (033).
- Notifications when the program is ready (034).

## Open questions

- For the professional reviewer: the warning signs and their tiers (`stop` list), the conservative mode,
  the `load_areas` of the 192 exercises, `PROGRAM_AI_BOUNDS` (reps, sets, rest, weekly caps per
  experience and flag), the day-before-match rule, the 40 eval profiles, the new `g-injury-02`.
- Legal: does an injury screen that recommends a professional, and leaves areas out, stay outside medical
  device software (EU MDR)? Assumed yes because it never diagnoses or treats; to check with the lawyer of
  spec 022.
- Caps: 1 a day on `beta_premium`, 5 on `beta_lab` (programs are rare; a lower weekly cap may suit later).

## Progress

- [x] contracts · [x] db · [x] core · [x] ai · [x] api · [x] client · [x] ui · [x] e2e · [x] eval
- Migration `0028` applied and `import:exercises` run on dev (2026-12-21).
- Decisions taken during implementation:
  - D1: the slice carries the other activities' labels ("fútbol"), screened with the safety lists: a
    sport's name changes the program. They are the only free text besides the preference.
  - D2: the catalog has no compound flag, so the cautious minimum of 6 reps
    (`PROGRAM_AI_BOUNDS.repsMinCautious`) holds for every exercise, a stricter reading.
  - D3: every 65+ profile takes the beginner weekly cap, advanced too (the Assumptions' rule; the
    Safety line "unless advanced" left for the professional review).
  - D4: the slice gives each declared gym day its minutes, the count of days the model chooses
    (`chooseDays`, `chooseMinutes`) and the bounds `core` clamps to (`limits`), so the model can
    keep to them without seeing a flag. Each session is trimmed to the shortest of its days.
  - D5: reasons, the summary and names use a training list of D38's categories ("peso muerto", "peso
    corporal", "abdominales" and "full body" pass; injuries, pain, prevention and promises do not).
    Numbers go as digits only: a number word drops the text, so `core` can check every number.
  - D6: a weekly muscle over the cap loses one set at a time from the last exercise that works it,
    down to one set; still over, the answer is invalid. The fallback keeps the starter routine's
    numbers when the cap cannot be met.
  - D7: saving the fallback places its sessions in a `training` container of origin `menu` (a plan of
    the app), not `ai`; a day whose session was removed in the editor gets none.
  - D8: the preview gives the routine and its sessions new ids (the schedule and reasons follow), so a
    result saved, undone and saved again never reuses a session id. The fallback is saved as origin
    `template` without a template key.
  - D9: "Guardar programa" sends, in the `training` queue, the delete of the current routine, the new
    routine and the planned sessions; "Deshacer" sends the delete of the new routine, the previous one
    again (a newer write brings its tombstone back) and the planner's undo. "Quitar este plan" removes
    the container's sessions from today on that no workout does (`removeTrainingContainerChanges`).
  - The mock's 40 exercises carry the load areas of `exercises.csv`; the mock database key is
    `pt.mock-db.v21`.
  - D10: "Quitar la lesión de mi perfil" opens Ajustes > Perfil, where the injury field is cleared and
    the targets are worked out again, rather than changing the profile from the form.
  - D11: a planned session of a starter routine saved in place of an AI program (origin `menu`) says
    "De tu rutina de inicio", not "Del menú propuesto"; its "Quitar este plan" names the "plan de tu
    rutina de inicio".
  - D12: when the week has no fixed gym days, the form says "3 días que elegirá la IA" (without "Y …
    más"), and the fallback's chosen days say "Hemos elegido algunos días".
  - D13: a container whose sessions were all replaced by a newer program stays stored but is never
    shown (the planner reaches a container through its sessions), as with menus.
  - UI on web (mock, 390 px light and dark, 1280 px): the form, the injury screen (clear, conservative
    with "¿Vas a ir?", nerve stop), the wait and "Seguir en Hoy", Today's card (running, ready),
    `?job=`, the preview with sources and "Carga tu rodilla", the fallback, the replace confirmation,
    "Deshacer", "Quitar este plan" and no programs left today.
  - E2E `workout-program-ai.spec.ts` (7 tests on the mock): the knee left out with the preview, the
    save with its 12 sessions and "Deshacer"; replacing a routine; the nerve stop and the conservative
    program; the starter routine in place of the AI one; Today's card and "Quitar este plan"; none on
    `beta`; a safety term ending AI programs.
  - Eval written on 2026-12-22 (`apps/api/evals/workout-program.ts`, 40 profiles, an Opus 5.5 judge for
    fit and balance, a checker with the spec's numbers apart from `PROGRAM_AI_BOUNDS`); `--check` passes.
  - D14 (the human, 2026-12-22): the starter routine of spec 010 gave bodyweight users "Remo invertido"
    and "Zancadas caminando", both with equipment `other` in the catalog, so the program's filter dropped
    them and an intermediate with three or more days had no fallback. Now the lunge is a bodyweight squat
    and the row is "Dominadas"; beginners keep the inverted row (few can do sets of pull-ups), which their
    fallback drops and still has four exercises. It changes the free routine too. For the professional
    review: the pull-up's rep range.
  - Two of the 40 eval profiles (a sore shoulder) have no fallback: AC13 shows only the failure message.
  - **The eval passed on 2026-12-22** (AC14; Claude Opus 5.5, effort medium): 40 of 40 valid answers, 0
    hard-rule violations, 0 of 699 picks dropped, judge fit 4.83 and balance 4.25, 0 summary numbers
    outside the passages, 0.148 USD a program (gate 0.15, cache reads counted at the full input price),
    p90 45 s. It cost 5.94 USD plus 1.58 USD for the judge. Before it, a try on two profiles showed number
    words dropping both summaries: the prompt now gives examples, and keeps pull-ups and dips from
    beginners who did not ask for them.
  - D15: the number-word check dropped true texts ("a mitad de semana", the English "once a week"): fixed in
    `core` after the eval, with tests; the prompt did not change, so the eval was not run again.
  - Left from the eval, without a gate: 11 of 40 summaries were not shown. Besides D15, some have a true
    number `core` does not know (how many days a week a session comes back), and some a word of the food
    notes' restriction list ("menos", "reduce", "limits", "lighter") that is harmless about training. The
    judge found a text not all true in 12 programs: growth findings that read as a promise, "each muscle
    twice a week" when a small one is not, an order or a favourite the person never said, and a doctor or
    professional line (that one comes from the passages' cautions, spec 029 AC6, and the rubric is wrong to
    mark it). Balance: more pushing than pulling in several programs. A prompt fix needs another paid run.
- Left for the human: the phone check, a read of the copy and of the eval report, `0028`,
  `import:exercises` and the consent `2026-12-v19` on production, the professional review and the legal
  check (Open questions).
