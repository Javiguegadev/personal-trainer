# Plan: redesign, food camera and health panel

- Status: accepted on 2026-12-28; the human took every recommendation of D1–D7
- Inputs: the human's screenshots of PeakWatch (Today, Health, Workouts) and a store picture of Cal AI
  (scanner, result, progress); ADR 003, 004, 007; specs 003, 005–007, 011, 024, 027, 035, 036

The references give the idea, not the design: no copied icons, names, texts, illustrations or formulas.
The numbers below are proposals; each item becomes a spec (`feature-spec`) when its turn comes.

## What we take, adapt and leave out

| Reference                                          | In our app                                                                                                            |
| -------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Near-black screen, dark grey rounded cards         | The dark theme gets this look; the light theme stays and gets the same shapes                                         |
| Big number, small unit, one small graphic per card | A `MetricTile` with one figure, one state in words and one graphic; two per row, one per row with large text          |
| Floating glass tab bar                             | Same idea, with our **+** in the middle; opaque where the system has no glass                                         |
| Day at the top left, profile at the top right      | Same on Today; Profile leaves the tab bar                                                                             |
| "Sugerencia" card                                  | One line chosen by `core` rules from what the app already knows (no new AI call)                                      |
| Recovery, effort, sleep, training load             | Yes, from data we can explain; every figure opens a screen that says how it is computed                               |
| Full-screen food camera with modes                 | Yes: plate, barcode, label and gallery on one camera                                                                  |
| Result: photo on top, macros, "Fix results"        | Yes, on the draft of spec 007                                                                                         |
| Food labels floating over the photo                | Later at most: the model would have to place them, and a wrong place looks broken                                     |
| Health score of a meal (7/10)                      | No: a mark on each meal works against users at risk of an eating disorder. Neutral facts instead ("Alta en proteína") |
| Burned minus eaten kcal                            | No: `targets-v2` already counts training, so it would count twice (ADR 003)                                           |
| Biological age, Body Energy, stress from the watch | No: closed formulas we cannot source. Stress stays the check-in's answer                                              |
| Oxygen, breathing rate, wrist temperature          | No: they read as medical and change nothing in the app (principle 7)                                                  |

## Specs

### 037 Design system and navigation

- **First step: mock-ups of Today, Food camera, Result, Training and Health in dark and light**, for the
  human to approve before any screen changes.
- `@pt/ui`: new surfaces, larger radii, a scale of figures, a colour per area (food, training, sleep,
  recovery) checked for AA contrast and colour blindness.
- App components: `MetricTile`, `SectionHeader`, `ArcGauge`, `TickBar`, `SegmentBar`, `Sparkline`,
  `DotCalendar`, each with a no-data state and a screen-reader sentence.
- Navigation: Hoy · Comida · **+** · Entreno · Salud. **+** opens a sheet: food camera, search food,
  start a workout, log an activity, weight, water, voice. The microphone button moves into it.
- All the tabs move to the new frame, cards and buttons. Contents stay: no feature is lost.
- Only JavaScript (`expo-glass-effect` and `react-native-svg` are already installed).

### 038 Food camera

- (a) One full-screen camera (`expo-camera`) with "Comida", "Código", "Etiqueta" and "Galería", torch and
  shutter; "Buscar" and "Escribir" one tap away. It replaces the separate scanner and photo steps.
- (a) Result: photo on top, name of the meal, portions stepper, kcal and macros, the foods as rows to edit,
  swap or remove. "Corregir" takes a sentence ("eran dos huevos, sin pan") and prepares the draft again.
- (a) Week of kcal and macros as stacked bars against the target in Comida; hidden with `ed_soft_stop`.
- (b) The photo stays with the meal (backlog, 2026-11-27): Supabase Storage, export and deletion, consent.
- "Corregir" is a new model input: its own eval, paid, with the human's go-ahead. The weighed plates of
  spec 007 are still needed to know how good the photo is.

### 039 Today as a panel

- Order: suggestion → notices that need an answer (at most one open, the rest folded) → sleep and
  recovery → food → training load and today's plan → water and weight.
- Uses only data the app has: food log, check-in and imported sleep, workouts, plan, water, weight.
- Recovery starts as today's readiness (spec 011) in words, without a percentage.
- Load: minutes × effort (session RPE) of the last 7 days against the user's own usual week. A workout from
  the watch has no effort: the app asks for it with one tap.

### 040 More data from Apple Health and Health Connect

- Adds: sleep times and phases, resting heart rate, heart rate variability, and average, maximum and
  time in zones of each workout, with its distance. Summaries per day and per workout only, no raw samples.
- Changes ADR 007 (new ADR 010): it asked for a professional's rules before reading heart rate or HRV.
- Every value is optional: a watch that is not worn at night gives no phases or variability.
- **New permission texts, consent version, migration, privacy policy, App Review and Play declaration, a
  new native build (0.4.0).** The copy "Lo que nunca leemos: pasos, calorías y pulso" changes.

### 041 Salud

- The tab that replaces Progreso: last night (times, phases, interruptions, regularity), resting heart rate
  and variability against the user's own usual range, weight with its trend, sleep history. The weekly
  review and insights stay on it.
- Recovery gains heart rate and variability when there are at least 14 days of them; with less it keeps
  039's version and says what is missing. Never a diagnosis, never "train more".

### 042 Entreno

- History of 30 days against the 30 before, the month as dots, load, time in heart-rate zones, achievements
  and leagues as cards. "Start", the routine and the plan stay first.
- Detail of a workout from the watch: duration, distance, heart rate, zones, effort.

## Order

1. **037 → 038a → 039**: visible change, no new data, publishable by EAS Update.
2. **040 → 041 → 042**: one new build for all three.
3. **038b** with the consent of 040, so users accept a new text once.
4. Then E6 (payments), as planned.

Each spec closes as usual: `pnpm check`, E2E, web and phone check, es and en copy, large text and screen
reader. 039, 041 and 042 also need the professional review of their thresholds before other beta users.

## Decisions for the human

- **D1. Dark or light first?** Recommended: design for dark, keep both and the "Sistema" setting.
- **D2. Tabs.** Recommended: Hoy · Comida · + · Entreno · Salud, Profile at the top right, and Progreso
  inside Salud.
- **D3. Accent colour.** Recommended: keep our green; one colour per area only inside the graphics.
- **D4. Heart rate and variability before the professional review?** Recommended: read and show them as
  plain data; they do not change recovery or training until the review.
- **D5. Meal photos.** Recommended: keep them, off until the user turns it on, deleted with the meal.
- **D6. Meal score.** Recommended: none.
- **D7. Redesign before payments (E6)?** Recommended: yes, screens for payment come out in the new design.

## Risks

- Existing E2E journeys use the current tabs and buttons: 037 keeps the test ids, or moves them in one commit.
- A panel full of empty cards: a tile without data shrinks to one line that says how to fill it.
- The human's own screenshots show no sleep and no variability in PeakWatch either: before 040, find out
  whether Salud has those data on that phone.
