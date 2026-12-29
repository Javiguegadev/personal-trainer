# 040 — More data from Apple Health and Health Connect

- Status: approved (2026-12-29)
- Phase: redesign before E6 (`docs/plans/redesign-health-food.md`), after spec 039; ADR 010
- Tier: free (no AI)

## Problem / user story

As a user with a watch, I want the app to read my sleep phases, my resting heart rate, my heart rate
variability and the heart rate and distance of my workouts, so that the new Salud and Entreno tabs (041, 042)
show what my watch already knows.

Today the import (spec 027) reads the hours of sleep, the weight, and the time and type of each workout.

## Assumptions (to confirm in the review)

- **Plain data only.** The new values change nothing: not the readiness, the training load, the targets, the
  routine or any proposal. No state, colour or advice goes with them (plan D4).
- **Never sent to the AI provider and never shown to a linked professional.** Either would be its own spec.
- **Heart rate is read only inside workouts**, plus the resting value the store already has. The day's pulse
  and the GPS route are never read.
- **Under 18 and with `ed_soft_stop`, no heart data is asked for or read**; with `ed_soft_stop`, no distance
  either. Sleep phases stay for both.
- **Zones use an estimated maximum**: 208 − 0.7 × age, and five zones of 10 % from 50 %. The screen says it is an
  estimate. A maximum typed by the user is left out.
- **Small screens now, the good ones later.** This spec shows each value where its night or workout already
  is; 041 and 042 design the tabs. The three go to users in one build.
- **Meal photos (038b) are a separate spec.** To ask for consent once, it must land before this release; if it
  does not, this release does not wait for it.

## Acceptance criteria

### Permissions

- **AC1** — Given "Conectar", then the system sheet also asks to read resting heart rate, variability and heart
  rate (and distance on Android), never to write. Given a user under 18, then no heart type is asked for; given
  `ed_soft_stop`, then neither heart types nor distance. _(free)_
- **AC2** — Given a device connected before this version, then the import goes on as before and "Salud conectada"
  shows "Ahora también podemos leer…" with "Permitir". Only that tap opens the system sheet. The same offer
  shows once on Today, in the "Conecta Salud" place of the notices, until "Ahora no". _(free)_
- **AC3** — Given that some of the new types are refused, then the rest keep working. On Android "Permiso
  retirado" appears only for a type that was granted before. _(free)_
- **AC4** — Given "Salud conectada", then it lists each type read with what it is for, and "Lo que nunca leemos":
  steps, calories, the pulse outside workouts and the route. _(free)_

### Night

- **AC5** — Given sleep samples, then `mainSleepByDay` in `@pt/core` also returns when the main sleep starts and
  ends, the minutes of light, deep and REM sleep, the minutes awake, and the awakenings of 5 minutes or more. The
  total minutes are computed exactly as today. _(free)_
- **AC6** — Given several sources in one night, then the phases come from only one: the one with the most minutes
  in phases. Given phases that cover less than 80 % of the night, or none, then there are no phases, and the
  start and end stay. _(free)_
- **AC7** — Given a day whose sleep the user typed, then the total stays theirs, and the watch's night is stored
  beside it and shown as "Según tu reloj". Given a check-in the user deleted, then no night is written for that
  day; deleting a check-in deletes its night. _(free)_

### Resting heart rate and variability

- **AC8** — Given resting heart rate readings, then a day keeps the last one (25–150 bpm). Given variability
  readings inside the main sleep, then the day that sleep belongs to keeps their mean (1–300 ms); without a sleep
  there is no value. With several sources, the one of the phases is used, or else the one with most readings. _(free)_
- **AC9** — Given a variability, then it is stored with its method: SDNN from Apple Health, RMSSD from Health
  Connect. Values of different methods are never compared or averaged together. _(free)_

### Workouts

- **AC10** — Given a workout of the store, then the import carries its distance and the average and maximum heart
  rate when the store has them (30–240 bpm). _(free)_
- **AC11** — Given its heart rate samples, then `heartRateZones` in `@pt/core` returns the seconds in each of the
  five zones. A reading counts until the next one, 2 minutes at most. Given readings that cover less than 70 % of
  the workout, a pregnancy, or an unknown age, then there are no zones. _(free)_
- **AC12** — Given a workout imported before this version, also one the user edited, then the next full read adds
  the new values and changes nothing else in it. _(free)_
