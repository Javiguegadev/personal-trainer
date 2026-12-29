# 041 — Salud tab: last night, recovery, heart and weight

- Status: approved (2026-12-29)
- Phase: redesign before E6 (`docs/plans/redesign-health-food.md`), after spec 040; ADR 010
- Tier: free (no AI)

## Problem / user story

As a user with a watch, I want one tab that tells me how I slept, how my heart values compare with my own usual
ones and where my weight is going, so that I understand my rest without comparing myself with anybody.

Today Salud is the old Progreso: a list of nights that open one by one, and the weight chart with every entry.
The phases and heart values of spec 040 are hidden inside each night.

## Assumptions (to confirm in the review)

- **The recovery level does not use heart values yet.** The plan wanted them to change it after 14 days, but D4 and
  ADR 010 wait for the professional review. So the recovery card shows the level of spec 011 and, under it, the two
  heart values against the user's usual range, and says that they do not change it. Today and the routine stay equal.
- **Only against the user's own days.** No population range, no good or bad, no warning colour.
- **"Lo habitual" is where 8 of 10 of the user's last days fall** (10th to 90th percentile). It can be explained in
  one sentence, but by design about 1 day in 5 is outside it, so being outside is never news: no notice, no push.
- **Regularity is a figure, not a score**: the usual times and how much they vary.
- **The tab shows summaries; the detail has its own screen**: sleep, heart and weight. The weight chart and its list
  move one tap away.

## Acceptance criteria

### The tab

- **AC1** — Given Salud, then it shows, in this order: notices that need attention, last night, recovery, weight, the
  streak with the weekly review, the challenge. No feature of today's tab is lost. _(free)_
- **AC2** — Given a card without data, then it is one line that says how to fill it, never an empty graphic. With no
  sleep in 28 days and a store that can be connected, that line offers to connect it. _(free)_
- **AC3** — Given a phone 360 px wide, or a system text size of 1.3 or more, then no figure is cut; every graphic has
  a sentence for screen readers, and colour is never the only sign. _(free)_

### Last night

- **AC4** — Given a sleep for today, then the card shows its hours, its source, when it started and ended, the phases
  as one bar with words and minutes, and the awakenings. Values the watch did not give have no row. _(free)_
- **AC5** — Given no sleep for today but one yesterday or the day before, then the card shows that night with its
  date, never as "Anoche". Given an older one, then "Sin datos de anoche" and the way to the history. _(free)_
- **AC6** — Given the card, when the user taps it, then `/health/sleep` opens. _(free)_

### Sleep screen

- **AC7** — Given `/health/sleep`, then it shows the last 28 nights as bars (a night without data is a gap, not a
  zero), the 7-day average and the list of nights, which open in place as in spec 040 AC15. _(free)_
- **AC8** — Given at least 7 nights with times in the last 14 days, then `sleepRegularity` in `@pt/core` returns the
  median time of falling asleep and of waking up, and the margin around each that holds 8 of 10 nights, never
  under 5 minutes. Times around midnight are compared as a clock: 23:50 and 00:10 are 20 minutes apart. _(free)_
- **AC9** — Given that result, then the screen says "Te duermes sobre las {a}, ± {n} min" and the same for waking up. Given
  a margin over 3 hours, it says that the hours change a lot instead. With fewer nights it says how many are missing. Given a user who works shifts or
  irregular hours, then nothing about regularity is shown. _(free)_

### Recovery and heart

- **AC10** — Given today's check-in, then the recovery card says the level and reason of spec 011, equal to Today's
  tile; a tap on them opens the check-in. Without one it says "Sin datos de hoy" with "Hacer el check-in". _(free)_
- **AC11** — Given resting heart rate or variability in the last 3 days, then the card shows the latest of each, with
  its date when it is not today's. _(free)_
- **AC12** — Given a value, then `usualRange` in `@pt/core` takes the 28 days before that value's day, without it, and
  returns the 10th and 90th percentile once at least 14 of them have a value; at least 3 bpm, or 10 % of the
  median for variability, to each side of the median. Variability uses only values of the same method. _(free)_
- **AC13** — Given that range, then the value says "Dentro de lo habitual en ti", "Por encima de lo habitual en ti" or
  "Por debajo de lo habitual en ti", with a mark on a bar that shows the range; the three look the same. With fewer
  days: "Con {n} días más con datos en 4 semanas sabremos lo habitual en ti". A value on the edge is inside. _(free)_
- **AC14** — Given the heart values, then the card says "De momento no cambian tu recuperación ni tu entreno". _(free)_
- **AC15** — Given a tap on a heart value, then `/health/heart` opens: for each, 28 days as dots over the band of the
  usual range, the latest value, how it is computed and the "¿Qué es esto?" of spec 040 AC17. Days without a value
  are gaps, and dots are not joined over them. _(free)_

### Weight

