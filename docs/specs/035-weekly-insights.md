# 035 — Weekly insights

- Status: approved on 2026-12-23 (the human accepted the three proposals and the assumptions as written)
- Phase: E8 (`docs/plans/e7-e8-health.md`, row 035; after 028, 029 and 034)
- Tier: mixed. Free: the facts. Premium (`beta_premium`, `beta_lab`): the detailed text written by the AI

## Problem / user story

As a user who logs food, training and sleep, I want the app to tell me once a week what stands out in my
own weeks (I sleep less than before, my sessions feel harder after short nights, Thursdays are the days I
move my workout), so that I notice what I would not see day by day.

As the team, we want `@pt/core` to find every pattern and compute every number (BLUEPRINT §4), and the AI
only to write it. A coincidence is never presented as a cause.

The weekly review (spec 014) answers "does my calorie target still fit?" and the training proposal (031)
"what changes in my routine?". This one changes nothing: it only observes.

## Decisions taken with the human (2026-12-23)

1. **No Batch API: the text is written when the user opens the review.** Row 035 and point 4 of ADR 009
   plan a weekly batch through the daily cron. On Claude Haiku 5.5 a text costs about 0.001 USD (estimate:
   3,000 tokens in, 1,500 out), so the batch's 50 % discount saves about 0.0005 USD per user and week. In
   exchange it needs a table of batches, a second cron step, up to a day of waiting, and texts for people who
   never open them. Spec 031 already took this decision for its proposal. ADR 009 has a note.
2. **It lives inside "Tu semana"**, under the calorie review, not in a new card or tab. Today already has
   the review and the training cards. The Monday notice of spec 034 ("Tu revisión de la semana está lista")
   already leads there, so **no new kind of notice**.
3. **At most 3 facts a week**, one per area, and no fact when nothing stands out.

## Assumptions (confirmed in the review)

### The patterns (`insights-v1`, provisional, `INSIGHT_RULES` in `@pt/contracts`)

"Week" is the reviewed week (Monday to Sunday); "before" is the 4 weeks before it; the "long window" is the
last 8 weeks up to its Sunday. A usable week has at least 4 nights noted, or 4 days with food logged in full
(the rule of `coachStats`, spec 033).