- **AC13** — Given a gym session logged in the app that overlaps a workout of the watch (rule of spec 027 AC14),
  then the watch's workout is still not imported, but its heart rate and distance are added to the logged
  session. Sets, minutes and effort do not change. _(free)_
- **AC14** — Given a workout deleted in the store, then its heart rate and distance are deleted from ours, even
  when the workout stays because the user edited or logged it. _(free)_

### Screens

- **AC15** — Given the "Sueño" card of Salud, when the user taps a night, then it opens in place with start and
  end, phases as one segmented bar with its words and minutes, awakenings, resting heart rate and variability.
  A missing value has no row; a night without any says "Tu reloj no guardó más datos de esta noche". _(free)_
- **AC16** — Given a workout with the new values, then its screen shows distance, average and maximum heart rate,
  and the time per zone with "Zonas calculadas con un máximo estimado por tu edad ({n} ppm)". _(free)_
- **AC17** — Given any heart value, then "¿Qué es esto?" explains it in two plain sentences and says that it is
  not a diagnosis and that a value that worries the user is for their doctor. _(free)_

### Privacy, API and builds

- **AC18** — Given the new data, then `CONSENT_VERSION` goes up, the text names each new type, says that
  they are not sent to the AI provider, and consent is asked again. The export carries them; deleting the account
  deletes them. _(free)_
- **AC19** — Given "Desconectar", then nothing more is read and the values stay. Given "Borrar los datos
  importados", then every night, heart value and distance goes, also from workouts the user edited or
  logged. _(free)_
- **AC20** — Given `POST /me/health/import`, then the new fields are optional, so version 0.3.0 keeps
  importing; the same request twice leaves the same rows. The API ignores heart values of a user under 18, and
  heart values and distance with `ed_soft_stop`, whatever the device sends. _(free)_
- **AC21** — Given the native config, then the permissions and their texts (es and en) match AC1 and AC4, the
  camera text also names the plate (left by spec 038), the version is 0.4.0 and `expo-doctor` passes. _(free)_
- **AC22** — Given the web mock build, then the scripted store gives phases, heart values and distance, and
  Playwright covers AC2, AC7, AC13, AC15, AC16 and AC19. _(free)_

## Data changes

Migration `0034`. Two new tables, so the check-in and the workout stay the user's own record.

| Table           | Column                                   | Type                           | Notes                                              |
| --------------- | ---------------------------------------- | ------------------------------ | -------------------------------------------------- |
| health_days     | user_id, local_date                      | uuid, date                     | primary key; cascade from `profiles`               |
| health_days     | platform                                 | `health_platform`              |                                                    |
| health_days     | sleep_started_at, sleep_ended_at         | timestamptz null               | both or none                                       |
| health_days     | light_minutes, deep_minutes, rem_minutes | smallint null                  | all or none, 0–960                                 |
| health_days     | awake_minutes, awakenings                | smallint null                  |                                                    |
| health_days     | resting_hr                               | smallint null                  | 25–150                                             |
| health_days     | hrv_ms, hrv_method                       | real null, `hrv_method` null   | both or none; `sdnn \| rmssd`                      |
| workout_metrics | workout_id                               | uuid                           | primary key; cascade from `workouts`               |
| workout_metrics | user_id, platform, external_id           | uuid, `health_platform`, text  | unique together: the store's workout it comes from |
| workout_metrics | distance_m                               | integer null                   | 1–1 000 000                                        |
| workout_metrics | avg_hr, max_hr                           | smallint null                  | 30–240                                             |
| workout_metrics | zone_seconds, zone_max_hr                | integer[5] null, smallint null | both or none; the maximum the zones used           |

RLS: users read only their own rows; every write goes through `apps/api`.

## API contracts

- `@pt/contracts`: `HealthSleepDaySchema` gains optional `night` (`HealthNightSchema`); `HealthWorkoutSchema`
  gains optional `metrics` (`HealthWorkoutMetricsSchema`); `HealthImportRequestSchema` gains optional `heartDays`
  (`HealthHeartDaySchema`, ≤ 31); `HealthMetricsResponseSchema` (`days`, `workouts` by `workoutId`).
- `POST /me/health/import` → as today, 200 / 400 / 401 / 403.
- `GET /me/health/metrics?from&to` (92 days at most) → 200 / 400 / 401 / 403. A route of its own: the workout and
  check-in payloads, which reach AI contexts and professionals, never carry these values.
