# 039 — Today as a panel

- Status: approved (2026-12-28)
- Phase: redesign before E6 (`docs/plans/redesign-health-food.md`), after specs 037 and 038
- Tier: free (no AI)

## Problem / user story

As a user, I want to open the app and see in one look how I slept, what I have eaten, how much I am
training and what is next today, so that I do not scroll through ten cards to find it.

Today is a list of full-width cards in the order they were built: the food card alone fills a phone, and
sleep, training, water and weight are below the fold. Up to seven cards that ask for something can pile up
above it.

## Acceptance criteria

### Order and tiles

- **AC1** — Given "Día", then Today shows, in this order: errors that need attention, the suggestion, one
  open notice, sleep and recovery, food, load and today's training, water and weight. "Semana" does not
  change. _(free)_
- **AC2** — Given a phone 360 px wide or more, then sleep and recovery share a row, and so do water and
  weight; with a system text size of 1.3 or more, every tile takes the full width and no figure is cut. _(free)_
- **AC3** — Given a tile without data, then it is one line that says how to fill it, never an empty graphic
  or a zero that was not measured. _(free)_
- **AC4** — Given any tile, then a screen reader hears one sentence with its title, figure and state; colour
  is never the only sign of a state. _(free)_

### Suggestion

- **AC5** — Given the day's data, then `todaySuggestion` in `@pt/core` returns at most one suggestion, the
  first that applies: (1) a workout in progress → "Continuar"; (2) a low or reduced readiness with training
  pending today → the reason of spec 011 and what changes; (3) load above the usual with training pending
  → "Llevas más entreno de lo habitual: hoy, mejor a ritmo suave"; (4) training pending today → its name
  and "Empezar"; (5) from 15:00, nothing logged to eat today → "Añadir comida". With none, no card. _(free)_
- **AC6** — Given a suggestion, then a tap opens the screen that does it, and "Ocultar" hides that kind until
  tomorrow, on the device; the next one that applies is not shown in its place. _(free)_

### Notices

- **AC7** — Given several cards that wait for an answer, then only the first is open, in this order: a
  professional's request or proposal, a finished menu or program, the weekly review, the training
  proposal, connecting Salud, notifications. The rest are behind "2 avisos más", which opens them in
  place. _(free)_
- **AC8** — Given a rejected write, a change of targets, a safety notice or no connection, then it is always
  visible and never folded or counted. _(free)_

### Sleep and recovery

- **AC9** — Given a sleep for today, then its tile shows the hours and minutes, its source and the last 7
  nights as small bars; a tap opens the "Sueño" card of Salud. _(free)_
- **AC10** — Given a check-in for today, then the recovery tile says "Buena", "Algo baja" or "Baja" with its
  reason (the levels of spec 011: normal, reduced, low), without a percentage. A tap opens the check-in.
  With an unknown readiness it says "Sin datos de hoy". _(free)_
- **AC11** — Given a check-in that is due (spec 011 AC1), then its card takes the place of the two tiles until
  it is saved or skipped. The several-day pattern notice and the shift notices stay below. _(free)_

### Food

- **AC12** — Given targets, then the food card keeps the ring, the kcal left, the macros and "Registrar
  comida", in less height; "¿Cómo va el día?", "Hoy entreno", "¿Cómo se calcula?" and the question to the
  assistant move to the Comida tab. No figure is computed differently. _(free)_

### Load

- **AC13** — Given the workouts of the last 35 days, then `trainingLoad` in `@pt/core` returns the last 7
  days (today included) and the usual week: the mean of the weeks with a workout among the 4 before them. The load of a workout is
  its minutes × its effort (1–10). _(free)_
- **AC14** — Given less than 80 % of the minutes of either period with an effort, then the comparison uses
  minutes in both periods and the tile says "Comparado por minutos". The two are never mixed. _(free)_
- **AC15** — Given a usual week, then the state is "Por debajo de lo habitual" (under 0.8 times), "Como
  siempre" (0.8 to 1.3) or "Por encima de lo habitual" (over 1.3). Given fewer than 3 of the 4 earlier
  weeks with a workout, then there is no state: "Aún no sé cuál es tu semana habitual". _(free)_
- **AC16** — Given the load tile, then it shows 7 bars, one per day, and a tap opens `/training/load`: the
  figures, the workouts that make them and how it is computed, in plain words, with what it does not
  tell (it is not a risk of injury). _(free)_
