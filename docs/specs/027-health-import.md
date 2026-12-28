# 027 — Health import: Apple Health and Health Connect (read only)

- Status: approved on 2026-12-16 (the human accepted the assumptions as written)
- Phase: ADR 007 layer 1, moved ahead of E9 by the human on 2026-12-16 (`docs/plans/e7-e8-health.md`,
  D1, D6, D7)
- Tier: free (ADR 007 decision 3)

## Problem / user story

As a user with a phone that already records my sleep, my weight (a smart scale) and my workouts (a watch
or a sports app), I want the app to read them from Apple Health or Health Connect so that I type less and
my check-in, weight log and week show what really happened.

The manual input stays enough on its own (ADR 007 decision 4): the web, Expo Go and users without a
watch lose nothing.

## Assumptions (to confirm in the review)

- **What is read (ADR 007, unchanged):** sleep, weight and workouts. Never steps, active energy, heart
  rate, HRV, nutrition, water or anything else. Nothing is written to the platform stores.
- **Imported sleep counts at once.** It is stored as the day's check-in sleep (source `health_import`),
  so today's readiness (spec 011) uses it without a tap; the check-in card shows it with its source and
  it stays editable. A main sleep under 3 h is not imported (a watch taken off or out of battery is far
  more likely than a 2 h night); the user can still type it.
- **The main sleep only.** The night's sleep of a day is the longest sleep block that ends in that day
  (spec 010 day start); naps are not added. A block is the union of the "asleep" samples of every source
  (iPhone and watch overlap: no double count), split where the gap is over 90 min; the awake time inside
  a block is not counted. A source that only records "in bed" counts its in-bed time.
- **Weight: the first reading of the day** (morning, the most comparable), in kg. A reading more than
  3 % away from the latest weight before it (the rule of spec 003) is held for the user to confirm: a
  shared scale or a wrong user profile on it is likelier than a real change.
- **Workouts become activities** (spec 009 AC16): the platform's type maps to `sport`, `cardio` or `other`
  and to an activity chip (running, cycling, swimming, walking, football, padel, group class, other), with
  the minutes and start time. Strength sessions become `other` "Entrenamiento de fuerza": a gym session
  needs exercises and sets, which the stores do not hold. Imported workouts change no targets and show
  no calories (spec 009).
- **Sync on app open and on pull-to-refresh on Today**, never in the background (D6). Each sync is
  incremental (iOS anchored queries, Health Connect changes tokens, both kept on the device); the first
  one, and any after a lost anchor or an expired token, reads the last 28 days (D7).
- **The data is summarised on the device.** Raw samples never leave the phone: the API receives a
  sleep minutes value per day, a weight per day and one summary per workout (start, minutes, type, the
  app that recorded it, its id in the store). Those values reach an AI prompt only through the existing
  context slices (spec 011 AC17, spec 009).
- **Entry points:** Profile → "Salud conectada", and once a dismissible card on Today in the installed
  app ("Rellena tu sueño, peso y entrenamientos desde Salud").
- **Copy names the platform:** "Salud" on iOS (the name of Apple Health in Spanish), "Health Connect" on
  Android, "tu app de salud" on the web.

## Acceptance criteria

### Connection

- **AC1** — Given the installed app on iOS or Android, when the user opens Profile → "Salud conectada",
  then it lists what is read (sueño, peso, entrenamientos) and what never is (pasos, calorías, pulso), and
  "Conectar". Given the web or Expo Go (the native module is missing, `requireOptionalNativeModule` as
  spec 016), then the screen says it is available in the installed app and shows nothing else; every
  other screen works as before. _(free)_
- **AC2** — Given Android without Health Connect available, then the screen says so with a button that
  opens its Play Store page instead of "Conectar". _(free)_
- **AC3** — Given "Conectar", then the system permission sheet asks only to read sleep, weight and
  workouts (no write permission); given the user's answer, then the first sync runs at once over the
  last 28 days. Given a profile with `ed_soft_stop`, then weight is not requested (and AC10 applies). _(free)_
