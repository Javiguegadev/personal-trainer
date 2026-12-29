# 042 — Entreno tab: the month, heart-rate zones and the workout screen

- Status: implemented (2026-12-29)
- Phase: redesign before E6 (`docs/plans/redesign-health-food.md`), last one, after spec 041
- Tier: free (no AI)

## Problem / user story

As a user who trains, I want the Entreno tab to let me start at once and then show me how my month is going, so
that I see my training as a whole and not as a long list.

Today the tab is buttons and 30 days of rows. What the watch measured (spec 040) is only visible by opening each
workout, on a screen that is an edit form.

## Assumptions (to confirm in the review)

- **Starting stays first.** Nothing goes above the proposal, the routine and "Empezar entreno".
- **The month describes, it does not score.** Figures of this period beside those of the one before, without
  percentage, arrow or colour, and no goal. A day without training is an empty circle, never a missed day.
- **The full history moves one tap away.** The tab keeps the last 5 workouts; the new screen has the 60 days the app
  keeps on the device.
- **A workout opens to be read, and "Editar" opens the form.** One tap more to edit; the effort, the most common
  change, is answered without it.
- **Zones are added up as time, without a target.** No "80/20", no "too much zone 3": that is training advice and waits
  for the professional review.

## Acceptance criteria

### The tab

- **AC1** — Given Entreno, then it shows, in this order: notices, the training proposal, the routine, start (or the
  session in progress) with the other ways to log, load, the month, zones, league and achievements, repeat, the last
  workouts, and the links to the week and the library. No feature of today's tab is lost. _(free)_
- **AC2** — Given a card without data, then it is one line that says how to fill it, or nothing where the user can do
  nothing about it (zones without a watch). _(free)_
- **AC3** — Given a phone 360 px wide, or a system text size of 1.3 or more, then no figure is cut; every graphic has a
  sentence for screen readers, and colour is never the only sign. _(free)_
- **AC4** — Given the load, then its card is the one of Today (spec 039 AC13–AC16), with the same figures, and opens
  `/training/load`. The effort question stays only on Today and on that screen. _(free)_

### The month

- **AC5** — Given the workouts, then `trainingMonth` in `@pt/core` returns, for the last 30 days (today included) and the
  30 before them: the number of workouts, their minutes and the days trained. _(free)_