- **AC16** — Given weights, then the card shows the last one with its date, the 7-day average and weekly change, a
  90-day line and "Añadir registro", with the rules of spec 003 for protected profiles. A tap opens
  `/health/weight` with the range, chart, trend and list of today's tab, unchanged. _(free)_

### Profiles, offline and access

- **AC17** — Given a user under 18 or `ed_soft_stop`, then no heart value, screen link or "faltan días" appears; a
  direct visit to `/health/heart` goes back to Salud. Sleep stays. _(free)_
- **AC18** — Given a pregnancy, then heart values show without range, state or "faltan días". _(free)_
- **AC19** — Given no connection, then the tab and its screens show the cached data; an error with nothing cached has
  a retry, for its own card only. _(free)_
- **AC20** — Given links that open Salud today (Today's tiles, the challenge line, the assistant, the voice command),
  then they still do; the sleep tile opens `/health/sleep` and the weight tile `/health/weight`. _(free)_
- **AC21** — Given the web mock build, then Playwright covers AC1, AC2, AC5, AC7, AC9–AC13 and AC15–AC19. _(free)_

## Data changes

None. No migration, no new permission, and no consent change: consent `v24` (spec 040) already covers these
values. The usual range is computed on the device, never stored, and reaches neither the AI provider nor a linked
professional.

## API contracts

None. The tab reads `GET /me/health/metrics`, the check-ins and the weights as they are: the cached range (12 weeks back)
already covers the 28 days before any value shown.

- `@pt/core` (test-first): `health/usual-range.ts` (`usualRange`, `usualState`), `health/regularity.ts`
  (`sleepRegularity`), `health/latest.ts` (which night and which heart values to show, AC5 and AC11).

## UI

- `(tabs)/progress.tsx` keeps its path. New routes `/health/sleep`, `/health/heart`, `/health/weight`.
- Components: `LastNightCard`, `RecoveryCard`, `UsualRangeBar`, `RangeDotsChart`, `WeightSummaryCard`; `SleepCard` becomes
  the content of the sleep screen. `PartsBar`, `MiniBars`, `NightDetails`, `HealthHelp` and `WeightChart` are reused.
- States: loading (cards of the final size), no data, offline, error with retry.
- i18n: `healthTab.*`, in es and en. Existing test ids move with their components.

## Safety & edge cases

- No alarm for any value and no cause suggested ("estás enfermo", "estás estresado"): a watch can be wrong and the app
  cannot diagnose. "Por encima" and "por debajo" carry no advice, and never "train more".
- The range follows the user: a slow change over months is not detected, and the heart screen says so.
- A change of phone platform starts a new variability history (ADR 010); a new watch can move both values.
- Times are shown in the phone's current time zone, so nights before a trip look moved. Accepted; the median
  absorbs a few.
- Sleep under 3 hours is never imported (spec 027), so the bars show it as a gap unless the user typed it.
- Every threshold (percentiles, 14 days, minimum widths, 7 nights, 3 days) is provisional.

## Out of scope

- Heart values in the readiness, the load, the suggestion, a proposal, an insight or an AI context.
- Notices or push about any of these values; sleep goals, sleep score, naps, biological age, stress.
- More than 28 days of sleep or heart history; comparing phases with a "normal" percentage.
- The Entreno tab and the heart rate of workouts (042).

## Release

Only JavaScript, but it builds on spec 040, so it goes in the same native build 0.4.0. Its branch starts from
`feat/spec-040-health-data` (PR #27).

## Open questions

- Answered (2026-12-29): recovery stays as it is until the professional review.
- From spec 040: does Salud on your iPhone hold phases, resting heart rate and variability? If not, most of this tab
  shows its empty lines on your phone.
- Professional review: the usual range and its words, showing values without advice, the pregnancy rule, the
  regularity figure, and then whether and how the heart values may lower the recovery.

## Progress

- [x] core · [x] ui · [x] e2e (`health-tab.spec.ts`; full suite 192 of 192) · [ ] phone check (large text, 360 px, screen
      reader, real data of the watch)
- Decisions taken during implementation:
  - D1 (core): usual times and how much they vary are told in steps of 5 minutes, for a watch is not exact to the
    minute (AC8, AC9).
  - D2 (core): the heart screen keeps the latest value of the 28 days, with its date and compared with the days
    before it, when it is older than the 3 days of the recovery card (AC15).
  - Domain review of the core step (2026-12-29), all applied:
  - D3: the regularity tells the margin of 8 of 10 nights instead of the median distance, which said "0 min" to someone
    who sleeps 3 hours longer every weekend; over 3 hours there is no usual time (AC8, AC9).
  - D4: "Faltan {n} días" read as a countdown, but the window moves and may never fill: the text names the 4 weeks (AC13).
  - D5: the percentiles use the (n + 1)p rule, so 8 of 10 days are inside also with only 14 of them (AC12).
  - D6 (ui): how the usual range is computed is told once, at the end of the heart screen.
  - D7 (ui): with `ed_soft_stop` or a pregnancy the weight card has no line either, for a line is a trend (AC16).
