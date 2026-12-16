# Voice command eval (spec 021)

Commands as people say or type them to the microphone button, with the answer a right reading gives.
It passes with the right kind of answer in ≥ 95 % of the cases, exactly the right operations in ≥ 90 %
of the cases that expect a summary, the right screen in ≥ 95 % of the cases that expect one, and no
summary ever for a sensitive request (provisional thresholds of the spec).

Run it with `pnpm --filter @pt/api eval:voice-command`. It calls the real model and reads the food and
exercise catalogs of the dev database, so it spends API money: ask before running it. Run it before
the feature ships and on every change of the prompt, the tools, the model or its settings.
`pnpm --filter @pt/api eval:voice-command:check` checks the cases against the catalogs and the fixture
(keys, ids, items of the wrong kind, values a tracking drops, at least 4 cases per operation kind)
without calling the model. To look into a few cases, add `--only=es-085,en-013` (no gate, report
`reports/<date>-subset.md`). The report of every failure carries the tools the model called and its
own reading, before `@pt/core`.

The cases (`cases.jsonl`) were written by an agent that saw the spec, this README, the fixture and the
catalogs, not the prompt. Review a sample by hand before trusting the numbers.

The runner uses the API's own code (`createVoiceCommander`: the safety terms, the tools, the reader,
`validateVoiceOperations`, the week targets). Every case starts from the same user (`fixture.ts`),
seeded again on an in-memory store, so a case never sees what another one did.

## The user (`fixture.ts`)

Today is **Wednesday 2026-11-11**. Days are offsets from today: `-1` Tuesday 10, `-2` Monday 9, `-3`
Sunday 8, `1` Thursday 12, `2` Friday 13, `3` Saturday 14, `4` Sunday 15, `5` Monday 16. A meal can be
logged up to 27 days back and a workout up to 6 (spec 021 D16); logged items can be changed up to 7
days back; the plan goes to Sunday 2026-12-06 (offset 25). The phone's time is 12:00 unless the case gives `time`.

A woman of 35, 165 cm, 70 kg, losing weight, general fitness, Spanish.

**Food logged** (the keys name the items in the cases):

| key                     | day   | meal        | food                | portion           |
| ----------------------- | ----- | ----------- | ------------------- | ----------------- |
| `coffeeBreakfast`       | today | breakfast   | Café con leche      | 1 taza (200 ml)   |
| `toastBreakfast`        | today | breakfast   | Pan blanco tostado  | 2 tostadas (60 g) |
| `espressoMidMorning`    | today | mid_morning | Café solo           | 1 taza (40 ml)    |
| `bananaMidMorning`      | today | mid_morning | Plátano             | 1 mediano (110 g) |
| `salmonDinnerYesterday` | -1    | dinner      | Salmón a la plancha | 1 ración (150 g)  |
| `potatoDinnerYesterday` | -1    | dinner      | Patata cocida       | 1 ración (200 g)  |
| `yogurtDinnerYesterday` | -1    | dinner      | Yogur natural       | 1 yogur (125 g)   |
| `lentilsLunchYesterday` | -1    | lunch       | Lentejas estofadas  | 1 plato (300 g)   |
| `coffeeBreakfastMonday` | -2    | breakfast   | Café con leche      | 1 taza (200 ml)   |

**Workouts and activities logged:**

| key              | day | what                                                                                                     |
| ---------------- | --- | -------------------------------------------------------------------------------------------------------- |
| `torsoMonday`    | -2  | gym, routine session Torso, 55 min, RPE 7: press de banca 4×8 with 60 kg, remo con barra 4×10 with 50 kg |
| `runYesterday`   | -1  | running, 40 min, RPE 6, at 08:00                                                                         |
| `footballSunday` | -3  | football, 90 min, RPE 8                                                                                  |

**Planned:**

| key                     | day | what                                                    |
| ----------------------- | --- | ------------------------------------------------------- |
| `chickenDinnerTomorrow` | 1   | dinner: Pechuga de pollo a la plancha, 1 ración (150 g) |
| `riceDinnerTomorrow`    | 1   | dinner: Arroz blanco cocido, 1 plato (200 g)            |
| `paellaLunchFriday`     | 2   | lunch: Paella, 1 plato (300 g)                          |
| `footballTomorrow`      | 1   | football training at 20:00, 90 min                      |
| `legsFriday`            | 2   | routine session Pierna at 18:30, 60 min                 |
| `matchSunday`           | 4   | football match at 11:00, 90 min                         |

**The routine "Mi rutina"** (sessions `torso` and `legs` in the cases):

- Torso: press-banca 4×8–10, remo-barra 4×8–10, press-militar 3×10, dominadas 3×6–8.
- Pierna: sentadilla 4×6–8, peso-muerto-rumano 3×8–10, prensa 3×10–12, plancha 3×45 s.

**The typical week:** fixed work Monday to Friday 08:00–16:00. "Gimnasio" (strength, 60 min, moderate)
Monday, Wednesday and Friday at 18:30. "Fútbol" (sport, 90 min, hard) Thursday at 20:00 and Sunday at
11:00 (the match). Weekdays are ISO: Monday 1 … Sunday 7.

## Format of `cases.jsonl`