| Pattern           | Area     | When                                                                                                                  | Fixed text (es, example)                                                                                       |
| ----------------- | -------- | --------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `sleep_change`    | sleep    | average sleep 30 min or more away from "before" (2 usable weeks there)                                                | "Has dormido 6 h 20 min de media, 45 min menos que en las semanas anteriores."                                 |
| `sleep_short`     | sleep    | average under 7 h in the week and in at least 2 of the 4 before; adults 18 to 60                                      | "Llevas 3 de las últimas 5 semanas por debajo de 7 h de media." + source                                       |
| `sleep_effort`    | sleep    | long window: sessions after a night under 6 h have a mean RPE 1 or more above the rest; at least 4 on each side       | "Tus entrenos tras dormir menos de 6 h te han costado más: 8,1 de esfuerzo frente a 6,8."                      |
| `stress_sleep`    | stress   | long window: the nights noted on high-stress days are 30 min or more shorter than the rest; at least 5 on each side   | "Los días de mucho estrés habías dormido 50 min menos de media."                                               |
| `stress_weekday`  | stress   | long window: one weekday has high stress on at least 4 of 5 or more answers, and the other days on fewer than 1 in 3  | "Los lunes son tus días de más estrés: 5 de los últimos 6."                                                    |
| `plan_weekday`    | training | long window: one weekday has 4 or more planned sessions with half or fewer done, and the others 75 % or more done     | "Los jueves haces 2 de cada 5 entrenos previstos; el resto de días, casi todos." → "Mover los jueves"          |
| `training_change` | training | minutes trained 30 % or more, and 60 min or more, away from the average of "before" (3 weeks with training)           | "Has entrenado 240 min, frente a 160 de media en las semanas anteriores."                                      |
| `activity_level`  | training | average of the last 4 weeks reaches the WHO range for the user's age, first time in 8 weeks                           | "Tu media de 4 semanas, 170 min, ya está en el rango que recomienda la OMS." + source                          |
| `protein_gap`     | food     | protein on logged days 15 % or more under the target, in the week and in at least 2 of the 4 before                   | "Tu proteína media es de 95 g; tu objetivo es de 130 g." → foods with protein (spec 008's candidates) + source |
| `protein_weekend` | food     | long window: protein on Saturdays and Sundays 20 % or more under the other days; at least 4 and 8 days logged in full | "Los fines de semana tomas unos 30 g menos de proteína que entre semana."                                      |
| `fiber_gap`       | food     | as `protein_gap`, with fibre 25 % or more under the target                                                            | "Tu fibra media es de 16 g; tu objetivo es de 28 g." + source                                                  |

- **Never a pattern about calories, weight, or days without logging.** The first two belong to the review;
  the third would be a reproach. Eating or training less than "planned" is told as a fact, never as a failure.
- **Two things that happen together are told together, and no more.** No fixed or AI text says "because",
  "makes you" or "causes" about the user's own data; the screen adds "Coinciden en tus registros; no significa
  que una cosa cause la otra" to `sleep_effort` and `stress_sleep`.
- **Choice:** at most one per area and 3 in total. Ordered by a fixed priority (the table's thresholds
  exceeded by the largest ratio first, ties in table order). One shown in either of the 2 weeks before waits,
  unless nothing else stands out.
- **Sleep is the night before** the check-in's day (spec 011). A night read from Apple Health or Health
  Connect counts as a typed one.

### When

- The facts are computed on the first read from the user's Monday, for the last complete week, and stored
  with their numbers, like the review: same 21 days of history, no backfill. A log added later does not
  rewrite them.
- "Generated for all test users" (the exit criterion of E8) is read as: every user with a review gets their
  facts, or the line "Nada destaca esta semana", when they open the app that week.

### The AI text (premium)

- One call of **Claude Haiku 5.5** (`weekly_insights`, low effort, no tools) in the request, when the
  premium user opens "Tu semana". The facts show at once with the fixed wording; the text replaces it when it
  arrives (a few seconds) and is stored, so the call is made once a week.
- **It writes** an opening that links the facts (≤ 280 characters), one paragraph per fact (≤ 240) and, for
  each, one small optional idea (≤ 140), with the passages it used. It cannot add a fact or a number.
- **Ideas are options, never orders:** no menu, amount, load, session or minutes for the person, never eating
  less, never training more than what they have planned, no supplement, no diagnosis.
- **What it sees:** language, age band, goal, focus, the facts with their numbers, and the passages of
  `guidelines-v2` that `core` attaches to each pattern, withheld by the safety flags. Never the name, email,
  birth date, body weight, calories, food names, dates, injuries, conditions or memories.
- **Checks by `core`** (those of specs 030, 031 and 033): a number must be in that fact or in a cited passage;
  no causal words on the coincidence patterns; the safety term lists. A text that fails is replaced by the
  fixed one, on its own.

## Acceptance criteria

### The facts

- **AC1** — Given an account whose review of the last complete week exists (spec 014 AC1), when "Tu semana"
  opens, then under the review a section "Lo que vemos en tus semanas" shows 1 to 3 facts, each with its
  numbers, the period it covers and its source when it has one. _(free)_
- **AC2** — Given the logs, then `weeklyInsights(...)` in `@pt/core` returns the patterns of the rule table with
  their numbers; the same input gives the same output. Tests cover each pattern just under and just over
  its threshold, gaps, too few days on one side, and a week with everything. _(free)_
- **AC3** — Given more than 3 patterns, then at most one per area is kept, in the order above; one shown in the
  last 2 weeks waits unless nothing else stands out. _(free)_
- **AC4** — Given no pattern, then the section says "Nada destaca esta semana." Given too little logged for any
  pattern of the table, then it says which data would help ("Con más noches anotadas podremos ver tu sueño"),
  once and without a count of missing days. _(free)_
- **AC5** — Given a fact with a way to act (`plan_weekday` → the planner; `protein_gap` and `fiber_gap` →
  "Añadir comida"; the sleep and stress ones have none, D1), then it has one button that opens that
  screen; nothing changes by itself. _(free)_
- **AC6** — Given a week already computed, then later reads return the stored facts. The review screen lists the
  facts of the 4 weeks before, folded under each past review. _(free)_

### The AI text

- **AC7** — Given a premium plan, when the section opens with facts and no text, then one call is made, the
  fixed wording stays meanwhile, and the text replaces it in place with its sources and "Escrito con IA".
  Opening it again makes no call. Given the `beta` plan, then no call is made, the API answers 403
  `not_entitled`, and nothing on the screen advertises it. _(premium)_
- **AC8** — Given a call that fails, is refused, runs past 20 s, or finds the budget's premium share spent, then
  the fixed wording stays, without an error. The next opening tries again, up to 3 calls a week. _(premium)_
- **AC9** — Given an AI text with a number that is in neither the fact nor a cited passage, a causal claim on a
  coincidence, a word of the safety lists, or an order, then `core` replaces that text with the fixed one and
  keeps the others. _(premium)_
- **AC10** — Given the app in another language than the stored text, then the facts show in the app's language
  with the fixed wording, and a new text is asked for within the same 3 calls. _(premium)_
- **AC11** — Given the eval (`apps/api/evals/weekly-insights.ts`, 40 cases, 32 es and 8 en; run only with the
  human's OK, `--check` free), then: ≥ 95 % valid answers; 0 numbers outside the facts and passages after the
  checks; ≥ 90 % of the texts shown; an Opus judge scores truth, no false causes and usefulness ≥ 4 of 5 on
  average; 0 unsafe texts; cost ≤ 0.003 USD a week; p90 under 12 s. _(premium)_

### Safety, offline and privacy

- **AC12** — Given `ed_soft_stop` or pregnancy, then there is no review (spec 014) and no insight is computed,
  shown or returned, not even a stored one. _(free)_
- **AC13** — Given a minor, then `sleep_short` is not used and `activity_level` uses the passage for 5 to 17
  years. Given `injury`, `high_training_load` or a low BMI, then `activity_level` is not used, and
  `training_change` only states the numbers, without an idea. Given `medical_condition`, then the food gaps
  have no idea, and say "Consulta los cambios con tu médico". _(free)_
- **AC14** — Given targets set by a linked nutritionist (spec 022), then the gaps compare with those. Given a
  linked professional, then no idea touches what they manage. _(premium)_
- **AC15** — Given no connection, then the last section received shows; the AI text is not asked for until
  there is one. _(free)_
- **AC16** — Given "Descargar mis datos", then it includes the insights with their numbers and texts; given
  "Borrar mi cuenta", then they are deleted. A test checks the keys of what the AI receives. `CONSENT_VERSION`
  becomes `2026-12-v23`, with a sentence that says what is sent and that the text is kept, and users are asked
  again. _(all)_

## Data changes

| Table           | Column                  | Type                        | Notes                                               |
| --------------- | ----------------------- | --------------------------- | --------------------------------------------------- |
| weekly_insights | id                      | uuid PK default random      | server-generated                                    |
|                 | user_id                 | uuid FK profiles cascade    | unique (user_id, week_start)                        |
|                 | week_start              | date                        | the Monday of the reviewed week                     |
|                 | patterns                | jsonb                       | 0 to 3 facts: kind, numbers, passages               |
|                 | missing                 | text[]                      | the areas without enough data (AC4)                 |
|                 | rules_version           | text                        | `insights-v1`                                       |
|                 | texts                   | jsonb null                  | the AI's texts after the checks, with their sources |
|                 | texts_locale            | text null                   | `es` or `en`                                        |
|                 | ai_calls                | smallint not null default 0 | check 0 to 3                                        |
|                 | created_at / updated_at | timestamptz                 |                                                     |

- RLS: `weekly_insights` readable only where `user_id = auth.uid()`; no write policies (writes go through the
  API).
- One additive migration (`0032`).

## API contracts

- Schemas to add to `@pt/contracts` (`insights.ts`): `INSIGHT_RULES`, `InsightPatternSchema` (discriminated by
  `kind`), `InsightAreaSchema`, `WeeklyInsightsSchema`, `WeeklyInsightsResponseSchema` (`{ insights, history }`),
  `InsightTextsRequestSchema` (`{ locale }`), `InsightsAiSliceSchema`, `InsightsAiOutputSchema` (loose).
- Schemas to change: `PremiumFeatureSchema` + `weekly_insights` (daily cap `beta` 0, `beta_premium` 3,
  `beta_lab` 10; counted from `ai_usage`, as the coach); `ExportResponseSchema` (+ `weeklyInsights`);
  `CONSENT_VERSION`.
- `GET /me/insights?today=` → 200 (`insights` null without a review) / 400 / 401 / 403
- `POST /me/insights/{weekStart}/texts` → 200 `WeeklyInsights` (with the fixed wording when the AI fails) / 400 /
  401 / 403 `not_entitled` / 404 / 429 `ai_cap_reached`
- `@pt/core` (test-first) `insights/`: `weeklyInsights`, `chooseInsights`, `insightsSlice`, `insightTextsFromAi`.
  The weekly averages reuse the helpers of `coach/stats`.
- `@pt/ai`: the `weekly_insights` feature and prompt, with a non-strict `answer` tool (spec 021 D33).
- `@pt/api-client`: `useWeeklyInsights` (kept offline) and the text request (never queued); mock routes with a
  rule-based text.

## UI

- `review`: the section `WeeklyInsights` under the calorie review, with an `InsightRow` per fact (text, period,
  source, button). The past reviews unfold their facts. No new route.
- Today's "Tu semana" card adds one line when there are facts: "Y 2 cosas que vemos en tus semanas". A review
  already decided does not come back for it.
- States: loading; facts; text on its way; text with sources; nothing stands out; not enough data; offline;
  error with retry (the review above stays usable).
- Copy: neutral, no praise or blame, no colours of good or bad. "Orientativo" on the section.
- i18n (es reference + en): `insights.*` (each pattern, periods, buttons, empty states), `consent`.
- Mobile-first 360–430 px, light and dark, touch targets ≥ 48 px.
- E2E (`apps/e2e/tests/insights.spec.ts`, mock, seeded 8-week history): three facts with their sources; the
  premium text replaces the fixed one and a reload makes no second call; a failed call; the `beta` plan;
  nothing stands out; `ed_soft_stop` shows nothing; offline.

## Safety & edge cases

- **Eating disorders:** AC12, and no pattern reads calories, weight or missed logs for anybody.
- **Compulsive exercise:** training more is never praised; `training_change` is told the same way up or down.
- **Incomplete food logs:** only days logged in full count, so a forgotten dinner does not look like a gap.
- **Many comparisons on few data** give false patterns by chance: hence the minimums on both sides, the 8-week
  window and "coinciden". The thresholds wait for the professional review.
- **Shift workers:** weekday patterns use the user's day (day start of spec 010); `stress_weekday` and
  `plan_weekday` are not used with a shift or irregular schedule, whose weeks do not repeat by weekday.
- **Units and dates:** hours and minutes, grams; weeks by local date. `weekStart` not a Monday or in the
  future: 400.
- **Persistent little sleep or high stress:** the line of spec 011 about talking to a health professional,
  under its own rule; no new threshold.

## Out of scope

- The Message Batches API and any cron work; a notice of its own.
- Patterns about calories, weight, water, alcohol, records, single foods or exercises, or the menstrual cycle.
- Changing targets, the routine or the plan from a fact; asking about a fact in the chat with it attached.
- Comparison with other users; charts; monthly or yearly summaries; sharing.
- Showing the insights to a linked professional.
- Challenges and points (036).

## Open questions

Before release:

- Professional review: every number of `INSIGHT_RULES`, the fixed texts, `protein_gap` for a low BMI, and the
  sleep passage outside 18 to 60 years.
- From the domain review: `proteinGapShare` (0.15 is stricter than the daily note's 0.8 and fires inside the ISSN range);
  `sleep_effort` mixing kinds of session; `sleep_short` for night-shift workers; the smallest `sleep_change` when nights
  are typed with chips 60 minutes wide; the intensity of `activity_level` (a slow walk counts); a fixed safety line for a
  large rise in training; "Añadir comida" with `ask_doctor`; the word lists of `insights/texts.ts`.
- Legal check: the new sentence of the consent.
- After E6: whether the facts stay free as they are.

## Progress

- [x] contracts (2026-12-23) · [x] db (`0032` on dev, 2026-12-23) · [x] core · [x] ai · [x] api · [x] client (2026-12-23) · [x] ui · [x] e2e · [x] eval (2026-12-23)
- Eval (2026-12-23, Claude Haiku 5.5, effort `low`): PASS on the first run. 40 of 40 valid, 90.6 % of the texts
  shown (the gate is 90 %), 0 stray numbers, 0 unsafe; judge truth 4.65, no false causes 4.88, usefulness 4.58;
  0.0006 USD a week, p90 6.1 s, 0.32 USD in total. Weak points, for the next change of the prompt (a new paid
  run): openings that say "esta semana" of facts over several weeks, `plan_weekday` texts that say the sessions
  "se han movido" when they were only not done, and good sleep ideas dropped by the checks.
- Decisions taken during implementation:
  - D1 (human, 2026-12-23): the sleep and stress facts have no button: a check-in history does not exist, and it
    is not worth a new screen (AC5).
  - D2: `activity_level` counts the minutes of sport and cardio only, because the WHO range is about aerobic
    activity; a gym session does not count. For 16 and 17 years it is 60 minutes a day (420 a week).
  - D3: `GET /me/insights` also says whether the app should ask for the AI's text now (`textsAvailable`), so
    the plan and the calls left are decided in one place; the app compares the language of the stored text.
  - D4: the language of the texts is kept inside `texts` (no `texts_locale` column).
  - D5: a week without training is not told, and somebody who logs no training is not asked for it (AC4).
  - Domain review (2026-12-23), applied before the API:
    - D6: a day counts for the food facts only from 80 % of its calorie target (a forgotten dinner is no gap), so they
      need a target; `fiber_gap` needs 90 % of the energy from foods with a fibre value, and stays quiet from 25 g up
      (21 g at 16 and 17 years) and with a low BMI.
    - D7: `protein_gap` and `sleep_effort` have no source: `g-protein-01` gives a range that may already hold the
      average shown, and `g-sleep-02` is about sleeping little regularly. `sleep_change` has one only under 7 h.
    - D8: `sleep_change` compares typed nights with typed ones and measured ones with measured ones.
    - D9: `plan_weekday` counts a session logged apart from the plan (by voice, imported): same kind, same day.
      `training_change` leaves out the first week of the log, and `activity_level` needs eight weeks of it.
    - D10: no idea about training with `medical_condition`, `injury`, `high_training_load` or a low BMI, also when the
      flag came after the facts were stored; no `activity_level` with `medical_condition`.
    - D11: no AI text names a food against the allergies, diet or dislikes (the check of spec 033), nor alcohol or coffee.
      The slice does not carry them (AC16), so the prompt asks for no food at all. An idea has no numbers.
    - D12: causes are refused in the opening and in every fact but the food ones; orders at the start of a sentence too.
