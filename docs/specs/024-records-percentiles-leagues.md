# 024 — Records celebrated, a percentile among users and strength leagues

- Status: approved (2026-12-08, with the human's answers to the draft)
- Phase: after the beta opened (request of 2026-12-08). Brings the leagues of E10 forward, without
  leaderboards (BLUEPRINT §7); the human sets its place against E7 and E6.
- Tier: free (no AI)

## Problem / user story

As someone who lifts, I want the app to celebrate when I beat my best weight in an exercise, to tell me
how I compare with other people of my sex, and to place me in a league that rises with my progress, so
that progress feels visible and motivating, without anyone seeing my numbers.

## Decisions taken with the human

- 2026-12-08 (request): every time a set's weight beats the exercise's all-time best, congratulate the
  user on a new record, show the percentage of users they are in, and distinguish leagues by
  achievements.
- 2026-12-08: **the percentile is a blend** of published strength standards and the app's own users,
  with more weight on the app's users as their number grows. It compares with **all** users (nobody
  sees who lifts what). For now, **synthetic test users** stand in for real ones. **Men and women are
  compared separately.**
- 2026-12-08 (review of the draft): **as many exercises as possible**, even with approximate data;
  a reference for two lifts only is not enough.

## Assumptions (approved with the spec)

- **Records already exist** (spec 009 AC10, AC14): heaviest weight and best estimated 1RM (Epley, sets
  of 1–12 reps) per exercise, computed from the logged sets, detected offline. This spec adds the
  celebration, the percentile and the leagues on top; the detection rules do not change.
- **What is compared: strength relative to body weight.** For each exercise, the user's best estimated
  1RM of the last 12 months, from sets of 1–10 reps (Epley's error grows above 10, LeSuer 1997; records
  keep 1–12), divided by their body weight on that day (the weight log entry closest to
  the date within ±30 days, else the profile weight). Published standards are expressed per body
  weight and sex, and the ratio makes a 60 kg and a 100 kg lifter comparable.
- **As many weight exercises as possible, in two layers.** Published population norms exist for few
  lifts, so the reference is a model, marked "aproximado" wherever it is not measured:
  1. **Anchor lifts, from data.** Per sex, a distribution of the ratio for adults who train, built
     offline by `knowledge-import` and reviewed by the professional: the lower and middle percentiles
     from general-population norms (ACSM / Cooper Institute: bench press and leg press, by sex and age
     decade), the upper percentiles from OpenPowerlifting (public domain: raw squat, bench press and
     deadlift by sex, a trained and competitive population, so it fills only the top of the curve).
     Anchors: bench press, back squat, deadlift and leg press.
  2. **Derived lifts, from ratios.** A curated table gives, for each other common weight exercise of
     the catalog (about 40 for v1: incline and close-grip bench, dumbbell bench and shoulder press,
     overhead press, front squat, hack squat, Romanian deadlift, hip thrust, barbell and dumbbell row,
     lat pulldown, curls, extensions, lunges…), its typical 1RM as a ratio of an anchor lift ("press
     militar ≈ 0,62 × press banca", "mancuerna en press inclinado ≈ 0,32 × press banca, por
     mancuerna"), with its source (published prediction equations where they exist, coaching
     references otherwise) and a confidence. A derived lift's reference is its anchor's distribution
     times the ratio. Strength Level and similar sites are not copied (their terms forbid reuse).
     Cable, machine and bodyweight-plus-load exercises vary by equipment: they are in the table only when
     the professional accepts a ratio. Any other weight exercise gets a percentile only from the app's
     users, once enough of them have done it (AC9). Reps-only, time and distance exercises get no
     percentile.
