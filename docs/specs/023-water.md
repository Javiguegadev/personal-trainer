# 023 — Water: a daily target in litres and a counter

- Status: approved (2026-12-08, with the human's answers to the draft)
- Phase: after the beta opened (request of 2026-12-08); the human sets its place against E7 and E6.
- Tier: free (no AI)

## Problem / user story

As a user, I want to know how much I should drink each day, worked out from my body, my training and my
day, and to count what I drink with one tap, so that I drink enough without guessing.

## Decisions taken with the human

- 2026-12-08: a personalised daily water recommendation in litres that takes into account the weight,
  the goals, the activity and the rest of the profile, plus a counter of the water drunk.
- 2026-12-08 (review of the draft): **the drinks of the food log count** (alcohol excluded), and **the
  weight goal does not change the target**.

## Assumptions (approved with the spec)

- **The target is for drinks, not total water.** EFSA (2010) sets the adequate intake of _total_ water
  at 2.0 L a day for women and 2.5 L for men (from 14 years of age, in a moderate climate and with
  moderate activity), and about 20 % of it comes from food. The app counts drinks, so its base is 80 %
  of those values: 1.6 L (women) and 2.0 L (men).
- **Formula `water-v1` in `@pt/core`, deterministic and explained.** The target of a day is the sum of
  parts, each shown to the user ("Por qué 2,4 L"):
  1. **Base by sex and weight:** 1.6 L or 2.0 L × the body weight over a reference weight (60 kg women,
     70 kg men), the factor bounded to 0.85–1.25, so weight moves the base by at most −15 % / +25 %.
  2. **Training of that day:** the minutes of each session and activity of the day × a rate by
     intensity (light 0.3 L/h, moderate 0.5 L/h, hard 0.75 L/h; ACSM 2007 gives sweat rates of
     0.3–2.4 L/h). Done items count when the day has any; otherwise the planned ones (spec 013), so a
     session is never counted twice. At most +1.5 L.
  3. **Physical job** (`job_activity = physical`) on a work day of the typical week: +0.3 L.
  4. **Hot day:** a chip the user taps on the day ("Hace calor hoy"): +0.5 L. The app has no location
     or weather.
     The sum is rounded to 0.1 L and bounded to 1.2–4.5 L. The parts are shown to 0.1 L and the base
     takes the rounding difference, so the parts always add up to the total.
- **The weight goal does not change the target.** Drinking more is not a weight-loss or appetite tool
  and the app never presents it so; "the goals" act through the training they bring (part 2). Recorded
  here because the request named the goals (confirmed by the human).
- **What counts.** Water entries from the counter, plus the drinks of the food log measured in ml
  (spec 020: milk, coffee, juice, a smoothie recipe), shown apart as "de otras bebidas". Alcoholic
  drinks do not count: the importer marks them (`contains_alcohol`) in the curated drinks CSV. A
  custom food in ml counts unless its "Contiene alcohol" box is ticked (D14).
- **Own target.** Anyone can set their own target (0.5–5 L), for example the one a doctor gave; it
  replaces the computed one until removed. With the `medical_condition` flag there is no computed
  target: the card asks for the user's own, with a line about following the doctor's advice.
- **Pregnancy and breastfeeding.** The `pregnancy` flag means "embarazada o en periodo de lactancia"
  and the app shows no targets with it (`targetsAllowed: false`, spec 001); EFSA adds 0.3 L when
  pregnant and 0.7 L when breastfeeding. So, as with `medical_condition`, there is no computed target:
  the card asks for the user's own, with a line about the midwife's or doctor's advice.
- **Same rules from 16 years old.** EFSA treats adolescents from 14 as adults for water, so
  `teen_limited` users get the same formula.
- **Units.** Stored in ml; metric users see litres (one decimal) and ml; imperial users see US fluid
  ounces, converted in `core/units` at the UI edge.
- **Offline.** Entries use client-generated ids, `PUT` upserts and the write queue (ADR 005), like the
  weight log.

## Acceptance criteria

### Target

- **AC1** — Given a profile (sex, weight, job), the typical week and the day's sessions and activities,
  when `waterTarget` in `@pt/core` runs for a day, then it returns the target in ml and its parts as
  in the assumptions (`water-v1`). Examples, each a test: a 60 kg woman, sedentary, no training → 1.6 L;
  an 80 kg man, physical job on a work day, 60 min of hard training → 2.29 + 0.75 + 0.3 = 3.34 → 3.3 L
  (the base is 2.0 × 80 / 70); a 45 kg woman → base factor 0.85 → 1.36 → 1.4 L; any day above 4.5 L →
  4.5 L. The 80 kg man's parts are shown as 2,2 + 0,8 + 0,3 = 3,3 L (the base takes the rounding).
  _(free)_
- **AC2** — Given a day with logged sessions and planned ones, then only the logged ones count; given
  only planned ones, then they count; given a training sum above 1.5 L, then the part is 1.5 L.
  _(free)_ Amended by spec 027 D19 (2026-12-16): on today or a later day, a logged session replaces
  only the planned ones of its kind; the planned ones of other kinds still count.
- **AC3** — Given the user's own target, then it is the day's target with source `custom` and no parts;
  given the `medical_condition` or the `pregnancy` flag and no own target, then the source is `none`,
  no number is shown, and the card offers "Poner mi objetivo" with the line "Si tu médico te ha
  indicado cuánto beber, sigue su indicación." (with `pregnancy`: "Si tu matrona o tu médico te han
  indicado cuánto beber, sigue su indicación."). _(free)_
- **AC4** — Given the hot-day chip, when the user taps it on today's card, then +0.5 L is added to that
  day only and the chip shows as on; tapping again removes it. _(free)_

### Counter

- **AC5** — Given Today, then a water card shows what was drunk over the target ("1,2 de 2,4 L"), a
  progress bar, "+ Vaso" (250 ml), "+ Botella" (500 ml) and "Otra cantidad" (10–2000 ml, a number field
  with a ml / L unit, or fl oz for imperial users). One tap adds an entry at the current time and shows
  "Deshacer" for 5 s. _(free)_
- **AC6** — Given drinks in ml in the day's food log (not alcoholic), then the card adds them to the
  total and the detail shows them on a line of their own ("de otras bebidas: 0,4 L"); deleting the meal
  item removes them. _(free)_
- **AC7** — Given a tap on the card, then the day's detail opens: the entries with their time (each can
  be deleted), the drinks of the food log (read-only, they are changed in the food log), "Por qué 2,4 L"
  with each part of AC1 in words ("Base por tu sexo y peso: 2,0 L", "Entreno de hoy (60 min, intenso):
  +0,8 L"), the hot-day chip, "Usar mi propio objetivo" / "Volver al calculado", and the last 7 days
  (total and target of each day). _(free)_
- **AC8** — Given no coverage, when the user adds or deletes an entry, then the card updates at once and
  the write is sent once when the connection returns (ADR 005); given two devices, then the later
  `recordedAt` wins and a delete is a tombstone. _(free)_
- **AC9** — Given the target reached, then the bar shows full and the card says "Objetivo cumplido"
  once, with no badge, streak or celebration beyond it. _(free)_

### Limits and safety

- **AC10** — Given more than 1 L of water entries within 60 minutes, or more than 5 L counted in one
  day, then the card shows, once, the fixed line "Beber mucho en poco tiempo puede ser peligroso,
  también al hacer deporte o con calor. Bebe según la sed." (the kidneys clear about 0.8–1.0 L an hour;
  exercise-associated hyponatraemia comes mostly from drinking beyond thirst in endurance sport,
  Hew-Butler 2015). An entry that would take the day above 10 L is rejected (400) and the field says
  why. _(free)_