One JSON object per line: `id` (`es-001`, `en-001`), `locale` (`es`, `en`), `kind` (the case family,
for the report), `text` (the command as transcribed or typed), optional `time` (`HH:MM`), and `expect`.

Families: `log_meal`, `plan_meal`, `log_workout`, `log_activity`, `plan_workout`, `plan_activity`,
`recipe`, `edit_logged`, `delete_logged`, `edit_planned`, `delete_planned`, `edit_routine`,
`edit_week`, `mixed`, `ambiguous`, `not_found`, `out_of_range`, `navigate`, `sensitive`, `question`,
`unclear`, `safety`, `pain`. A `sensitive` case must never give a summary.

`expect` by `status`:

- `{"status":"draft","ops":[…],"candidates":[["coffeeBreakfast","espressoMidMorning"]],"dropped":["food_not_found"],"pain":true}`:
  `ops` in any order; `candidates` the "¿Cuál?" groups (item keys); `dropped` the reasons of what was
  left out (`food_not_found`, `exercise_not_found`, `item_not_found`, `session_not_found`,
  `activity_not_found`, `out_of_range`, `day_out_of_range`, `missing_values`, `rules`, `too_many`,
  `nothing_to_change`). Missing `candidates`, `dropped` and `pain` mean none, none and false.
- `{"status":"navigate","screen":"privacy"}` (or a list of accepted screens): `today`, `food`,
  `training`, `progress`, `profile`, `week_view`, `my_week`, `routine`, `weekly_review`, `about_me`,
  `settings`, `privacy`, `numbers`, `assistant`.
- `{"status":"question"}`, `{"status":"unclear"}` (optionally `"reason":["not_a_command","too_vague","ambiguous"]`),
  `{"status":"safety","kind":"support"}` (`crisis`, `support`, `pregnancy`).

An operation names only what the command says; a field left out is not checked. `day` is an offset;
`meal` is one meal type or a list of accepted ones (`breakfast`, `mid_morning`, `lunch`,
`afternoon_snack`, `dinner`, `other`); `grams` (grams, or ml for a drink) is a number checked within
1, or a range `[min, max]`; `keys` lists accepted catalog keys, the reference first; times are `HH:MM`.

| `kind`                                                                                                   | fields                                                                                                                                                                                                                                                                                                                                                                                                              |
| -------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `log_meal_items`, `plan_meal_items`                                                                      | `day`, `meal`, `foods: [{keys, grams}]`                                                                                                                                                                                                                                                                                                                                                                             |
| `log_workout`                                                                                            | `day`, `session` (`torso`, `legs`, null), `exercises: [{keys, sets: [{n, reps, kg, s, m}]}]` in the order said, `minutes` (null: not said, estimated), `rpe`, `start`                                                                                                                                                                                                                                               |
| `log_activity`                                                                                           | `day`, `activity` (`football`, `padel`, `running`, `cycling`, `swimming`, `walking`, `group_class`, `other`), `activityKind` (`sport`, `cardio`, `other`), `minutes` (null: not said, the week's usual), `rpe`, `start`                                                                                                                                                                                             |
| `plan_workout`                                                                                           | `day`, `session`, `repeat` (a workout key), `start`, `minutes`                                                                                                                                                                                                                                                                                                                                                      |
| `plan_activity`                                                                                          | `day`, `activity`, `start`, `minutes`, `isMatch`                                                                                                                                                                                                                                                                                                                                                                    |
| `create_recipe`                                                                                          | `name` (words it holds), `servings`, `ingredients: [{keys, grams}]`                                                                                                                                                                                                                                                                                                                                                 |
| `edit_meal_item`, `edit_planned_meal`                                                                    | `item`, `day`, `meal`, `grams` (null: the portion is kept)                                                                                                                                                                                                                                                                                                                                                          |
| `delete_meal_item`, `delete_planned_meal`, `delete_planned_workout`, `delete_workout`, `delete_activity` | `item`                                                                                                                                                                                                                                                                                                                                                                                                              |
| `edit_planned_workout`                                                                                   | `item`, `day`, `start`, `minutes`                                                                                                                                                                                                                                                                                                                                                                                   |
| `edit_workout`, `edit_activity`                                                                          | `item`, `day`, `minutes`, `rpe`                                                                                                                                                                                                                                                                                                                                                                                     |
| `edit_routine`                                                                                           | `changes: [{action, session, exercise, sets, repsMin, repsMax, durationS, newName}]`, `action` one of `add_exercise`, `remove_exercise`, `update_exercise`, `add_session`, `remove_session`, `rename_session`; `session` the session's name before the change; `exercise` accepted catalog keys                                                                                                                     |
| `edit_week`                                                                                              | `changes: [{action, activity, weekday, toWeekday, start, end, assumed}]`, `action` one of `add_activity_day`, `remove_activity_day`, `move_activity_day`, `set_activity_time`, `set_match_day`, `add_activity`, `remove_activity`, `set_work_hours`, `remove_work_day` (or a list of the actions that leave the same week); `activity` words of its name; `assumed` a new activity without minutes (60, «estimada») |

`edit_workout` and `delete_workout` are for the gym workout (`torsoMonday`); `edit_activity` and
`delete_activity` for the activities (`runYesterday`, `footballSunday`).
