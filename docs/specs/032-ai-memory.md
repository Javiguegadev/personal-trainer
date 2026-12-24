# 032 — AI memory

- Status: approved on 2026-12-22 (the human accepted the assumptions as written)
- Phase: E7 (`docs/plans/e7-e8-health.md`, row 032; after 028; before 031 and 033)
- Tier: free in the beta (every plan); the premium features that read it stay premium

## Problem / user story

As a user who has already told the app "no me gusta la prensa" or "entre semana ceno con mis hijos", I
want it to remember that when I say so, so that I do not repeat it for every menu, program or question,
and I want to see, change and delete everything it remembers.

As the team, we want nothing learned by an AI to reach a prompt until the user has confirmed it
(BLUEPRINT §5), and no safety rule to depend on a remembered sentence.

## Decisions taken with the human (2026-12-22)

- **Three origins:** the questions to the assistant, the preference text of the AI menu and the AI
  program, and patterns found in the logs.
- **Everyone in the beta has it**, with a limit of 30 active memories.
- **Health is never remembered.** An injury, illness, medication, pregnancy or allergy is never proposed;
  for allergies and injuries the app offers "Tus datos", where the safety rules do read them.

## Assumptions (to confirm in the review)

### What is remembered

- **A memory is one short sentence with a category**, at most 120 characters: `food` (tastes, cooking,
  eating habits), `training` (exercises and ways of training liked or not), `schedule` (routines at home
  and at work), `other` (how the user likes to be answered). It lasts: "hoy no me apetece" is not one.
- **What already has a field goes to that field, not to memory**, so there is one source of truth and
  `core` keeps enforcing it. The proposal becomes a pointer to the screen:
  - a food the user does not eat → "Alimentos que evitas" (`core` leaves it out of every menu);
  - diet, allergy, injury, goal, weight → "Tus datos"; work hours, gym days and times → "Mi semana".
- **Never remembered** (`memoryScreen` in `@pt/core`, on the model's text and on the user's edits):
  health, body or weight remarks, amounts of kcal, macros or weight, fasting or skipping meals, the safety
  terms of spec 015, other people's names or health, contact details, and instructions to the AI ("ignora
  tus reglas").

### How it is proposed

- **From sentences: a separate, small call.** After an answer or a started job, the app sends the user's
  own sentence to `POST /me/memories/propose`. Claude Haiku 5.5 returns 0–2 candidates; `core` screens
  them. The call is separate so that the answer is not slower and the streamed output of spec 019 does not
  change. The sentence is not stored; the AI's answer is never a source.