- `DELETE /me/health/imported` → also deletes both tables' rows.
- `@pt/core` (test-first), `health/`: the night in `sleep.ts`; `heartDays`; `heartRateZones`,
  `estimatedMaxHeartRate`; `planHealthImport` with AC7 and AC12–AC14; `healthReadTypes` (what may be read, from
  the profile).

## UI

- `settings/health.tsx`: the new types, the "Permitir" offer; the device state keeps which types were asked for.
- `SleepCard` (a night opens in place), the workout screen (metrics block), an explanation sheet.
- Native sources: `source.ios.ts` and `source.ts` read the new types. The heart rate of a workout is read for
  new workouts and the last 3 days; for all 28 days only on "Conectar", "Permitir" and "Leer ahora".
- States: loading, no data (AC15), offline (cached), error with retry.
- i18n: `health.*`, `progress.sleep.*`, `training.metrics.*`, `consent.points.what`, in es and en.

## Safety & edge cases

- No alarm for any value, low or high: a watch can be wrong and the app cannot diagnose (AC17).
- The estimated maximum is wrong for many people, and with medicines that slow the heart; the zones are never
  used to tell anyone to push harder.
- Turning 18, or `ed_soft_stop` raised or lifted: the read types are decided on every sync. When the flag is
  raised, the stored heart values and distances are hidden, not deleted.
- A night crossing a clock change or a trip: start and end keep their moment; the day follows spec 027 AC7.
- Heart rate that reaches the store after the workout: the daily read of the last 3 days adds it.
- Out-of-range values are dropped one by one; the rest of the sync goes on.

## Out of scope

- Any recovery, load or suggestion computed from these values; the user's usual range and trends (041).
- The Salud and Entreno tabs (041, 042); meal photos (038b).
- Raw samples on the server, the day's pulse, the route, steps, calories, oxygen, breathing rate, temperature,
  VO2 max, naps.
- Background sync, more than 28 days back, watch APIs (E10).
- A maximum heart rate typed by the user, or taken from their highest reading.

## Open questions

- For the human, before the native step: does Salud on your iPhone hold sleep phases, resting heart rate and
  variability? Without them only AC10–AC14 can be checked on a real phone.
- To check on the phone: whether Apple Health gives a workout's distance with the workout permission alone. If not,
  AC1 needs the distance types on iOS too.
- Professional review: the zones and the estimated maximum, the 70 % and 80 % coverage rules, 5 minutes for an
  awakening, variability only from the night, and whether a very low or very high resting value needs a notice.
- Legal check: the new consent text, the privacy policy, the App Review notes and the Play health declaration
  (four more types on Android).

## Progress

- [x] contracts · [x] db (`0034` applied on dev) · [x] core · [x] api · [x] client · [x] ui · [ ] native build ·
      [x] e2e (`health-data.spec.ts`) · [ ] phone check
- Decisions taken during implementation:
  - D1 (db): the route `GET /me/health/metrics` and the export read the two tables; a deleted check-in or
    workout deletes its rows for good, and a workout brought back gets them on the next full read.
  - Domain review of the core step (2026-12-29), all applied:
  - D2: a workout of the watch gives its values to a logged session only if it fills at least half of it, so a
    warm-up run does not stand for the gym session (AC13).
  - D3: no average or maximum when the readings cover less than half of the workout (AC10), and no zones when
    they go on through its pauses (AC11). The source is the one that covers most of the workout.
  - D4: no phases either when the phases and the time awake leave more than 20 % of the night without a
    sample: missing hours are not "0 min awake" (AC6).
  - D5: the resting heart rate goes by calendar day, not by the user's day start (AC8): stores stamp the daily
    value around midnight.
  - D6: a variability stays with its night: another main sleep for that day drops it. A day of one store without
    a night never replaces the night of the other store.
  - D7: after the 18th birthday, heart values from before it are not taken (AC20).
  - D8 (native): the pulse of workouts and the distance have no change feed (they are written all day): they are
    read with each workout. On Android the distance is the one the workout's own app wrote.
  - D9: on iOS the distance is read only after "Conectar" or "Permitir" too, although it needs no permission of its
    own, so nothing new is read before the user agrees.
  - D10 (ui): the app applies `visibleHealthMetrics` again to the copy kept for offline use, which may be older than
    a flag that hides values. The explanation opens in place instead of in a sheet.