- **AC4** — Given a connected device, when the app comes to the foreground (at most once every 15 min)
  or the user pulls to refresh on Today, then a sync runs without blocking the screen; offline, its write
  is queued like any other (spec 003 AC18–AC22). Given a lost anchor or an expired changes token, then that sync
  reads the last 28 days again. _(free)_
- **AC5** — Given a connected device, then "Salud conectada" shows the last sync ("Hace 5 min"), what it
  brought ("2 noches, 1 peso, 3 entrenamientos"), the held weights (AC11), "Desconectar" and "Borrar los
  datos importados". On iOS it also says that Salud does not tell apps which permissions were refused, so
  missing data may mean a refused permission, with a link to the Salud settings; on Android a removed
  permission shows "Permiso retirado" with "Abrir Health Connect". _(free)_
- **AC6** — Given "Desconectar", then no read happens from that moment, the anchors and tokens are
  deleted from the device, and what was imported stays. Given "Borrar los datos importados" and a
  confirmation, then the imported weights and workouts are deleted, imported sleep values are cleared (a
  check-in left with nothing is deleted), and the profile weight follows the weight log as when a weight
  is deleted (spec 003 AC9). _(free)_

### Sleep

- **AC7** — Given sleep samples, then `mainSleepByDay` in `@pt/core` returns, per local day, the minutes
  of the main sleep of the assumptions: the union of overlapping sources, blocks split by gaps of 3 h
  or more (a block sums its sleep, so a fragmented night counts whole, D20), the longest block ending
  that day, in-bed only where no source recorded asleep samples, the day
  start of spec 010; a block under 180 min or over 960 min gives no value (never 0, spec 011 progress
  note). The same samples always give the same result. _(free)_
- **AC8** — Given an imported sleep for a day, then it is written when that day has no check-in or a
  check-in whose sleep came from an import (source `health_import`); it never replaces a sleep the user
  chose (source `manual`), never writes a day whose check-in was deleted (tombstone, spec 011 AC15), and
  never touches stress or the shift. _(free)_
- **AC9** — Given today's check-in with an imported sleep, then the card shows "6 h 42 min · Salud" with
  its chip selected and stress still to answer; "Guardar" without touching the sleep keeps the exact
  minutes and the source; tapping a sleep chip makes it the user's (`manual`, the chip's value). The
  readiness (spec 011 AC6) reads it like a typed sleep, and the day screen shows its source. _(free)_

### Weight

- **AC10** — Given weight readings, then `dailyWeights` in `@pt/core` keeps the first reading of each local
  day, in kg, within 30–300 kg. Given a profile with `ed_soft_stop`, then the API ignores every imported
  weight (also from a device connected before the flag) and says so in the response. _(free)_
- **AC11** — Given a day's imported weight, then it is written when that day has no weight or an
  imported one, and never replaces a typed weight. Given a weight more than 3 % away from the latest
  weight before it (whatever its age, else the profile weight; D17), or any imported weight of a minor,
  then it is not written: "Salud conectada" lists it with "Añadir" (saved as the user's, through the
  weight route; D18) and "Descartar". _(free)_
- **AC12** — Given an imported weight that becomes the latest entry, then the profile weight and the
  targets follow it in the same transaction with the same safety rules and notice as a typed weight
  (spec 003 AC10–AC11, ADR 005). The weight list marks imported entries ("Salud"). _(free)_

### Workouts

- **AC13** — Given a workout type of either platform, then `mapHealthWorkout` in `@pt/core` returns its
  kind, activity chip and name key from one table per platform (unknown types → `other`); a workout under
  5 min or over 600 min is skipped. _(free)_
- **AC14** — Given an imported workout that overlaps by at least half of the shorter one a workout the
  user logged in the app, then it is not imported. Given a store id already imported (even if the user
  deleted that workout in the app), then it is never imported again. Given two imported workouts from
  different apps that overlap by at least half of the shorter one (a Garmin and a Strava copy), then
  only the one that reached the app first is kept. _(free)_