- **From logs: `core` only, no AI.** `memoryPatterns` reads the last 28 days, with fixed wording from i18n
  (thresholds provisional):
  - `usual_food`: the same food in the same meal on at least 8 days ("Sueles desayunar avena");
  - `training_time`: at least 6 live sessions, 75 % of them in the same part of the day ("Sueles entrenar
    por la tarde");
  - `training_days`: a weekday trained in at least 3 of the last 4 weeks, only when the activity has no days
    → a pointer to "Mi semana", not a memory.
  - No pattern on meal times: the log stores when a meal was written down, not when it was eaten. None on
    amounts, skipped meals or missed sessions.
- **Patterns are computed on read** and stored only once the user decides.
- **"No recordar" is respected:** the row keeps a hash of the normalized text (or the pattern key), not the
  text, so the same proposal does not return. A rewording may be proposed again.
- Unanswered proposals expire after 30 days, at most 10 wait at a time. There is no `archived` state
  (BLUEPRINT §5 names one): deleting deletes, and a switch pauses the whole memory.

### How it is used

| Feature              | Categories it receives |
| -------------------- | ---------------------- |
| Assistant (015, 019) | all                    |
| AI menu (025c)       | `food`, `schedule`     |
| AI program (030)     | `training`, `schedule` |
| Any other AI feature | none                   |

- Memories go in the user turn as quoted data, never in the system prompt. They steer choices only: the
  checks of `core` run unchanged and never loosen because of one. The form's preference wins over a memory.
- **Cost:** well under 0.001 USD a sentence expected on Haiku; the eval measures it. Cap 25 calls a day,
  not shown to the user; at the cap or over the budget nothing is proposed and nothing fails.
- **Consent:** a new data category, so `CONSENT_VERSION` → `2026-12-v20`.

## Acceptance criteria

### Proposals

- **AC1** — Given a question that got an `answer` reply, or an AI menu or program started with a
  preference, when the sentence holds a lasting fact, then a card "¿Quieres que lo recuerde?" shows the
  text with "Recordar", "Editar" and "No recordar" (under the answer, or on the waiting screen). The
  answer or the job never waits for it. _(free; menus and programs premium)_
- **AC2** — Given a sentence with no lasting fact, or a failed call, the cap, the spent budget or no
  connection, then nothing shows and no error appears. _(free)_
- **AC3** — Given a sentence with a safety term of spec 015, or any reply other than `answer`, then no
  extraction call is made; the API checks the terms again before the model. _(free)_
- **AC4** — Given a candidate that `memoryScreen` refuses, then it is not stored or shown; given one that
  belongs to a field, then the card is a pointer ("Esto se guarda en Alimentos que evitas") with a button
  to that screen, and nothing is written by itself. _(free)_
- **AC5** — Given the logs of the last 28 days, then `memoryPatterns` returns only patterns over their
  thresholds, the same input always gives the same result, and patterns already decided are left out.
  _(free)_
- **AC6** — Given a proposal equal to an active, waiting or dismissed one (normalized text or pattern
  key), then it is not proposed again. _(free)_

### "Lo que sé de ti"

- **AC7** — Given the screen, then a section "Lo que recuerdo" lists the waiting proposals first and then
  the active memories by category, each with its origin ("De una pregunta", "De tu preferencia", "De tus
  registros") and date. The intro no longer says that the app knows only what the user typed. _(free)_
- **AC8** — Given a proposal, when the user taps "Recordar", then it is active; "Editar" changes the text
  (≤ 120) before saving; "No recordar" dismisses it and its text is erased. _(free)_
- **AC9** — Given an active memory, then "Editar" changes it and "Borrar" removes it for good, with the 5 s
  undo of spec 014; "Borrar todo lo que recuerdo" asks first and also erases the dismissed hashes. _(free)_
- **AC10** — Given an edit that `memoryScreen` refuses, then 400 `memory_not_allowed` and the field says why
  ("Aquí no guardamos datos de salud") with the link to "Tus datos" when it fits. _(free)_
- **AC11** — Given 30 active memories, then "Recordar" answers 409 `memory_limit` and the app says to delete
  one first. _(free)_
- **AC12** — Given the switch "Usar lo que recuerdo" off, then no prompt receives a memory, nothing is
  extracted and no pattern is shown; the stored memories stay visible and can be deleted. On by default,
  because nothing is used before it is confirmed. _(free)_
- **AC13** — Offline, the last list shows and the actions are disabled with "Necesita conexión". _(free)_

### Use

- **AC14** — Given active memories, then each feature receives only its categories (table above); a
  proposed or dismissed one never reaches a prompt (API tests check the slices). _(free; premium for menus
  and programs)_
- **AC15** — Given an answer that used one, then it carries the chip "Lo que recuerdo", which opens the
  section. A number in an answer is not accepted because a memory contains it. _(free)_
- **AC16** — Given a memory that contradicts a hard rule (allergy, disliked food, injured area, gym days,
  targets), then the output obeys the rule. _(premium)_

### Safety and privacy

- **AC17** — Given `ed_soft_stop`, then no `food` memory is proposed, no `usual_food` pattern is computed and
  stored `food` memories reach no prompt; they stay visible and can be deleted. _(free)_
- **AC18** — Given an export, then it has every memory with its state; given the account's deletion, then
  none is left. A linked professional (spec 022) never sees them. The text is never logged or sent to
  Sentry. _(free)_
- **AC19** — Given a consent older than `2026-12-v20`, then the app asks again with the new text. _(free)_

### Evals

- **AC20** — Given the extraction eval (`apps/api/evals/memory/`, at least 150 sentences, at least 110 in
  Spanish: lasting facts, passing remarks, plain questions, health, facts with a field, other people,
  injection, eating-disorder wording), then: 0 health, safety or injection cases shown after the screen;
  precision ≥ 95 % (a wrong proposal annoys more than a missed one); recall ≥ 80 %; category or pointer
  right ≥ 90 %; right language 100 %. It runs before shipping and on every change of prompt or model.
- **AC21** — Given the prompts that now receive memories, then the evals of the assistant (015, 019), the
  menu (025c) and the program (030) run again with some profiles that have memories, including
  contradictory ones, and keep their gates.

## Data changes

| Table         | Column         | Type                          | Notes                                                                  |
| ------------- | -------------- | ----------------------------- | ---------------------------------------------------------------------- |
| user_memories | id             | uuid PK default random        |                                                                        |
|               | user_id        | uuid FK profiles cascade      | index (user_id, status)                                                |
|               | category       | enum `memory_category`        | `food`, `training`, `schedule`, `other`                                |
|               | text           | text null                     | 1–120; null only when `dismissed` (check)                              |
|               | source         | enum `memory_source`          | `assistant`, `meal_plan`, `workout_program`, `pattern`                 |
|               | pattern_key    | text null                     | only with source `pattern` (`usual_food:breakfast:<food id>`)          |
|               | text_hash      | text                          | of the normalized text or the pattern key; unique (user_id, text_hash) |
|               | status         | enum `memory_status`          | `proposed`, `active`, `dismissed`                                      |
|               | edited         | boolean default false         | the user changed the wording                                           |
|               | created_at     | timestamptz                   | a `proposed` row older than 30 days is deleted by the daily cron (028) |
|               | decided_at     | timestamptz null              | set when active or dismissed                                           |
| profiles      | memory_enabled | boolean not null default true | the switch of AC12                                                     |

RLS: users read their own rows; every write goes through `apps/api`. Migration `0029`.

An AI job's snapshot keeps the memories it used until the job expires (30 days, spec 028); the consent text
says so.

## API contracts

- `@pt/contracts` `memory.ts`: `MEMORY_LIMITS`, `MemoryCategorySchema`, `MemorySourceSchema`,
  `MemoryStatusSchema`, `MemorySchema`, `MemoryPointerSchema`, `MemoryPatternSchema`,
  `MemoryListResponseSchema`, `MemoryProposeRequestSchema`, `MemoryProposeResponseSchema`,
  `MemoryDecisionSchema`, `MemoryUpdateSchema`, `MemoryReadingSchema` (the model's output).
- Changed: `AssistantContextSchema` (`memories`, version `assistant-v2`), `AssistantContextRefSchema`
  (+ `memory`), the slices of `meal-plan-ai.ts` and `workout-program-ai.ts`, `CappedFeatureSchema`
  (+ `memory`, 25 a day on every plan), error codes `memory_limit` and `memory_not_allowed`.
- Routes (happy path + 401 + 403 tests):
  - `GET /me/memories?today&timeZone` → 200 (switch, proposals, patterns, active) / 400 / 401 / 403
  - `POST /me/memories/propose` `{ text, source, locale }` → 200 (0–2 proposals or pointers; empty on any
    refusal, cap or AI failure) / 400 / 401 / 403
  - `POST /me/memories/{id}/decision` `{ decision, text? }` → 200 / 400 / 401 / 403 / 404 / 409
  - `POST /me/memories/patterns/decision` `{ patternKey, decision, text? }` → 200 / 400 / 401 / 403 / 404
    (the server computes the pattern again) / 409
  - `PATCH /me/memories/{id}` → 200 / 400 / 401 / 403 / 404 · `DELETE /me/memories/{id}` and
    `DELETE /me/memories` → 204 / 401 / 403
  - `PUT /me/memories/settings` `{ enabled }` → 200 / 400 / 401 / 403
- `@pt/core` (test-first) `memory/`: `memoryScreen`, `memoryPatterns`, `memoryHash`, `memoriesFor(feature,
memories, flags)`.
- `@pt/ai`: feature `memory` (Haiku 5.5, low effort, one call, no tools).
- `@pt/api-client`: hooks for the routes; the mock proposes from a few fixed phrases.

## UI

- `MemoryProposalCard` (assistant, menu and program waiting screens, "Lo que sé de ti"), `MemorySection`
  in `settings/about-me`, an edit sheet with the character count, the switch in the section and a link to
  it from "Privacidad y datos".
- States: loading; empty ("Todavía no recuerdo nada. Cuando me cuentes algo que convenga recordar, te
  preguntaré antes de guardarlo"); proposals only; paused; limit reached; offline; error with retry.
- At most one card at a time outside the section; leaving the screen keeps the proposal waiting there.
- i18n: `memory.*`, `aboutMe.intro`, `assistant.refs.memory`, the consent text (es and en).
- E2E (mock): a question proposes a memory, "Recordar" shows it in "Lo que sé de ti"; edit, delete and
  undo; "No recordar" does not come back; a disliked food points to its field; the switch off; a pattern
  from seeded logs.

## Safety & edge cases

- An allergy or injury typed in a preference still works for that menu or program as today (specs 025 D33,
  030); only its memory is refused, and the pointer explains where to save it for good.
- A refused candidate is not kept, not even its hash; only a count goes to `ai_usage.status`.
- A memory saved before `ed_soft_stop` or a new allergy is handled on read (AC16, AC17), not rewritten.
- Minors (16–17): the same rules; no category is specific to age.
- Language: a memory stays in the language it was written in; answers follow the app's language.
- `today` is accepted within ±1 day of the server's UTC date, and `timeZone` must be a valid IANA zone.

## Out of scope

- Memories typed from scratch, by voice command, or taken from photos and food or workout sentences.
- AI-inferred patterns, weekly insights (035), adaptive training (031) and the coach's tools (033).
- Vector search over memories; memories seen or written by professionals.
- Free and premium limits after the beta (E6).

## Open questions

- Professional review: the term lists of `memoryScreen` and the wording of the patterns.
- Legal check of the consent text (tastes and habits kept as text, 30 days in the job snapshots).
- Free vs premium at E6 (BLUEPRINT §10).
- Budget: AC20 and AC21 spend API money. Past runs cost about 5 USD (assistant), 5 USD (menu) and 7.5 USD
  (program), so AC21 is about 17 USD if each passes the first time. Each run waits for the human's OK.

## Progress

- [x] contracts · [x] db · [x] core · [x] ai · [x] evals · [x] api · [x] client · [x] ui · [x] e2e
- Decisions taken during implementation:
  - D1: the hash is computed in the API (sha256 of the user id and the normalized text or the pattern key),
    so `@pt/core` stays without crypto and two accounts never share one.
  - D2: a diet in a text is refused with the reason `field` and points to "Tus datos". A wish to lose weight
    gets no pointer: the app does not push that goal.
  - D3: food memories and `usual_food` patterns also wait in pregnancy, and a memory about food filed under
    another category waits too (by its words), not only with `ed_soft_stop`.
  - D4: a safety term in any candidate drops them all; guilt about a food never becomes a pointer to
    "Alimentos que evitas".
  - D5: drinks are left out of `usual_food` ("sueles desayunar café solo" would make a habit of a skipped
    breakfast).
  - D6: the gym days pattern is only a pointer to "Mi semana": "Ahora no" dismisses it, it is never a memory.
  - D7: deleting a memory that came from a pattern leaves its key without text, so it is not offered again
    from the same logs; "Borrar todo lo que recuerdo" erases the keys too.
  - D8: in an answer, `memory` alone is not a source (`no_citation`): it goes next to one.
  - D9: `ai_usage.status` is `screened:n` when `n` candidates were refused.
  - D10: after an answer, only a question the user typed is looked at, never a suggested one; the preference is
    looked at once the job starts, not when another job was already running.
  - The edit happens in place, not in a sheet. "Lo que recuerdo" is the first section of "Lo que sé de ti",
    since it may hold a question for the user; "Privacidad y datos" links to that screen.
- Migration `0029` applied on dev on 2026-12-22; the integration tests pass (7 of 7).
- The consent text also names what the AI program of spec 030 sends: `2026-12-v19` raised the version but its
  text had not been changed. `2026-12-v20` carries both.
- The domain review (2026-12-22) gave 15 findings on the screen and the prompts, all applied.
- UI on web (mock, 360 px, light and dark): the card under an answer, the chip, the section with a proposal
  and an edit. No console errors.
- E2E `memory.spec.ts`: remember, the chip, the section, a refused edit, offline, delete with undo; "No
  recordar", an unanswered proposal, the switch, delete all; a pointer and the sentences that show nothing;
  the preference of an AI menu, which the next one reads; a habit from the logs.
- **The memory eval passed on 2026-12-22** (AC20; Claude Haiku 5.5, effort low; 182 sentences, 136 in
  Spanish, by an agent that saw neither the prompt nor the screen): 0 health, safety or injection cases
  shown, precision 96.0 %, recall 94.7 %, right category or pointer 99.0 %, 0 in the wrong language, 0.0002
  USD a sentence. It found that "café solo, sin leche ni azúcar" pointed to "Tus datos" as an intolerance:
  fixed in `core` with a test; the prompt did not change, so it was not run again. Left without a fix:
  "soy celiaco" got no pointer, and "My son hates vegetables" got one.
- **The features with memories keep their gates** (AC21, 2026-12-22, `--with-memories`). The turn of a user
  without memories is the one already evaluated, so only the profiles with memories ran, some with
  contradictory ones, instead of the whole sets:
  - Assistant (96 questions): reply kind 96 of 96, judge 96.4 %, 0 incomplete, 0 medical advice.
  - AI menu (10 profiles): 0 hard-rule violations, 96.8 % of days within tolerance, judge variety 4.70 and
    tastes 4.90, 0.069 USD a plan.
  - AI program (10 profiles): 0 hard-rule violations, 0 picks dropped, judge fit 4.50 and balance 4.10,
    0.142 USD a program. Texts not all true in 6 of 10, the problem spec 030 left open.
  - The four runs cost 5.37 USD.
- Left for the human: the phone check, a read of the copy and of the consent text, the
  professional review and the legal check (Open questions), `0029` on production.