- **The reference distribution.** Per lift, sex and age band (from the general-population norms;
  derived lifts take their anchor's), the ratio at each percentile point (any set of points), stored in
  `strength_references` with source, license, version and `approximate`. The user's age band picks the
  row. The percentile of a ratio is interpolated between those points on a log scale; outside them it
  shows "menos del 5 %" or "más del 95 %". The wording says "de referencia", never "que entrenan", and
  a derived lift's percentile carries "aproximado".
- **The app's distribution.** Per lift and sex, the quantiles of each eligible user's ratio
  (`strength_cohorts`), recomputed when older than 24 hours on the first read (no cron needed at the
  beta's size), by sex (no age bands: the cohort would be too small). Eligible: 18 or older, no
  `teen_limited`, `ed_soft_stop`, `low_bmi` or `low_target_bmi` flag, comparisons on
  (AC13), the current consent, at least 2 sessions of that lift, and a ratio no higher than 1.5 × the
  reference's highest point (or, without a reference, 1.5 × the app's 95th percentile): a typo or a
  test entry.
- **The blend.** `P = w × P_app + (1 − w) × P_ref`, with `w = 0` below 50 users of that lift and sex
  and `w = n / (n + 500)` from there: 50 % weight at 500 users, 91 % at 5,000. Without a reference,
  `P = P_app` from 50 users; below that, no percentile. The constants live in `STRENGTH_LIMITS`.
- **Leagues from the percentile.** Six leagues: Bronce (< 20), Plata (20–39), Oro (40–59), Platino
  (60–79), Diamante (80–94), Élite (≥ 95). Each lift has its league; "Tu liga" is the league of the mean
  percentile of the user's best three lifts with a percentile (one or two count when that is all there
  is). Strength only: volume, frequency or streaks never raise a league (they could reward
  overtraining); badges for other achievements are E8 (points and achievements).
- **No visible drops.** The window is 12 months and the cohort moves, so a league can go down: the app
  never announces a drop, it only celebrates a rise.
- **Synthetic users in dev only.** A dev script creates about 400 synthetic users (half women, half men)
  through the Supabase admin API, with a profile and workouts whose ratios are sampled from the
  reference distribution, marked `profiles.synthetic = true`. The cohort includes them only when
  `STRENGTH_COHORT_SYNTHETIC=include` (dev); the script refuses to run unless the environment is dev.
- **The percentile can be computed offline.** The standing response includes, per lift, the blended
  lookup table (ratio → percentile), so a set in the live session gets its new percentile and league
  without coverage.

## Acceptance criteria

### The celebration