- **AC6** — Given a workout in the first 7 days of the earlier period, then the card shows both periods ("12 entrenos ·
  9 h 40 min", "Los 30 días anteriores: 10 · 8 h 5 min"). Without one, that period is not complete: only this one is
  shown. _(free)_
- **AC7** — Given the last 5 weeks, Monday first, then the card shows a circle per day: filled when trained, empty when
  not, with an outline for today, and none for days to come. A tap on a day opens its day screen. The row of a week
  tells a screen reader the days trained. _(free)_

### Zones

- **AC8** — Given workouts of the last 30 days with zones (spec 040 AC11), then `zoneTotals` in `@pt/core` adds up the
  seconds in each, and the card shows them as one segmented bar with words and minutes, and "De {n} entrenos con
  zonas". _(free)_
- **AC9** — Given that card, then it says that the maximum is an estimate by age, and "¿Qué es esto?" explains the zones
  (spec 040 AC17). Beats per minute are left out: they may differ between workouts. _(free)_

### League and achievements

- **AC10** — Given a league, or a way to get one, then it is a card that opens "Ligas", with the rules of spec 024 (AC5,
  AC13). Given "Retos y logros" on, then a card shows the points and the last achievement, and opens "Logros", with
  the rules of spec 036 (AC13, AC17). They share a row when both show and there is room. _(free)_

### History

- **AC11** — Given workouts, then the tab shows the last 5 and "Ver todos", which opens `/training/history`: the 60 days
  by week, as today's list. Each row also shows the distance when there is one. _(free)_

### Workout screen

- **AC12** — Given a tap on a workout, then its screen opens to read: name, day and start time, source, then the figures
  there are: duration, distance, pace or speed, average and maximum heart rate, effort; then the zones, and the
  exercises with their sets. A missing value has no row. _(free)_
- **AC13** — Given a distance, then `paceOf` in `@pt/core` returns minutes per km for running and walking and km/h for
  cycling, or per mile in imperial units; other activities have none. _(free)_
- **AC14** — Given a workout without effort, then the screen asks "¿Cómo de duro fue?" with the four words of spec 039
  AC17; one tap saves it, with "Deshacer". With an effort, it shows its number and "Cambiar" opens the form. _(free)_
- **AC15** — Given "Editar", then the form of today opens in place (day, duration, effort, name, sets, "Borrar"), with
  the same rules (spec 009 AC19). "Cancelar" goes back to reading and changes nothing. A locked workout has no "Editar",
  and keeps its delete with confirmation. _(free)_

### Profiles, offline and access

- **AC16** — Given `ed_soft_stop`, then there is no load, month, zones, achievements, distance, pace, heart rate or effort
  question; the ways to log, the routine and the plain list stay. _(free)_
- **AC17** — Given a pregnancy, then the month shows only this period and there are no zones. Given a user under 18, then
  there is no heart rate and no zones. _(free)_
- **AC18** — Given no connection, then the tab, the history and a workout show the cached data and an effort is queued.
  Values of the watch that fail to load never block the workouts. _(free)_
- **AC19** — Given links that open Entreno or a workout today (Today, the day screen, the load screen, the voice command,
  notifications), then they still do. _(free)_
- **AC20** — Given the web mock build, then Playwright covers AC1, AC5–AC8, AC10–AC12 and AC14–AC18. _(free)_

## Data changes

None. No migration, no new permission and no consent change: everything shown is already stored and covered by consent
`v24`. The new figures are computed on the device and reach neither the AI provider nor a linked professional.

## API contracts

None. The tab reads the workouts (60 days cached), `GET /me/health/metrics`, the standing and the challenges as they are.

- `@pt/core` (test-first): `training/month.ts` (`trainingMonth`, `trainingCalendar`), `health/zone-totals.ts`
  (`zoneTotals`), `training/pace.ts` (`paceOf`).

## UI

- `(tabs)/training.tsx` in the order of AC1; new route `/training/history`; `training/workout/[id].tsx` split into a
  reading part and the form.
- Components: `MonthCard`, `DotCalendar`, `ZonesCard`, `AchievementsCard`, `WorkoutDetails`, `WorkoutForm`. `LinkCard`,
  `PartsBar`, `TrainingLoadTile`, `EffortQuestion`, `LeagueRow` and `WorkoutRow` are reused.
- States: loading (cards of the final size), no data, offline, error with retry.
- i18n: `trainingTab.*`, `training.workout.*`, in es and en. Existing test ids move with their components.

## Safety & edge cases

- More training is never better here: no goal for the month, no congratulation for a higher figure, no comment on a lower
  one. Rest days look neutral.
- Exercise can be part of an eating disorder: AC16 removes every total, not only the kcal.
- Zones and pace never come with advice. The estimated maximum is wrong for many people.
- Two workouts on one day count as two workouts and one day trained.
- A first import brings 28 days: AC6 hides the comparison until the earlier period is complete, and also while only this
  period has workouts of the watch (D1).
- A pace needs a workout imported from the watch (D2), at least 0.5 km and 10 minutes; a result outside 2–30 min/km, or 3–80 km/h, is not shown (a wrong
  distance).
- An edit of an imported workout makes it the user's (spec 027 AC15); reading it never does.

## Out of scope

- Load, zones or heart rate in the readiness, the proposals, the insights or an AI context.
- Goals per month, streaks of training days, distance totals, best paces, routes, maps, splits, heart-rate curves.
- More than 60 days of history; comparing zones between months.
- Changes to the live session, the routine, the leagues or the achievements themselves.

## Release

Only JavaScript. It starts from `feat/spec-041-health-tab` (PR #28). The distance and heart rate need the build 0.4.0 of
spec 040; without it the tab works and those rows do not show.

## Open questions

- Answered (2026-12-29): every workout opens to be read, and the tab keeps 5 workouts with the rest on their own screen.
- Professional review: the figures side by side without comment, the added-up zones, the limits of the pace, and whether
  `injury`, `high_training_load` or `low_bmi` should also hide the month.

## Progress

- [x] core (2026-12-29) · [x] ui (2026-12-29) · [x] e2e (2026-12-29, 198 of 198) · [ ] phone check
- Decisions taken during implementation:
  - D1 (domain review): no comparison when this period has imported workouts and the first 7 days of the earlier one have
    none. Connecting a watch records more; it would read as training more.
  - D2 (domain review): no pace for a workout the user logged, even with a distance from the watch: its minutes are typed
    and may cover another stretch. Known limit: an imported workout whose duration was edited. The full fix is to store the
    minutes of the recording, which needs a migration.
  - D3 (domain review): the pace needs 10 minutes, not 5, as the log keeps whole minutes, and it is labelled as an average.
  - D4 (domain review): the zones card says "entrenos con zonas", as a workout can have a heart rate without zones, and
    "¿Qué es esto?" says that very easy time is in no zone.
  - D5: an activity logged by hand shows its day without a start time: the log keeps the time it was written down at.
  - D6: an edit that waits for a connection keeps where the workout was imported from, so its start time and pace stay.
  - D7: without any workout, the tab shows one line in place of the load and the month.
