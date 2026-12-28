# 038 — Food camera, result card and "Corregir"

- Status: approved 2026-12-28, implemented 2026-12-28; the phone check is left
- Phase: redesign, before E6 (`docs/plans/redesign-health-food.md`, part 038a)
- Tier: free
- Mock-ups approved by the human on 2026-12-28: https://claude.ai/artifact/BScv8SN4i7aLUhnDgb1TTW (private)

## Problem / user story

As a user, I want one camera for my plate, a barcode or a label, and a result I can fix by saying what is
wrong, so that logging a meal takes seconds and I trust what is saved.

Today the plate, the barcode and the label are three separate ways in, the plate leaves the app for the
system camera, and a wrong draft is fixed food by food.

## Acceptance criteria

All free.

**Camera (phone)**

- **AC1** — Given "Foto de la comida" in the **+** sheet, or the camera button of "Añadir comida", then one
  full-screen camera opens on "Comida", with a frame, one line of help, "Código", "Etiqueta", "Galería", a
  torch and a close button. "Escanear" opens the same camera on "Código".
- **AC2** — In "Comida" the shutter takes the photo inside the app, resized as today, and the draft starts at
  once. In "Etiqueta" it opens "Crear alimento" with the label being read (spec 006 AC14–AC17).
- **AC3** — In "Código" there is no shutter: a valid code is read by itself (spec 006 AC2) and opens the
  product. "Escribir el código" stays. Barcodes are read only in this mode.
- **AC4** — "Galería" picks a photo for "Comida" or "Etiqueta"; in "Código" it is not shown.
- **AC5** — "Buscar" and "Escribir" (the sentence of spec 007) are one tap away on the camera.
- **AC6** — The permission is explained before the system asks. Denied, or with a camera error, the screen
  offers "Abrir Ajustes", the gallery, the typed code, the search and the sentence.
- **AC7** — Offline, the plate and the label say they need a connection; "Código" still finds the foods kept
  on the device (spec 006 AC8) and the search still works.
- **AC8** — From a recipe (`pick`), the camera has "Código" and "Etiqueta" only. While planning there is no
  camera, as today (spec 013 AC5).
- **AC9** — On the web there is no live camera: the same choices show as buttons with the browser's picker
  and the typed code.

**Result**

- **AC10** — The draft of a photo or a sentence shows, in this order: the photo, the meal with its chips when
  it can change, the total kcal with protein, carbohydrate and fat, then the foods as rows with portion
  and kcal. `core` computes every total, and it changes with every edit.
- **AC11** — "Raciones" (½ to 5, in halves, starting at 1) multiplies every portion of the draft, for a plate
  eaten twice or shared. A portion that would pass the limit of a food (2000 g or ml) stops the stepper
  there and says so. What is saved is the final portion of each food.
- **AC12** — Editing, swapping, removing, adding a food, and the words not found work as in spec 007 (AC6 to
  AC8), with its marks "cantidad supuesta", "Probable" and "Revisa la cantidad".

**Corregir**

- **AC13** — "Corregir" opens a field (3–300 characters, with dictation where the device has it) for a
  sentence such as "eran dos huevos, sin pan". The app shows the draft changed by it, marks the rows that
  changed or are new, and offers "Deshacer" back to the previous draft.
- **AC14** — Only what the sentence says changes: the other foods keep their food, their portion and what the
  user had edited. Quick adds are never touched. The change is made of operations (set the portion, swap,
  remove, add) that `core` checks (test-first): an unknown row, a food the search did not return or a portion
  out of limits is dropped, and words with no food go to the "no encontrado" list.
- **AC15** — A sentence that asks for no change of the meal ("gracias", a question) leaves the draft as it is
  and says it was not understood. A model error or a time-out (20 s) keeps the draft and the sentence, with
  "Reintentar". Nothing is ever logged before "Añadir N alimentos".
- **AC16** — At most 20 corrections per user and UTC day, with their own counter and `ai_usage` feature
  `meal_correction`; the next one says the foods can be edited by hand. The global AI budget applies.
- **AC17** — The request holds the sentence, the rows of the draft (food, portion, words) and the locale. The
  photo is not sent again. Nothing is stored or logged; foods of another user are refused.
- **AC18** — The correction eval (`apps/api/evals/meal-correction/`, at least 60 Spanish cases: quantities,
  swaps, removals, additions, several at once, sentences that ask for nothing) passes before it ships: at
  least 90 % of the cases end in the expected draft, and at most 2 % change a row that was not named.

**Week in Comida**