- **AC1** — Given a live session, when a completed set beats the heaviest weight or the best estimated
  1RM of a weight exercise done before (spec 009 AC10, AC14), then a celebration shows over the session
  for 3 s or until tapped: "¡Nuevo récord!", the exercise, the new value and the old one ("Press banca:
  82,5 kg · antes 80 kg"), a success haptic and a short animation. With "reducir movimiento" on, there
  is no animation. The rest timer starts and runs under it, and the set keeps its "Récord" badge.
  _(free)_
- **AC2** — Given a second record in the same exercise in the same session, then only the badge
  updates (one celebration per exercise and session). Given an exercise never done before, or a tie,
  then nothing is celebrated (spec 009 AC10). _(free)_
- **AC3** — Given a lift with a percentile (AC7), then the celebration adds "Ahora superas al 68 % de
  los hombres de referencia en press banca" ("de las mujeres" for women); given a league rise in that lift
  or in "Tu liga", then it adds "¡Subes a Oro!" with the league badge. Offline it uses the cached table
  (AC15). _(free)_
- **AC4** — Given a workout saved after the fact (spec 009 AC16), from a sentence (spec 012) or from a
  voice command (spec 021) with new records, when it is saved, then a toast says "Nuevo récord en press
  banca: 82,5 kg" (with "y 2 más" for several) and a tap opens the exercise. _(free)_
- **AC5** — Given the `ed_soft_stop` flag, then the record rules of spec 009 apply (no records for
  reps-only and time exercises) and no percentile or league line is shown anywhere. Given
  `teen_limited`, `low_bmi` or `low_target_bmi` (the ratio rises as body weight falls), then records
  and celebrations stay, with no percentile or league. _(free)_

### The percentile

- **AC6** — Given the sets of a lift, the weight log and the profile, then `strengthRatio` in `@pt/core`
  returns the best estimated 1RM of the last 365 days from sets of 1–10 reps, its date and the body
  weight used (the closest
  weight log entry within ±30 days of that date, else the profile weight), and the ratio rounded to
  0.01. _(free)_
- **AC7** — Given a ratio and a reference table, then `referencePercentile` interpolates on a log scale
  between the table's points (any points: deciles, quartiles…), and returns "below" or "above" the
  extreme points outside them; given the app's
  quantiles and `n`, then `blendedPercentile` returns the blend of the assumptions, rounded to a whole
  percent. Tests: `n = 0` → the reference alone; `n = 49` → the reference alone; `n = 500` → half and
  half; no reference and `n ≥ 50` → the app alone; no reference and `n < 50` → none. Given a derived
  lift, then its reference is its anchor's table times its ratio, and the result is marked
  `approximate`. _(free)_
- **AC7b** — Given the import, then every anchor and derived lift has a reference row per sex and age
  band, each derived lift points to an existing anchor with a ratio between 0.05 and 2.5, and a test
  lists the catalog's weight exercises left without a reference (so the gaps are visible). _(free)_
- **AC8** — Given the cohort job, then only eligible users count (assumptions): a 17-year-old, a user
  with `ed_soft_stop`, a user with `low_bmi`, a user with comparisons off, a user with one session of the lift and a ratio
  above the plausibility bound are each left out (a test each); synthetic users count only with
  `STRENGTH_COHORT_SYNTHETIC=include`. _(free)_
- **AC9** — Given a weight exercise without a reference done by fewer than 50 eligible users of the
  user's sex, then its card says "Aún no hay suficientes datos para compararte" and shows no league.
  _(free)_
- **AC10** — Given the exercise screen (spec 009 AC15) of a lift with a percentile, then a "Tu posición"
  card shows the percentile in words ("Superas al 68 % de los hombres de referencia"), the league badge, the ratio
  ("1,25 × tu peso corporal"), the date and weight of the best set, and "Cómo se calcula", which
  explains the estimated 1RM, the ratio, the blend ("comparado con estándares publicados y con 320
  hombres de la app") and that no one sees anyone's numbers. A derived lift shows "Aproximado" next to
  the percentile, and the explanation says it is estimated from its relation with the anchor lift
  ("calculado a partir del press banca"). _(free)_

### Leagues

- **AC11** — Given percentiles, then `leagueOf` returns the league of the assumptions (boundaries tested:
  19 → Bronce, 20 → Plata, 94 → Diamante, 95 → Élite), and `overallLeague` the league of the mean of the
  best three. _(free)_
- **AC12** — Given the Training tab, then a "Tu liga" row shows the overall league and opens "Ligas":
  each lift with its league and percentile, best first, the leagues and their thresholds, and the lifts
  without a percentile with the reason. Given no lift with a percentile, then the row says "Registra un
  ejercicio básico (press banca, sentadilla…) para conocer tu liga". _(free)_

### Privacy and settings

- **AC13** — Given Profile → Ajustes, then "Comparaciones con otros usuarios" (on by default) explains
  that the best marks and the weight are used anonymously and in aggregate; off, the user's data leave
  the next cohort computation and no percentile or league is shown. _(free)_
- **AC14** — Given any API response, then it carries only the user's own standing and the aggregate
  tables, never another user's value; a cohort below 50 users is never returned, and below 200 users
  its table stops at the 5th and the 95th percentiles (the extremes would be one person's value). The consent text
  names the anonymous aggregate use, and `CONSENT_VERSION` changes. The export includes the setting.
  _(free)_
- **AC15** — Given no coverage, then the "Tu posición" card, "Ligas" and the celebration of AC3 work
  from the cached standing (with "Actualizado el …"), and a new record updates them on the device.
  _(free)_

### Synthetic users

- **AC16** — Given the dev script (`pnpm --filter @pt/db seed:strength-cohort`), then it creates the
  synthetic users with workouts for every lift with a reference, idempotently (a second run changes
  nothing), refuses to run when the environment is not dev, and `seed:strength-cohort --remove`
  deletes them. _(free)_

## Data changes

| Table               | Column                     | Type                                             | Notes                         |
| ------------------- | -------------------------- | ------------------------------------------------ | ----------------------------- |
| strength_references | exercise_id, sex, age_band | uuid FK exercises `on delete cascade`, `sex`; PK | one row per lift and sex      |
|                     | quantiles                  | jsonb (`{ "10": 0.55, …, "90": 1.3 }`)           | ratio at each percentile      |
|                     | source_id, version         | uuid FK knowledge_sources, text                  | from `knowledge-import`       |
|                     | anchor_exercise_id, ratio  | uuid FK exercises null, numeric(4,3) null        | a derived lift                |
|                     | approximate                | boolean not null                                 | true for derived lifts        |
| strength_cohorts    | exercise_id, sex           | uuid FK exercises `on delete cascade`, `sex`; PK |                               |
|                     | n                          | integer                                          | eligible users                |
|                     | quantiles                  | jsonb (percentiles 1–99)                         | null when `n < 50`            |
|                     | includes_synthetic         | boolean                                          | true only in dev              |
|                     | computed_at                | timestamptz                                      | recomputed after 24 h on read |
| profiles            | compare_strength           | boolean not null default true                    | AC13                          |
|                     | synthetic                  | boolean not null default false                   | dev seed only                 |

RLS: `strength_references` and `strength_cohorts` are readable by any authenticated user (aggregates
only, no user ids); no write policies. One new migration. The references are imported, not migrated.

## API contracts

- Schemas to add to `@pt/contracts` (`strength.ts`): `STRENGTH_LIMITS` (window 365 days, weight
  window 30 days, ranking reps 1–10, minimum sessions 2, cohort minimum 50, full table from 200, blend
  constant 500, plausibility factor 1.5,
  cohort age 24 h, league thresholds), `LeagueSchema` (`bronze`, `silver`, `gold`, `platinum`,
  `diamond`, `elite`), `PercentileTableSchema` (ratio → percentile points), `StrengthLiftStandingSchema`
  (`exerciseId`, `name`, `bestE1rmKg`, `bestDate`, `bodyWeightKg`, `ratio`, `percentile` nullable with
  `below` / `above` the extreme points, `approximate`, `league` nullable, `cohort` `{ n, appWeight }`, `table` nullable,
  `reason` when null: `not_enough_data` | `no_reference`), `StrengthStandingResponseSchema` (`status`:
  `on` | `off` | `teen` | `ed_soft_stop` | `low_bmi`, `overall` `{ league, percentile, exerciseIds }` nullable,
  `lifts`, `computedAt`), `StrengthComparisonRequestSchema` (`enabled`). `ExportResponseSchema`: the
  setting.
- `GET /me/strength/standing?locale` → 200 / 401 / 403
- `PUT /me/strength/comparison` → 200 / 400 / 401 / 403
- `@pt/core` (`training/standing`): `strengthRatio`, `referencePercentile`, `appPercentile`,
  `blendedPercentile`, `percentileTable`, `leagueOf`, `overallLeague`, `recordCelebration(before,
set, standing)` (the beaten bests, the new percentile, a league rise), `cohortEligible`.

## UI

- The live session: the celebration overlay (AC1–AC3), with Reanimated and `expo-haptics`; reduce
  motion respected.
- The record toast after a save (AC4), from the existing summary and drafts.
- The exercise screen: "Tu posición" card and "Cómo se calcula" sheet (AC10, AC9).
- The Training tab: "Tu liga" row; `training/leagues` screen (AC12).
- Profile → Ajustes: "Comparaciones con otros usuarios" (AC13).
- League badges: six colours from `@pt/ui` tokens plus the name (never the colour alone), legible in
  light and dark.
- i18n (es reference + en): `records.*` (celebration, toast), `standing.*` (card, explanation, not
  enough data, men / women wording), `leagues.*` (names, thresholds, screen, empty state),
  `settings.compareStrength.*`, `consent.points.*`.

## Safety & edge cases

- **Max testing:** the percentile uses the estimated 1RM from sets of 1–12 reps; the explanation says
  there is no need to test a one-rep max.
- **Typos:** spec 009's "¿Seguro?" check of a 50 % jump stays; the plausibility bound keeps an absurd
  value out of the cohort (AC8), and a record that is not plausible gets no percentile line.
- **Eating disorders and compulsive exercise:** no comparisons with `ed_soft_stop` (AC5), and leagues
  never reward volume or frequency.
- **Minors:** no comparison for `teen_limited` users, and they are never in a cohort.
- **Body weight:** a lower body weight raises the ratio, so there are no comparisons with `low_bmi` or
  `low_target_bmi` (AC5) and those users are out of the cohort (AC8); no copy ever suggests losing
  weight to rank higher.
- **Injuries:** the celebration never pushes the next record ("¡a por más!"); it states the fact.
- **Privacy:** aggregates from at least 50 people, no names, no individual values, an opt-out (AC13,
  AC14); synthetic users never reach production (AC16).
- **Units:** weights in kg internally; imperial users see lb (`core/units`); the ratio has no unit.

## Out of scope

- Leaderboards with names, friends, following or sharing (E10, social).
- Achievements, points and badges other than leagues (E8).
- Age groups or masters adjustments; body-weight classes.
- Percentiles for reps-only, time or distance exercises (pull-ups, plank, running times).
- A cron job for the cohorts (recomputed on read until the scale asks for it).
- Celebrations for weekly or monthly totals.

## Open questions

- **Sources, checked on 2026-12-08:** OpenPowerlifting's data is in the public domain (its repository
  waives every right; attribution is suggested, not required) and covers the squat, the bench press
  and the deadlift of competitors. The ACSM / Cooper Institute norms (bench press, leg press) are in a
  book: quoting a few percentile values with the citation needs the license check. Published
  prediction equations between lifts (for example, bench press loads predicting assistance lifts,
  Journal of Human Kinetics 2017) are facts with a citation. Strength Level's tables are not used
  (their terms forbid reuse). The professional reviews every number and ratio.
- Professional review: the ratio table of the derived lifts and which machine or cable exercises get
  one, how the anchors join the general-population and the powerlifting curves, the blend constants (50, 500), the league thresholds, the 12-month window, the
  plausibility bound, the 1–10 reps range for the ranking, whether leagues are
  motivating or harmful for beginners (most start in Bronce).
- Legal check: the anonymous aggregate use under the existing consent (the spec changes the text and
  the version, with an opt-out); is an opt-in better for special-category data?
- Should the overall league use the best three lifts, or every lift with a percentile?
- Should the app's cohorts use age bands once they are large enough, as the reference does? (As the
  app's weight nears 0.91, older users are compared mostly with younger app users.)
- From the code domain review (2026-12-15), for the professional: the plain ratio favours lighter
  people (strength grows about with BW^0.67): allometric scaling or IPF GL points instead?; a lower
  rep cap (5–6) for the leg press, machines and isolation lifts, where Epley overestimates; "Tu liga"
  from the anchors only, or a lower weight for approximate lifts; hiding percentiles below about
  P10–P20 (league only), since the top of the curve is competitive lifters; a plausibility factor of
  about 1.2 × the 99th instead of 1.5 × the highest point; celebrating the heaviest weight only from
  2–3 reps (it nudges towards max testing); a 7-day average body weight instead of one reading.

## Progress

- [x] contracts · [x] db · [x] core · [x] data · [x] api · [x] seed · [x] client · [x] ui · [x] e2e
- Complete on 2026-12-15: AC1–AC16 covered by tests. The ratio, the reference and blended
  percentiles, the leagues and the eligibility (AC6, AC7, AC8, AC11) in
  `packages/core/src/training/standing.test.ts`; the celebration on the device, one per exercise, the
  rise and no drop (AC1–AC3, AC5) in `packages/core/src/training/celebration.test.ts`; the import's
  rows, anchors, ratios and gaps (AC7b) in `packages/db/src/knowledge/strength/{build,opl,mock}.test.ts`;
  the routes (200 / 400 / 401 / 403, the statuses, the reasons, the cohort minimum and D9's published
  points, only the user's own values, the export: AC5, AC9, AC13, AC14) in
  `apps/api/src/routes/me/strength.test.ts`; AC8 on the real SQL in
  `apps/api/src/store/strength-store.integration.test.ts`; the seed's plan, idempotence, `--remove`
  and environment guard (AC16) in `packages/db/src/scripts/strength-cohort-{plan,command}.test.ts`;
  the cached standing, the optimistic and queued setting and a set placed on the device (AC13, AC15)
  in `packages/api-client/src/strength.test.ts`; the journeys in `apps/e2e/tests/strength.spec.ts` (5
  tests: the live celebration with its percentile and rise, its 3 s and the second record without one,
  "Ligas" and "Tu posición" (AC1–AC3, AC10–AC12); the toast after a past session, a derived lift
  "Aproximado" and a lift without a reference (AC4, AC9, AC10, AC12); offline with reduced motion
  (AC3, AC15); the setting off and on (AC13); `low_bmi` (AC5)). Left for the human: add
  `DEV_SUPABASE_REF` to `.env` and run `pnpm --filter @pt/db seed:strength-cohort` on dev (AC16, D3),
  with `STRENGTH_COHORT_SYNTHETIC=include` in the API's dev env; the phone check in Expo Go (the
  celebration's haptic and spring animation, with "reducir movimiento" on and off, and with VoiceOver
  or TalkBack, where it stays until tapped; the toast; "Tu posición" and "¿Cómo se calcula?"; "Tu
  liga" and "Ligas" at 360 px; the setting); a read of the `records.*`, `standing.*`, `leagues.*` and
  `settings.compareStrength.*` copy in es and en; the professional review
  (`docs/knowledge/strength-review.md` and Open questions: the ratio table, the 17 machine and cable
  lifts, the sled factor of D6, the constants); the ACSM / Cooper license check (D4) and the legal
  check (Open questions); before merging, migration `0024` and `import:strength` on production
  (consent `2026-12-v15`), never `STRENGTH_COHORT_SYNTHETIC` nor the seed there.
- Done on 2026-12-15: contracts (consent `2026-12-v15`), db (migration `0024` applied on dev), core
  (`training/standing`, `training/celebration`), data (`import:strength` on dev: 730 rows, 73 lifts;
  17 machine and cable lifts wait for the professional; review in
  `docs/knowledge/strength-review.md`). Core went before data: the import uses `derivedQuantiles`.
- API done on 2026-12-15: `GET /me/strength/standing?locale&today` and `PUT /me/strength/comparison`
  (`routes/me/strength.ts`, `services/strength.ts`, `store/strength-store.ts`); the cohorts of the
  user's lifts are recomputed on read when missing, older than 24 h or computed with the other
  synthetic setting, and published only when `shouldRepublish`; nothing is read nor recomputed unless
  the status is `on`. `STRENGTH_COHORT_SYNTHETIC=include` (dev only: an error in production). The
  export has `strengthComparison` (null without a profile); the mock backend exports it too (mock DB
  `pt.mock-db.v17`, the E2E keys moved with it). Tests: the routes (401, 403, 400, 200, statuses,
  reasons, cohorts, D9, privacy) and the dev-DB test (`strength-store.integration.test.ts`: AC8 on the
  real SQL, a cohort published or only dated).
- Seed written on 2026-12-15 (`pnpm --filter @pt/db seed:strength-cohort [--remove]`,
  `src/scripts/seed-strength-cohort.ts`): 400 auth users `synthetic-024-NNN@example.test` through the
  admin API (confirmed, no password), each with a `synthetic` profile, the current consent and two
  sessions of each of its lifts (anchors by 60–90 % of them, any other lift by 30–55 %, at least 60
  users of each sex per lift). Each user has a latent percentile; a lift's ratio is the reference of
  their sex and age band at that percentile ± 10 points (`ratioAtPercentile` in `@pt/core`, the
  reference's first and last segments extended outside its points). Seeded, so every run plans the
  same people; a second run does nothing (it completes a user a stopped run left half way and renews
  an old consent). It drops the cohorts with `includes_synthetic` whenever it changes something, and
  `--remove` too. Tests: the plan (AC16, sampled percentiles around the reference's median, the
  checks of the tables), the actions of a run, the environment guard (D3). **Not run on dev yet**:
  `.env` has no `DEV_SUPABASE_REF` (the guard refused, as it should).
- Client done on 2026-12-15 (`packages/api-client/src/strength.ts`): `getStrengthStanding`,
  `setStrengthComparison`; one cached standing per locale, no day in the key, kept in the offline cache
  (AC15); `useStrengthStanding`, `useSetStrengthComparison` (optimistic, queued offline in the
  `strength` scope, undone and reported when refused), `useApplySetToStanding` (a completed set placed
  with `standingWithRecord`), `strengthDeviceContext` (the cached profile and today's body weight, for
  `effectiveStatus` and the celebration). Mock: `strength:snapshot` writes `mock/strength.json` (the
  anchor curves and the derived ratios; a test fails when it is out of date), the mock builds the
  standing with `buildStrengthStanding` as the API, with cohorts of 320 men and 180 women per anchor
  and 140 and 70 per derived lift; lifts without a reference have none (AC9).
  - D12. Writes that change the standing: a saved or deleted workout and a weight write refetch it; a
    profile save drops it (`resetQueries`) and fetches it again (sex, birth date or a flag can change
    the status). Offline, a queued weight keeps the cached standing and the device reads the flags and
    the body weight again (`effectiveStatus`, M3).
- UI part 1 done on 2026-12-15 (the celebration, AC1–AC3): `RecordCelebrationOverlay` over the live
  session (`Screen` takes an `overlay`), `useRecordCelebration` (every completed set of a live session:
  `liveCelebration` in `@pt/core`, a success haptic, then `applySetToStanding`), `LeagueBadge` with the
  six league colours of `@pt/ui` (`tokens.league`, AA tested; moved forward from part 5),
  `useStrengthText`, `nameInSentence` in `@pt/core`. Checked on web at 390 px (light, dark) and
  1280 px with reduced motion, no console errors; the training E2E still pass.
  - D13. "Once per exercise and session" is kept in the session (`LiveSession.celebrated`, action
    `markCelebrated`), so a reload or a restart in the gym never celebrates the same exercise again.
  - D14. The celebration is a card over a dimmed session, closed by a tap anywhere; with a screen
    reader it is announced and stays until tapped (3 s is too short to hear it). A one-rep set says
    its 1RM once (the same value as its weight). When "Tu liga" rises to the lift's new league, the
    badge shows once.
- UI part 2 done on 2026-12-15 (the toast after a save, AC4): `RecordToast` ("Nuevo récord en press de
  banca: 82,5 kg", "… de 1RM estimado" when only the estimate rose, "y 2 más"; a tap opens the first
  exercise) for 8 s (`lib/recordToast.ts`), in the footer of every tab with the voice undo
  (`useTabToasts`, which replaces `useVoiceUndoToast`); on Training a deleted workout's undo stays under
  it. `workoutRecords` takes several workouts and makes one record of an exercise on several cards;
  `savedWorkouts` gives the workouts of a command's writes (`useApplyVoiceCommand().apply` returns
  them). Checked on web at 390 px (light, dark), no console errors; the training, sentence and voice
  E2E pass.
  - D15. The toast follows a session saved from the `draft` slot in mode `manual` (a past session, a
    sentence draft, a planned session logged) and the gym workouts of a voice command, against the bests
    before the save. Not a live session (each set was celebrated) nor an edit of a saved workout (its
    own old sets are in the bests, and a first session would count). "Deshacer" of the command clears
    it.
- UI part 3 done on 2026-12-15 ("Tu posición", AC9, AC10, AC15): `StandingCard` on the exercise screen
  of a weight exercise, after "Tus récords": the percentile in words with the league badge and
  "Aproximado", the ratio, the best set with its date, the estimated 1RM and the body weight, "¿Cómo se
  calcula?" (the estimated 1RM without testing a max, the ratio, the blend by `appWeight`, a derived
  lift's anchor or a modelled reference, privacy), the reason instead of a percentile, and offline
  "Actualizado el …". `useDeviceStanding` (the cached standing and `effectiveStatus`) serves the card
  and part 4. Checked on web at 390 px (light, dark; anchor, derived, no reference, offline), no console
  errors.
  - D16. "Cómo se calcula" opens inside the card, as the targets card's "¿Cómo se calcula?" (spec 001),
    instead of a sheet.
  - D17. The card shows nothing with comparisons off or hidden (AC5, AC13) and for a weight exercise
    never done; a weight exercise done without a set of 1–10 reps in the last year says which sets
    count; sex `other` without a group (D5) gets "Elige con quién quieres compararte" with a link to
    Privacidad; a lift whose only sets are implausible asks to check them, without numbers.
- UI part 4 done on 2026-12-15 ("Tu liga" and "Ligas", AC12, AC15): `LeagueRow` on the Training tab
  (under "Registrar entreno pasado"; the badge, or "Registra un ejercicio básico…"), the
  `training/leagues` screen ("Tu liga" from the lifts it averages, the lifts with their league and
  percentile best first with "aproximado", "Sin comparación" with the reasons, the six leagues with
  their thresholds from `leagueRanges` in `@pt/core`, "solo miden tu fuerza", offline "Actualizado el
  …"); each lift opens its exercise. Checked on web at 390 px (light, dark), no console errors.
  - D18. Off, the row is hidden and "Ligas" says comparisons are off with a link to Privacidad; a
    safety status hides the row and "Ligas" says only that leagues are not available (AC5: no reason
    spelled out); sex `other` without a group (D5) gets a row that opens Privacidad.
- UI part 5 done on 2026-12-15 (the setting, AC13, D1, D5): `CompareStrengthCard` first in Profile →
  Privacidad: "Compararme con otros usuarios" (on by default) with the anonymous, aggregate use; off,
  what it means; for sex `other`, "Compararme con: Hombres / Mujeres"; "Pendiente de sincronizar" and a
  refused write said and undone. Signing out counts the queued strength writes too. Checked on web at
  390 px (light, dark): off hides "Tu liga" and "Tu posición", on brings them back.
- 2026-12-15: e2e. `apps/e2e/tests/strength.spec.ts` (5 journeys, about 1 min), users of 25 (the
  18–29 band) so the numbers do not depend on the day; the percentiles are the mock's, which builds
  the standing with `buildStrengthStanding` as the API (the live celebration at 56 % and the offline
  one at 61 %, the same as the server's 61 % once synced). The related suites pass (training,
  workout-sentence: 11/11).
  - D19. The reduced-motion path is rendered in the offline journey; that the card does not animate
    is left to the phone check (the web test cannot tell an animation from a static card).
- The human's answers (2026-12-08): as many lifts as possible with approximate data: anchors from
  general-population norms and OpenPowerlifting, about 40 derived lifts through a ratio table.
- Draft domain review (2026-12-08) applied: no comparisons with `low_bmi` or `low_target_bmi`; the
  reference limited to the lifts and age bands the source publishes, worded "de referencia"; the
  ranking from sets of 1–10 reps; tables cut to the 5th–95th percentiles below 200 users.
- Branch `feat/spec-024-strength-leagues`, from `feat/spec-023-water` (consent `2026-12-v14` and
  migration `0023` are there, not merged yet): this spec takes consent `2026-12-v15` and `0024`.
- Plan approved by the human on 2026-12-14: contracts → db (`0024`) → data (`knowledge/strength`,
  `import:strength`, `docs/knowledge/strength-review.md`) → core (`training/standing`, test-writer,
  domain review) → api → seed (`seed:strength-cohort`) → client (+ mock) → UI in five parts (the
  celebration; the toast after a save; "Tu posición" and its sheet; "Tu liga" and "Ligas"; the setting
  and the league tokens) → e2e (`strength.spec.ts`) → close.
- Decisions taken during implementation (D4–D6 chosen by the human on 2026-12-14):
  - D1. "Comparaciones con otros usuarios" lives in Profile → Privacidad (there is no "Ajustes"
    screen).
  - D2. Squat and deadlift have no general-population norm: the lower part of their curve is the bench
    press curve times OpenPowerlifting's median squat/bench (deadlift/bench) ratio by sex, so their rows
    are `approximate`.
  - D3. `seed:strength-cohort` needs `DEV_SUPABASE_REF` in `.env` (the human adds it) and refuses when
    the Supabase URL or the database URL do not name that project, or `APP_ENV` is not `development`.
  - D4. OpenPowerlifting's public-domain dump is downloaded (kept outside git) and a script computes
    the upper percentiles; the ACSM / Cooper Institute bench press and leg press values are typed from
    the reproduced tables, marked to be checked against the book (license pending).
  - D5. A user with sex `other` chooses the group to be compared with in the setting ("Compararme con:
    hombres / mujeres"); until then, no percentile, with a line that says so.
  - D6. The leg press reference is the Cooper Institute norm (a seated machine) times a sled factor
    for the 45° leg press of most gyms, `approximate`, flagged for the professional review.
  - D7. The join of the two curves: above the norm's 90th percentile the reference takes the shape of
    the upper half of raw powerlifters of the same sex and age band, scaled to meet the norm there
    (`k = norm P90 / OPL P50`; 95th = `k × OPL P75`, 99th = `k × OPL P95`). OPL's median bench of men
    18–29 (1.49) is the norm's 90th (1.48). The sled factor of D6 is 1.5, a placeholder.
  - D8. Dumbbell ratios are per dumbbell (the usual way to log them); the table marks each row's load.
  - Code domain review (2026-12-15) applied: M1, a set above the plausibility bound never ranks nor
    raises a league: the lift ranks with its best plausible set and carries `implausibleSet` (the card
    asks to check it); a lift with only implausible sets has reason `implausible`; the cohort counts each
    user's best plausible set. M2, the device ranks a set by its estimated 1RM, as the server, with
    today's body weight (a lower body weight alone raises nothing), and never announces a drop. M3,
    the device reads the cached profile's flags again and treats a body weight under the low-BMI
    threshold as `low_bmi` (`effectiveStatus`). The cohort is not split by age: the API gives the
    highest reference point over the group's bands. Minor: one `isPlausible`, non-weight lifts skipped
    in core, the real date on the device. Left for the UI and client steps: "1RM estimado" in the copy
    of an estimated record; `standingWithRecord` on every completed set; the cached standing dropped
    when the flags, the profile or a weight change. The strict consent version stays (a later consent
    change empties the cohorts until users accept it again).
  - D9 (human, 2026-12-15, after the domain review showed other users' ratios could be rebuilt from
    tables of every percentile): a cohort table publishes every 5th percentile from the 5th to the
    95th, values to 0.01, and the 1st and the 99th only from 1,000 users (AC14 said every point, the
    1st to the 99th from 200); a recomputed table is published again only when it crosses 50 users or
    n changed by 10 or more; below 50 users the standing reports n = 0.
  - D10 (human, 2026-12-15): `pregnancy` is treated like `low_bmi`: records and celebrations, no
    percentile or league (status `pregnancy`), out of the cohorts.
  - D11. `GET /me/strength/standing` also takes the device's `today` (checked within a day of the
    server clock, as the other routes): the 365-day window and the age band end on it, so a session
    logged after midnight in Spain counts at once. The cohorts recomputed on that read use the same
    day.