- **AC15** — Given an imported workout, then Today, the week view and the day screen show it like an
  activity with "Importado de Salud · Garmin Connect" (the app that recorded it, when the store names
  one). Editing it makes it the user's (`activity` input method); deleting it keeps the usual tombstone
  (spec 009 AC23). _(free)_
- **AC16** — Given a workout deleted in the store, then the next sync deletes its copy only if the user
  never edited it. _(free)_

### API, privacy and builds

- **AC17** — Given `POST /me/health/import`, then it applies AC8, AC10–AC12, AC14 and AC16 with the pure
  `planHealthImport` of `@pt/core`, in one transaction, and returns what it wrote, skipped and held; the
  same request twice leaves the same rows. Invalid or over-limit bodies get 400; no session 401; not
  invited or outdated consent 403 (spec 018 middleware). `DELETE /me/health/imported` does AC6. _(free)_
- **AC18** — Given the new data category, then `CONSENT_VERSION` becomes `2026-12-v17`, the consent text
  names sleep, weight and workouts read from Salud or Health Connect, and consent is asked again. Given
  "Descargar mis datos", then the export carries each row's source, platform and origin app; given
  "Eliminar mi cuenta", then every imported row goes (tests derive the table list from the schema). _(free)_
- **AC19** — Given the web mock build (`web:mock`) with the E2E flag, then a scripted health store (only
  in that build, as the fake recognizer of spec 016 AC10) lets Playwright connect, sync, see the
  imported sleep, weight and workout, confirm a held weight, disconnect and delete. _(free)_
- **AC20** — Given the native config, then the two config plugins are added with es and en permission
  texts (read only), the Android minimum SDK required by Health Connect is set, the runtime version
  changes (no EAS Update reaches 0.1.x builds), and `expo-doctor` passes. _(free)_

## Data changes

Migration `0026`.

| Table             | Column                 | Type                                       | Notes                                                                                      |
| ----------------- | ---------------------- | ------------------------------------------ | ------------------------------------------------------------------------------------------ |
| (enum)            | `health_platform`      | `apple_health \| health_connect`           | new                                                                                        |
| (enum)            | `workout_input_method` | + `health_import`                          | an edit through `PUT /me/workouts/:id` writes `activity`, so the value means "as imported" |
| body_measurements | source                 | `checkin_source` not null default `manual` | the enum of spec 011 (`manual \| health_import`)                                           |
| workouts          | import_platform        | `health_platform` null                     | set on import, kept after an edit                                                          |
| workouts          | external_id            | text null                                  | the store's id; kept after an edit or a delete (AC14)                                      |
| workouts          | origin_name            | text null                                  | the app that recorded it ("Garmin Connect"), check length 1–60                             |
| workouts          | —                      | unique index                               | `(user_id, import_platform, external_id)` where `external_id is not null`                  |
| workouts          | —                      | check                                      | `input_method = 'health_import'` implies `external_id is not null`                         |
| daily_checkins    | source                 | (exists)                                   | documented as the source of `sleep_minutes`; stress and shift are always the user's        |

RLS: unchanged; users read only their own rows and every write goes through `apps/api`.

## API contracts

- `@pt/contracts`: `HealthPlatformSchema`; `RecordSourceSchema` (the values of `CheckinSourceSchema`);
  `HealthSleepDaySchema` (`localDate`, `minutes` 180–960, `endedAt`); `HealthWeightDaySchema`
  (`localDate`, `weightKg`, `measuredAt`); `HealthWorkoutSchema` (`externalId` ≤ 128, `localDate`,
  `startedAt`, `minutes` 5–600, `kind`, `activity`, `name`, `originName`); `HealthImportRequestSchema`
  (`platform`, `sleep` ≤ 31, `weights` ≤ 31, `workouts` ≤ 200, `deletedWorkoutIds` ≤ 200, `recordedAt`);
  `HealthImportResponseSchema` (written, skipped and held per type, `weightsIgnored` for `ed_soft_stop`,
  the targets change of the weight route); `HEALTH_IMPORT_LIMITS`. `WorkoutSchema` gains
  `importPlatform` and `originName`; `WeightEntrySchema` gains `source`; `WeightUpsertRequestSchema`
  accepts `source: 'health_import'` (a held weight confirmed by the user, AC11).