- **AC11** — Given the `ed_soft_stop` flag, then the card shows the counter and the target with no
  "Objetivo cumplido", no "te falta" wording and no 7-day comparison; the caution of AC10 stays. No copy
  anywhere links water to hunger, appetite or weight. _(free)_
- **AC12** — Given an entry outside 10–2000 ml, a future day, or a day more than 6 days back from the
  UI (1 year from the API, as the weight log), then the API answers 400 with the field. _(free)_

### Privacy

- **AC13** — Given the export, then it includes the water entries, the hot days and the own target;
  given the account deletion, then they are deleted (the table list comes from the schema). The consent
  text names the water drunk, and `CONSENT_VERSION` changes, so consent is asked again. _(free)_

## Data changes

| Table         | Column                                          | Type                                           | Notes                                        |
| ------------- | ----------------------------------------------- | ---------------------------------------------- | -------------------------------------------- |
| water_entries | id                                              | uuid PK (client-generated)                     |                                              |
|               | user_id                                         | uuid FK profiles `on delete cascade`           | index (user_id, local_date)                  |
|               | local_date                                      | date                                           | the user's day (`day_start_minute`)          |
|               | ml                                              | smallint, check 10–2000                        |                                              |
|               | drank_at                                        | timestamptz                                    |                                              |
|               | recorded_at, deleted_at, created_at, updated_at | timestamptz (deleted_at null)                  | last write wins; tombstone purged at 30 days |
| water_days    | user_id, local_date                             | uuid FK profiles `on delete cascade`, date; PK | only days with the chip                      |
|               | hot_day                                         | boolean                                        |                                              |
|               | recorded_at                                     | timestamptz                                    | last write wins                              |
| profiles      | water_target_ml                                 | smallint null, check 500–5000                  | the user's own target; null = computed       |
| foods         | contains_alcohol                                | boolean not null default false                 | set by the importer for catalog drinks       |