- **AC19** — Comida shows the last 7 days as bars of kcal split in protein, carbohydrate and fat, with the
  target as a line and the average of the days with something logged. A tap on a bar selects that day. A day
  with nothing logged shows as empty, never as zero in the average. A day of only quick adds without macros
  shows its kcal in one neutral colour.
- **AC20** — The chart has a sentence per day for screen readers and a legend in words. Days over the target
  use no red and no warning.

## Data changes

None: no migration and no new column. `ai_usage.feature` is text; the new value is `meal_correction`.

## API contracts

- `@pt/contracts`: `MealCorrectionRequestSchema` (`text`, `locale`, up to 15 `rows`: `key`, `foodId`,
  `portion`, `mention`), `MealCorrectionReadingSchema` (the model's operations) and
  `MealCorrectionResponseSchema` (`ok` with `changes`, foods resolved, and `unresolved`; or `no_change`).
- `POST /me/food-log/drafts/correct` → 200 / 400 / 401 / 403 / 429 `ai_cap_reached` / 503 `ai_unavailable`.
- Claude Haiku 5.5 with the `search_foods` tool of spec 007. The prompt of spec 007 does not change, so its
  evals do not need another run.

## UI

- New: `FoodCamera` (`.tsx` for phones, `.web.tsx` for the buttons), `DraftSummary` (kcal, macros and
  "Raciones"), `DraftCorrection`, `FoodWeekChart`. `BarcodeScanner` and `PlatePhotoPicker` go away; the label
  photo inside "Crear alimento" stays.
- `/food/add?photo=1` opens the camera; `scan=1` opens it on "Código".
- States: permission not asked, denied, camera error, taking the photo, offline, preparing, corrected, not
  understood, cap spent. `es` and `en`, 360 px, large text, dark and light, Reduce Motion.
- The controls over the camera have an opaque ground, so they read on any picture.

## Safety & edge cases

- `ed_soft_stop` (spec 005 rules, `showsFoodNumbers`): no kcal, macros or totals in the draft, and no week
  chart. "Raciones" and "Corregir" stay, without figures.
- Pregnancy: totals without targets, so the chart has no target line.
- The note that a photo does not see oil, sauces or what is underneath stays above "Añadir".
- No score of the meal, no "good" or "bad" food (decision D6 of the plan).
- The camera stops when the app goes to the background or the screen closes; the torch goes off.
- Text in a sentence is data, never an instruction to the model.

## Out of scope

- Keeping the photo with the meal: 038b, with the consent of spec 040.
- A name for the dish given by the AI: it would change the prompt of spec 007 and need its evals again.
- Reading a barcode and a plate from the same photo; a video or several photos of one plate.
- New camera permission text (today it names the barcode and the label only): it is native, so it goes in the
  0.4.0 build of spec 040.

## Open questions

- The average of the week counts today while it is still incomplete (AC19): the human decides whether to
  leave it out.
- The weighed plates of spec 007 (AC14) are still needed to know how good the photo is.

## Progress

- [x] contracts · [x] core · [x] ai and eval cases (79, `eval:meal-correction:check` passes) · [x] api ·
      [x] client and mock · [x] ui: camera · [x] ui: result and Corregir · [x] ui: week chart · [x] e2e ·
      [x] paid eval · [ ] phone check
- Decisions taken during implementation:
  - D1: "Raciones" scales from the amount each food had when it was set, so going up and down comes back
    to the same portions. A count the log cannot hold (a quarter of an egg) becomes grams.
  - D2: a correction works on the portions as shown, with the rations applied. An edit by hand after it
    ends "Deshacer", so undoing never loses that edit.
  - D3: "el doble" comes from the model as a factor and `core` multiplies; the model never does the sum.
  - D4: the correction eval passed on 2026-12-28 on the first run (78 of 79 cases, 98.7 %; no row changed
    that was not named; 0.0005 USD a correction, median 1.4 s), so "Corregir" is shown. The miss: "una
    manzana" went to the not-found list.
  - D5: the chart stacks protein between carbohydrate and fat, the two closest colours for a colour-blind
    reader. Each item's kcal are shared by the energy of its macros, so the parts add up to the day.
  - D7 (domain review, 2026-12-28): a food said but not found takes the place of the row it corrects when
    the user finds it; "cantidad supuesta" stays until a quantity is said, and a guess of the model is
    marked; quarters become grams instead of rounding up; zero and amounts past the limits are dropped;
    "Corregir" says that amounts are the total eaten when "Raciones" is not 1; kcal no macro explains
    (alcohol, a quick add with only its protein) show as "Sin desglose".
  - D6: on the web the camera's modes are the same three segments, each with its buttons.