- **AC17** — Given a workout imported in the last 3 days without effort, then under the load tile the app asks
  "¿Cómo de duro fue?" with "Suave", "Medio", "Duro" and "Muy duro" (3, 5, 7, 9) and "Ahora no". One tap
  saves it, offline too, with "Deshacer". `/training/load` lists the others of the 35 days. _(free)_
- **AC18** — Given an effort added this way, then the workout keeps its source line, and the next sync neither
  duplicates it nor removes the effort. Like any edit of an imported workout (spec 027 AC15), it becomes the
  user's: "Borrar los datos importados" keeps it. _(free)_

### Today's training, water and weight

- **AC19** — Given today's training, then its card shows what is done, the session in progress or the next one
  with "Empezar". The planned hours of the week and what the user trains for move to Entreno. _(free)_
- **AC20** — Given the water tile, then it shows the litres over the target with one quick button and its undo;
  the other amounts, the hot-day chip and the user's own target are in the day's detail, one tap away. _(free)_
- **AC21** — Given the weight tile, then it shows the last weight, its date and one action, with the rules of
  spec 003 for protected profiles. _(free)_

## Data changes

None. No migration, and no consent change: nothing new is stored or sent to the AI provider.

## API contracts

None. The effort is saved with the existing `PUT` of a workout (spec 009 AC19).

## UI

- `MetricTile` and `MiniBars` in `apps/app/src/components`; the ring is spec 037's.
- `TodayNotices` (which cards wait, in order), `TodaySuggestion`; hooks `useTrainingLoad`, `useEffortAnswer`.
- Route: `/training/load`. States: loading (tiles of the final size), no data, offline (cached), error with
  retry.
- i18n: `today.suggestion.*`, `today.notices.*`, `today.tiles.*`, `load.*`, in es and en.

## Safety & edge cases

- `ed_soft_stop`: no load figures, state or effort question, and no food or training suggestion; food stays as spec 005 AC18
  and spec 017 say. Exercise can be part of the disorder.
- Pregnancy: the week's minutes without a state, and suggestion 3 does not apply.
- "Por debajo" is neutral: no warning colour and no invitation to train more.
- Load never changes targets, the routine or spec 031's proposal.
- A workout belongs to its `localDate`; an account with less history follows AC15; a workout without minutes
  does not exist (5 minimum). Two workouts on one day add up.
- Thresholds (0.8, 1.3, 80 %, 3 of 4 weeks, 15:00) are provisional until the professional review.

## Out of scope

- Heart rate, variability, sleep phases, and recovery computed from them (040 and 041).
- The new Salud and Entreno tabs (041, 042); cards that move to Entreno and Comida keep their look.
- Reordering or hiding tiles by the user, widgets, "Semana".
- An effort guessed from the heart rate or the type of workout.

## Assumptions

- Four words instead of ten numbers for a watch workout, so it is one tap on Today; the 1–10 scale stays when
  finishing or editing a workout.
- Comparing by minutes when efforts are missing makes the tile useful from the first day with imported
  workouts, which never carry an effort.
- It ships by EAS Update: no native module.

## Open questions

- Professional review: the load states and their words, suggestion 3, the four effort values, the usual week
  over trained weeks only, and whether `injury`, `high_training_load`, `low_bmi` or `low_target_bmi` should
  also stop the training suggestion or the load states.

## Progress

- [x] core · [x] ui · [x] e2e · [ ] phone check (Expo Go: large text, the tiles at 360 px, dark mode)
- 2026-12-29: full E2E 179 of 183; two tests reloaded before their writes were stored (fixed) and two failed
  only under the full load; the four files then passed 63 of 63 (three times each).
- Decisions taken during implementation:
  - D1: domain review (2026-12-28). A week off is not part of the usual week (AC13); with `ed_soft_stop`
    nothing suggests training (Safety); a workout of the same kind logged or imported today does today's
    training, and another kind does not; the effort question is refused in `core` for the profiles that
    see no comparison.
  - D2: up to 20 % of the minutes without an effort count at the mean effort of their period, so a missing
    answer does not look like less training (AC14).
  - D3: an activity of the typical week without days never makes "Hoy toca …" (AC5), as it is on no day.
  - D4: "¿Cómo se calcula?" and "¿Por qué este objetivo?" are on the summary of Comida (AC12).