- `POST /me/health/import` → 200 / 400 / 401 / 403.
- `DELETE /me/health/imported` → 200 / 401 / 403.
- `@pt/core` (test-first), `health/`: `mainSleepByDay`, `dailyWeights`, `mapHealthWorkout` (a table per
  platform, from each platform's documented type list), `overlapsLoggedWorkout`, `planHealthImport`
  (the write rules, used by the API).
- `@pt/api-client`: `useHealthImport` (a mutation in the offline queue), `useDeleteImported`; the mock
  backend implements both.

## UI

- `settings/health.tsx` (Profile → "Salud conectada"). States: not available (web, Expo Go), Health
  Connect missing (Android), not connected, connecting, connected (last sync, what it brought, held
  weights, Desconectar, Borrar), syncing, error (retry), permission removed (Android).
- `lib/health/source.ios.ts` (HealthKit), `source.android.ts` (Health Connect), `source.web.ts`
  (nothing, or the scripted store of AC19 in the mock build): read samples and normalise them. A
  `useHealthSync` hook runs AC4 and keeps the anchors per user (cleared on sign-out, spec 003).
- The check-in card (AC9), the weight list (AC12), activities on Today, week and day (AC15): a small
  source line, no new screen.
- The one-time Today card (installed app only, dismiss for good).
- Native: `@kingstinct/react-native-healthkit` + `react-native-nitro-modules`, and
  `react-native-health-connect` (its Expo plugin is included) + `expo-build-properties`, installed with
  `expo install`; checked against their docs on 2026-12-16.
- i18n: `health.*` (screen, states, source lines, Today card, permission texts) in es and en.
- Mobile-first (360–430 px), light and dark, touch targets ≥ 44 px, screen reader labels on the source
  lines.

## Safety & edge cases

- **Readiness only ever removes volume** (spec 011): a short imported night can lighten today's session,
  never add to it. The 3 h floor (assumptions) keeps a watch left on the charger from doing it.
- **Weight keeps every rule of spec 003 and the safety rules** (fast loss, BMI, under-18), whatever its
  source; the 3 % hold covers shared scales. With `ed_soft_stop`, weight is neither requested nor
  accepted, and nothing in this feature talks about weight or losing it.
- **Minors** (`teen_limited`): the same import as everyone; no extra data type.
- **Typed values win**: an import never overwrites the user's sleep, weight or workout, and never
  resurrects a deleted check-in or a deleted imported workout.
- **Units**: kg and minutes internally; the libraries are asked for kg and the app converts at the UI
  edge (`core/units`).
- **Time zones and day start**: the local day is computed on the device with the profile's day start
  (spec 010 AC6); a sleep belongs to the day it ends in, a workout to the day it starts in.
- **Overlapping sources**: union of intervals for sleep; one workout recorded by two apps gives two store
  records, and the overlap rule of AC14 keeps the first one.
- **No calories burned, no steps**: counting exercise twice is what ADR 003 avoids.
- **Platform reviews**: Apple App Review rules on health data (no advertising use, no iCloud storage);
  the Play Console health apps declaration must match the three read types and the privacy policy.

## Out of scope

- Writing anything to Salud or Health Connect (workouts, weight, water, nutrition).
- Steps, active energy, heart rate, HRV, VO2 max, body fat, nutrition, water, cycle tracking.
- Background sync (D6) and more than 28 days of history.
- Watch APIs (Garmin, Polar…) and anything on the web (E10, ADR 007 layer 2).
- Linking an imported workout to a planned session (spec 013) or a routine session; records from
  imported workouts; turning an imported strength session into a gym session with sets.
- Sleep stages or sleep quality on screen.
- A warning when the user logs by hand over an imported workout.

## Open questions

- For the human: the App Review notes and the Play Console declaration texts; the privacy policy
  paragraph (with the lawyer of spec 022).
- For the professional reviewer (domain review of 2026-12-16):
  - The main-sleep rule: a 3 h gap splits the night, the longest block, no naps, the 3–16 h range
    (D20). A watch that dies mid-night while the phone records "in bed" still gives a short night:
    in-bed time that overlaps asleep samples is dropped whole.
  - Measured sleep is about 30–60 min shorter than reported sleep: the readiness thresholds of spec 011
    (300 and 360 min, 90 min below usual) were set for the chips, and `usualSleep` mixes both sources.
    Whether measured sleep needs its own thresholds, or a usual sleep of its own source.
  - In-bed time counted as sleep for a source without stages (sleep efficiency is about 85–90 %).
  - The first reading of the day for weight and the day start of spec 010 (an early reading may land on
    the day before with a late day start).
  - The 3 % hold with an old reference (D17): a tolerance that widens with the gap.
  - Whether short auto-detected walks and meditation count as workouts (week, water, readiness); a
    minimum length for imported walks.
- Answered in the core step: neither store has a padel type, so padel is never guessed; group classes
  are Health Connect's exercise class and boot camp, HealthKit's barre, step, cardio dance and water
  fitness (D13).
- Health Connect's default limit on reading data older than the first permission grant: confirm that 28
  days fit (client step).

## Progress

- [x] contracts · [x] db · [x] core · [x] api · [x] client · [x] ui · [x] e2e
- Decisions taken during implementation:
  - D1 (review, 2026-12-16): two imported copies of one workout from different apps keep the first one
    (AC14), as proposed.
  - D2 (plan, 2026-12-16): the check-in upsert gains `sleepSource` (default `manual`); the API keeps
    `health_import` only when the minutes are the imported ones stored for that day (AC9).
  - D3 (plan): a check-in whose only answer is an imported sleep is still due on Today, until the user
    answers stress or skips it (AC9).
  - D4 (plan): held weights, and the ones the user discards, live on the device (no server state), so a
    28-day read again does not ask twice.
  - D5 (plan): the 3 % hold is `weightNeedingConfirmation` of spec 003 as it is: the latest weight 1–7
    days before, the import's own earlier days included; without one, the weight is written.
    Replaced by D17.
  - D6 (plan): an undo of a deleted imported workout goes through the same `PUT` as an edit, so it
    becomes the user's (`activity`).
  - D7 (human, 2026-12-16): "Borrar los datos importados" starts from zero: imported rows the user did
    not change are removed for good (workouts and their tombstones included), so connecting again reads
    the 28 days again. A workout the user deletes one by one is never imported again (AC14).
  - D8 (human, 2026-12-16): weights keep their hard delete (spec 003): an imported weight deleted by
    hand may come back on a full read (connecting again, a reinstall, an expired Android token).
  - D9 (contracts): `CheckinUpsertRequest` and `WeightUpsertRequest` are the schemas' input types: the
    new source fields may be left out (an older app, a write queued before the update) and mean
    `manual`. The contracts file is `health-import.ts` (`health.ts` is the API status check);
    `RecordSourceSchema` and `HealthPlatformSchema` live in `record-source.ts`.
  - D10 (contracts): the request also carries `today` (as every write) and the response lists the dates
    and store ids written, skipped and held, plus `deleted` workouts (AC16); held weights carry
    `previousKg`. `DELETE /me/health/imported` takes `today` and answers with counts and the targets
    change. The export's workouts carry `externalId`.
  - D11 (db, 2026-12-16): migration `0026_health_import` applied on dev. `workouts_import_fields` checks
    that `external_id` and `import_platform` are set together and that `health_import` has a store id
    (`::text`, as `0018`: the enum value is added in the same migration). Lengths are checked in the
    database too (store id 1–128, origin 1–60).
  - D12 (core, 2026-12-16): in-bed time counts only where no source recorded asleep samples (an
    iPhone's in-bed next to a watch's asleep stages would add the awake time in bed). Weights are
    rounded to 0.1 kg like a typed weight.
  - D13 (core): types that are not workouts are not imported (HealthKit preparation and recovery,
    cool-down, transition, rest; Health Connect guided breathing). Every other type maps to a chip;
    sports without one keep their kind with the "Otro" chip and a name (`health.workoutNames.*`).
    Open question answered: neither store has a padel type, so padel is never guessed; group
    classes are Health Connect's exercise class and boot camp, HealthKit's barre, step, cardio dance
    and water fitness.
  - D14 (core): an imported workout is also skipped when it overlaps by half an imported one the user
    deleted (it would bring the workout back); a workout the user deleted that they had logged by
    hand does not block it. Imported rows count for the 10 workouts a day.
  - D15 (core): an imported sleep or weight is dated (`recorded_at`) by the end of the sleep or the
    reading, so a check-in or a weight the user saves that morning wins a conflict with a sync that
    was queued offline (spec 011 AC15, spec 003 AC20). Updating an imported sleep keeps the row's
    `recorded_at`.
  - D16 (api, 2026-12-16): one store call per sync (`importHealth`) locks the profile, reads only the
    request's days (workouts a day around them, and every row with one of its store ids) and writes
    with guards, so a write the user made meanwhile keeps its row. An imported workout gets the
    request's `recordedAt`; a store deletion leaves `recorded_at` as it was, so an edit made offline
    before still wins. "Borrar los datos importados" counts only rows that were live.
  - Domain review of the core step (2026-12-16), with the human's answers:
  - D17 (review + human): an imported weight is compared with the latest weight before its day,
    whatever its age, or else the profile weight; a held weight never becomes the reference, so a
    partner on a shared scale cannot take over the profile, the targets or the safety flags. A minor's
    (`teen_limited`) imported weights are all held for a tap (human).
  - D18 (human): imported workouts and weights do not count for the logging streak (spec 014) until
    the user edits them. "Añadir" on a held weight saves it as the user's (`manual`): it counts, the
    list shows no "Salud", and "Borrar los datos importados" keeps it (like an edited workout, D6). The
    weight route ignores `source: health_import` under `ed_soft_stop`; the app hides the held list then.
  - D19 (human): water (spec 023 AC2) on today or a later day: a logged session replaces only the
    planned ones of its kind, so an imported walk no longer hides tonight's football.
  - D20 (human): a night is no longer cut by a long awakening: blocks split only by gaps of 3 h or
    more, and a block sums its sleep (23:00–02:00 and 03:45–07:30 give 405 min). In-bed time that
    touches an asleep sample is not sleep either.
  - D21 (review): imports stop at 6 workouts a day, and the user's 10-a-day guard counts only their own
    workouts, so an auto-detected walk never blocks a gym session.
  - D22 (review): a check-in the user saves replaces one that holds only an imported sleep, whatever
    its device time. HealthKit's mind and body type is not imported (like guided breathing); track and
    field is a sport, not running. The store's app name never reaches an AI prompt.
  - Left for the client step (review): an incremental sync reads again every sample of the days it
    touched (from the evening before), so a night or a day's first weight is never summarised from a
    delta; sleep stages mapped explicitly. For the UI step: the check-in form tracks whether the sleep
    was touched; held weights hidden under `ed_soft_stop`. Known limit: a night or weight that
    disappears from the store, or a night that moves day after a time-zone change, stays imported
    until "Borrar los datos importados".
  - D23 (client, 2026-12-16): the import waits in the offline queue (scope `health`, retried on a
    network error or a 5xx, never after a 4xx). `registerHealthMutations(queryClient, api, events)`
    takes `imported` and `rejected` listeners, so the held weights and the counts reach the device's
    state (D4) also for a sync queued before a restart, which may be sent before any screen mounts;
    after a refusal the device must read the 28 days again (its anchors moved past the samples). A
    sync that wrote nothing refetches nothing; otherwise the lists it changed, the week logs and the
    review. The targets change of an imported weight shows the weight notice (AC12).
  - D24 (client): "Borrar los datos importados" needs a connection (never queued or retried, like
    "Borrar mis check-ins"); it shares the scope, so it runs after the imports already sent and none
    brings the data back. The mock backend applies the API's rules in `mock/backend.ts` (no separate
    file): `planHealthImport`, weight `source`, import-only check-ins, import fields kept on an edit,
    streak and 10-a-day guard without imported rows, store ids in the export; `MOCK_DB_KEY` v19.
  - D25 (UI part 1, native, 2026-12-16): `react-native-health-connect` 5.2.0, not 6.0 (it needs
    React Native 0.89; the app is on 0.88); `@kingstinct/react-native-healthkit` 16.2 with
    `react-native-nitro-modules`; `expo-build-properties` sets only the Android min SDK 26 (the
    compile and target SDKs stay Expo's). Both packages throw when imported without their native
    module (Expo Go): each source imports its package only once the module is registered, so the
    web and Expo Go show "unavailable" (AC1). The Health Connect plugin adds the permission
    rationale entries and its Expo module the permission delegate; the three read permissions are
    in `android.permissions`. HealthKit has no write text and no background delivery entitlement.
    The version is 0.2.0 (`runtimeVersion` follows it, AC20). Health Connect lets an app read 30
    days before the first grant: the 28 days fit without the history permission (open question
    answered).
  - D26 (core, 2026-12-16): the stores' values are normalised in `@pt/core` (`health/stores.ts`).
    A Health Connect sleep session is time in bed, and its sleeping, light, deep and REM stages are
    asleep (awake, out of bed and awake in bed are awake; an unknown stage says nothing).
    HealthKit's sources from Apple are named after the user's device ("Apple Watch de …"), so they
    show as "Apple Watch" or "iPhone"; Health Connect gives a package, so only the apps of a table
    (Garmin Connect, Strava, Samsung Health, Google Fit…) are named, any other shows no app.
  - D27 (core): after a delta, `healthRereadRange` reads again from 48 h before the earliest change
    and sends from its local day (within the 28-day window); `buildHealthImportRequests` makes the
    bodies, and more than 200 workouts or deletions go over several requests, days in the first. A
    Health Connect deletion does not say its type: every deleted id is sent, and only an imported
    workout with that id changes.
  - D28 (app): "Desconectar" also gives Health Connect its permissions back
    (`revokeAllPermissions`); HealthKit has no such call (the user does it in Salud). A sync that
    finds the device disconnected while it read sends nothing. The device state (`lib/health/state`)
    counts what the last sync brought across its requests (they share `recordedAt`).
  - D29 (UI part 2, 2026-12-16): "Salud conectada" (`settings/health.tsx`) shows every state of
    AC1–AC6: checking, unavailable (web and Expo Go), "Instalar Health Connect", not connected (what is
    read, what never is, "Conectar", refused or failed), connected (last read with `syncAgo` from
    `@pt/core`, what it brought, "Leer ahora", the offline queue, a refused import, "Permiso retirado"
    on Android, the Salud permissions note on iOS), the held weights ("Añadir" saves a manual weight,
    D18; "Descartar" sets it aside, D4; hidden under `ed_soft_stop`, the minor's text under
    `teen_limited`), "Desconectar" and "Borrar los datos importados" (confirmation, needs a
    connection, says what it removed). The Today card shows once, in the installed app only, until
    "Conectar" or "Ahora no". `Screen` takes `onRefresh`: pulling down on Today syncs and refetches
    the active queries. Consent v17 (AC18) and the export text name the import. Checked on the web
    mock build with the scripted store at 390 px (light, dark) and 1280 px, no console errors.
  - D30 (UI part 3, 2026-12-16): the source lines. A check-in's sleep and a weight do not store
    their store, so they are named after this device's (the connected one, else the platform's;
    "Importado" on the web), and a professional's client's imported sleep says "Importado". The
    check-in form shows "7 h 18 min · Salud" under the selected chip; "Guardar" sends
    `checkinSleepSource` (kept while the minutes stay, `manual` after a tap). On Today the card asks
    again for a check-in with only the imported sleep (D3, `checkinAnswered`) and opens again when a
    sync brings today's sleep after it showed. The day screen says "Sueño: 7 h 18 min · Salud"; the
    weight list marks "Salud"; `WorkoutRow` (Training, day), Today's training card and the workout
    screen say "Importado de Salud · Garmin Connect" (also to a screen reader), the week view
    "Correr 48 min (Salud)". An imported workout keeps its source line after an edit (it stays true).
    Checked on the web mock build at 390 px, light and dark.
  - D31 (E2E, 2026-12-16): "Borrar los datos importados" shows on "Salud conectada" whenever the
    device is not connected (it was only there right after "Desconectar", so a later visit could not
    delete what an earlier connection imported).
  - D32 (E2E): the full suite found two regressions. The mock's streak (spec 014) counted only
    weights with `source: 'manual'`, so a weight without a source (seeded rows) no longer counted: it
    now counts every weight that was not imported (absent means typed, as the contracts say). And a
    race of spec 013 that Today's extra work made frequent: "Empezar" on a planned gym session
    before the routine loaded opened an empty session; `usePlannedStart` now says `ready`, and the
    gym actions on Today and the day screen wait for it. Three voice journeys (spec 016) wait for the
    saved account before a cold navigation, as the other specs do.
  - E2E (`apps/e2e/tests/health.spec.ts`, 4 journeys with `__ptHealthFake`, AC19): the web without a
    store (AC1); connecting from Today's card, the first sync, a held weight added, the check-in
    keeping the imported sleep, the run and the weight marked (AC1, AC3, AC5, AC9, AC11, AC12, AC15);
    the next read by changes, a lost anchor reading the 28 days again, "Desconectar" and "Borrar los
    datos importados" (AC4–AC6, AC14); Android without Health Connect and a removed permission (AC2,
    AC5). AC7, AC8, AC10, AC13, AC16 and AC17 are covered by the core and API tests, AC18 by the
    contracts, API and E2E consent, AC20 by `expo config` and `expo-doctor` (D25).
  - First use on a real iPhone (2026-12-27): workouts arrived after "Conectar", the sleep was not seen
    anywhere. Three changes, with the human's request to be asked on every visit:
  - D33: HealthKit reports no change for the older samples of a type allowed after "Conectar", so they
    never came. "Leer ahora" reads the 28 days again, and so does the first sync of each day
    (`healthFullReadDue`), keeping the anchors' deletions (AC16). "Salud conectada" says what the store
    has in those days and warns when it has no night.
  - D34: Progress has a "Sueño" card (`sleepHistory` in core): the nights of 28 days with their source
    and the mean of the last 7 days. Until now a past night showed only on its day screen.
  - D35 (human): the "Conecta Salud" card is the first on Today, in both views, each time the app opens
    until it is connected; "Ahora no" hides it until the user comes back. It replaces the one-time card.
  - Left for the human: the iPhone and Android development builds (EAS) and the phone checks (the
    permission sheets read only, the first sync with real Salud and Health Connect data, the Health
    Connect rationale screen, pull-to-refresh on Today, a sync on return to the app, Expo Go showing
    "unavailable"); a read of the copy (es, en); the App Review notes, the Play Console health
    declaration and the privacy policy paragraph (Open questions); the professional review (Open
    questions); on production, migration `0026` and an EAS build of 0.2.0 (the runtime version
    changed: no EAS Update reaches 0.1.x builds).