RLS: `water_entries` and `water_days` are readable where `user_id = auth.uid()`; no write policies (every
write goes through the API). One new migration; the drinks CSV gains a `alcohol` column and the importer
sets `contains_alcohol`.

## API contracts

- Schemas to add to `@pt/contracts` (`water.ts`): `WATER_LIMITS` (entry 10–2000 ml, glass 250, bottle
  500, day max 10000, caution 5000 a day or 1000 within 60 min, own target 500–5000, result bounds 1200–4500, step 100, base and
  reference values of `water-v1`), `WaterTargetPartSchema` (`kind`: `base` | `training` | `job` |
  `hot_day`, `ml`, and for `training` the minutes and intensity), `WaterTargetSchema`
  (`source`: `computed` | `custom` | `none`, `ml` nullable, `parts`, `formulaVersion`),
  `WaterEntrySchema`, `WaterEntryUpsertRequestSchema` (`localDate`, `ml`, `drankAt`, `recordedAt`),
  `WaterDayResponseSchema` (`localDate`, `target`, `entries`, `foodLogMl`, `totalMl`, `hotDay`, `week`:
  the last 7 days' totals and targets), `WaterHotDayRequestSchema`, `WaterOwnTargetRequestSchema`
  (`ml` nullable). `ExportResponseSchema` gains `waterEntries` and `waterDays`.
- `GET /me/water?date` → 200 / 400 / 401 / 403
- `PUT /me/water/{id}` → 200 / 400 (ranges, day limit, dates) / 401 / 403
- `DELETE /me/water/{id}?recordedAt` → 200 / 400 / 401 / 403
- `PUT /me/water/days/{date}` (hot day) → 200 / 400 / 401 / 403
- `PUT /me/water/target` (own target or null) → 200 / 400 / 401 / 403
- `@pt/core` (`water/`): `waterTarget(input, day)`, `waterTotals(entries, foodLogItems)`,
  `waterCaution(entries, totalMl)`. The API builds the input from the profile, the week, the day's logged and
  planned training, the hot day and the flags.

## UI

- Today: the water card (AC5, AC9–AC11) after the targets card; states: loading (skeleton), offline
  (works from the cache and the queue), error (retry), `none` target (AC3).
- `water/[date]` (the day's detail, AC7): entries, other drinks, "Por qué…", chip, own target, 7 days.
- Profile → "Objetivos": a line with today's water target and a link to the detail.
- i18n (es reference + en): `water.*` (card, quick buttons, other amount, detail, parts, hot day, own
  target, caution, medical line, ed-soft-stop wording), `consent.points.what` (water), `export.*`.
- Touch targets ≥ 44 pt; the quick buttons work with one thumb at 360 px.

## Safety & edge cases

- **Too much water:** hyponatraemia comes from drinking fast and beyond losses; the app never rewards
  going past the target (AC9), warns above 1 L within an hour or 5 L a day, sport and heat included
  (AC10), and caps entries at 10 L a day.
- **Medical conditions:** heart failure and kidney disease may need fluid restriction: with
  `medical_condition`, no computed target (AC3).
- **Eating disorders:** water loading can be used to blunt hunger or to change a weigh-in: AC11; the
  wording never ties water to weight or appetite for anyone.
- **Pregnancy and breastfeeding:** the `pregnancy` flag covers both and the app shows no targets with
  it, so no computed water target either (AC3); EFSA's +0.3 L (pregnant) and +0.7 L (breastfeeding)
  are left to the user's own target and their midwife or doctor.
- **Minors:** from 16 (the app's minimum) the adult values apply (EFSA from 14).
- **Time zones and day start:** an entry belongs to the user's day (`day_start_minute`), as every log.
- **Units:** entries are typed in ml or L (fl oz for imperial) and stored in ml; 1 L = 1000 ml.

## Out of scope

- Reminders and notifications to drink (E8 notifications).
- Weather or location (the hot-day chip stands in for them).
- Logging water by voice command (a later change to spec 021: a `log_water` operation) or by the meal
  sentence.
- Apple Health / Health Connect water import (E9 could add it).
- Electrolytes, sodium or sweat-rate tests; caffeine limits.
- A water chart on the Progress tab (the detail keeps 7 days).

## Open questions

- Professional review: the reference weights (60 / 70 kg), the weight factor bounds (0.85–1.25), the
  training rates by intensity (0.3 / 0.5 / 0.75 L/h) and the +1.5 L cap, the physical-job +0.3 L, the
  hot-day +0.5 L, the cautions (1 L within 60 min, 5 L a day) and the 10 L cap, the `ed_soft_stop`
  wording (AC11), and whether pregnancy and breastfeeding could get a computed target (+0.3 / +0.7 L)
  instead of the own target (AC3).
- Spec 021: add `log_water` to the voice commands in a later change?

## Progress

- [x] contracts · [x] db · [x] core · [x] api · [x] client · [x] ui · [x] e2e
- Complete on 2026-12-14: AC1–AC13 covered by tests. AC1, AC2 and the formula in
  `packages/core/src/water/target.test.ts`; the totals, the caution, `ed_soft_stop` and the write
  checks (AC5, AC6, AC9–AC12) in `packages/core/src/water/{totals,write,day}.test.ts`; the routes
  (200 / 400 / 401 / 403, the 10 L limit, the dates, the export and the deletion, AC12, AC13) in
  `apps/api/src/routes/me/water.test.ts`; the optimistic and queued writes (AC4, AC8, D22) in
  `packages/api-client/src/water.test.ts`; the journeys in `apps/e2e/tests/water.spec.ts` (4 tests:
  the card, other drinks, the hot day, "Objetivo cumplido", the detail, delete and undo, yesterday,
  the 10 L refusal, a read-only day, "Tus datos" (AC1, AC4–AC7, AC9, AC10, AC12); offline (AC8);
  pregnancy and the own target (AC3); `ed_soft_stop` (AC11)). Left for the human: the phone check in
  Expo Go (the decimal keyboard of "Otra cantidad" and of the own target, the quick buttons with one
  thumb at 360 px, the 5-second "Deshacer", the detail and its back gesture); a read of the
  `water.*` copy in es and en (and `food.custom.containsAlcohol`); the professional review (Open
  questions); before merging, migration `0023`, `import:foods` and `off:alcohol` on production
  (consent `2026-12-v14`).
- Branch `feat/spec-023-water`, from `feat/spec-025-meal-plans` (the export and the consent changed in
  specs 022 and 025, not merged yet).
- Draft domain review (2026-12-08) applied: no computed target with `pregnancy` (it covers
  breastfeeding and the app shows no targets with it); the caution also for 1 L within 60 min, worded
  for sport and heat too; parts shown to 0.1 L adding up to the total.
- Decisions taken during implementation (the human approved D1–D8 on 2026-12-14):
  - D1. The intensity of a session: a logged one with a session RPE reads it (1–4 light, 5–7
    moderate, 8–10 hard); without an RPE, and for a planned one, the intensity of the profile activity
    of the same kind (gym = strength); none: moderate. Changed after the domain review (human,
    2026-12-14): 1–4 light, 5–6 moderate, 7–10 hard, as ACSM's moderate 5–6 and vigorous 7–8. A planned gym session without minutes counts
    the minutes of the profile's strength activity, or 60.
  - D2. Sex `other`: the mean of both bases, 1.8 L with a 65 kg reference (as the energy targets).
  - D3. The 4.5 L bound shows as a part of its own, `cap` ("Tope diario de la app: −0,3 L"): the base
    only takes the rounding difference.
  - D4. Open Food Facts products in ml are marked alcoholic when read (category
    `en:alcoholic-beverages` or alcohol above 0.5 %).
  - D5. On a past day only the logged training counts: a plan not done does not raise its target.
  - D6. The day's response lists the counted drinks of the food log (`foodDrinks`: item id, meal,
    name, ml), so a meal item deleted offline stops counting at once (AC6).
  - D7. A recipe in ml does not count when one of its ingredients is alcoholic (read when the day is
    read, so no flag goes stale).
  - D8. No purge job exists for tombstones: a write purges the user's water tombstones older than
    30 days.
  - D9. The day's response also carries `targetInput` (the formula's input without the hot day), so the
    app recomputes the target with `waterTarget` when the chip or the own target changes offline.
  - D10. A `water_days` row is kept when the chip is turned off (`hot_day = false`), so an older write
    from another device cannot turn it back on (last write wins).
  - D12. Every non-alcoholic catalog food in ml counts, gazpacho and broths included (they are
    stored in ml since spec 020). 16 catalog drinks carry `alcohol = yes`; "cerveza sin alcohol" counts.
  - D11. The export change (`waterEntries`, `waterDays`, `waterTargetMl`) lands with the API step, where
    the store fills it.
  - Code domain review (2026-12-14): formula, AC1 examples, caution, `ed_soft_stop` and the catalog
    flags confirmed. The human chose on 2026-12-14:
  - D13. Under `ed_soft_stop` the base part reads "Base por tu perfil", not "por tu sexo y peso".
  - D14. The own food form (and so the recipe's ingredient) has a "Contiene alcohol" box, shown and
    sent only for a food in ml (`containsAlcohol`, absent = false for older apps); ticked, the food
    does not count as water. The label photo does not fill it.
  - D15. Products scanned before migration 0023 keep `contains_alcohol = false`: the script
    `pnpm --filter @pt/api off:alcohol [--dry-run]` reads again in Open Food Facts every scanned
    product in ml and marks the alcoholic ones (one request a second). Run it once on each database
    after 0023 (dev: 0 products on 2026-12-14).
  - D16. `waterDay` in `@pt/core` builds the day for the API and the mock backend alike. The app
    applies a write to the cached day at once (`withWaterEntries`, `withWaterTargetChange`); an own
    target set offline shows on every cached day, and removing it shows on the other days of the 7
    when the API answers. Food-log and training writes refetch the water days.
- UI plan approved by the human on 2026-12-14, in three parts: (1) Today's card, (2) the day's detail
  and the Profile line, (3) the "Contiene alcohol" box. Decisions approved with it:
  - D17. The detail of one of the 6 days before today offers the same quick buttons and "Otra
    cantidad"; the entry takes the current clock time on that day (`waterDrankAt`).
  - D18. Deleting an entry asks nothing: it is deleted and "Deshacer" shows for 5 s, as after adding.
  - D19. The card says "Te faltan 1,2 L" before the target (`leftMl`), never with `ed_soft_stop`.
  - The amounts and the bar of the card open the detail; the hot-day chip is on the card and in the
    detail, shown only with a computed target (it changes nothing with the user's own or none).
  - "Poner mi objetivo" opens the own-target field inside the card (L or ml, fl oz for imperial
    users). An entry that would take the day above 10 L is refused on the device with the reason
    (AC10), before the API's 400.
  - UI part 1 (Today's card) done on 2026-12-14.
  - D20. The detail says "Te faltan" only on today: on a day gone by it is not something to act on.
  - D21. Over the user's own target the detail offers "Cambiar mi objetivo" and "Volver al
    calculado"; with no computed target (AC3) the second reads "Quitar mi objetivo".
  - D22. A delete answered while its "Deshacer" is still queued does not touch the cached day
    (`@pt/api-client`): the entry no longer vanishes for a moment before it comes back.
  - UI part 2 (the day's detail `water/[date]`, the card's link to it, the line in "Tus datos") done on
    2026-12-14.
  - UI part 3 ("Contiene alcohol" in the own food form, D14) done on 2026-12-14.
- 2026-12-14: e2e. `apps/e2e/tests/water.spec.ts` (4 journeys, about 1 min) on a clock fixed to a
  Monday at noon. The related suites pass (drinks, barcode, recipes, food, weight, soft-stop,
  privacy, onboarding: 27/27).
