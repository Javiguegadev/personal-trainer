# 025 — Meal plans: a menu that meets the targets, from dishes with variants by goal

- Status: approved (2026-12-08, with the human's answers to the draft)
- Phase: parts (a) and (b) after the beta opened (request of 2026-12-08); part (c) is the meal plans of
  E7 (BLUEPRINT §3: Opus, premium). The human sets their place against E7 and E6.
- Tier: mixed. (a) the dish catalog and (b) the plan built by `@pt/core` are free; (c) the plan chosen by
  the AI is premium, with more AI on higher tiers later.

## Problem / user story

As a user, I want the app to propose what to eat in the coming days, with real dishes in the version
that fits my goal, in amounts that meet my calories and macros, so that I do not have to work out a
menu myself. As a paying user, I want that menu to be chosen with my tastes and habits in mind.

## Decisions taken with the human

- 2026-12-08 (request): recommendations of a meal plan that meets each person's targets, and predefined
  dishes and recipes with different variants by goal.
- 2026-12-08: **both**: a free plan built by `@pt/core` from the dish catalog, and an AI plan (Claude
  Opus 5.5, E7) for premium; later, the more a user pays, the more weight the AI has.
- 2026-12-08 (review of the draft): **Claude writes the dishes**: simple to cook, but good for the
  energy and macros each goal needs; the human and the professional review them.

## Assumptions (approved with the spec)

- **The dish catalog is our own content.** About 60 Spanish dishes for v1 (breakfasts, lunches,
  dinners, snacks), written by Claude for the app from catalog foods, so there is no license to clear.
  Simple: most in 30 minutes or less, at most 8 ingredients, common supermarket foods and basic
  techniques (plancha, horno, salteado, cocido, crudo); each built so its variants meet their intents
  (AC1) with whole foods. Each dish
  has a name and short steps in es and en, the meals it suits, the diets it fits (`omnivore`,
  `pescatarian`, `vegetarian`, `vegan`), its allergens (the 14 EU allergens), the preparation time
  and a `pregnancy_avoid` mark (following AESAN's advice: raw or undercooked meat, fish or eggs; raw
  cured meats such as jamón, chorizo or lomo unless frozen first; cold-smoked fish; pâtés and liver;
  unpasteurised cheese; raw sprouts; swordfish, shark, bluefin tuna and pike; alcohol). The
  professional reviews it before it ships.
- **Curated ingredients.** Catalog foods carry no allergen data today (empty means "no data", and spec
  020 shows none on purpose), so every catalog food used in a dish gets curated EU-14 allergen tags and
  an origin (`plant`, `dairy_egg`, `fish`, `meat`) in the foods CSV, with a mark that its tags are
  complete. A dish's allergens and diets are then checked against those tags and against the allergy
  dictionary run on the ingredient names (AC1).
- **Variants by goal.** Each dish has 1–4 variants: `balanced` (the base), `high_protein`, `light`
  (fewer kcal, same volume) and `energy` (more carbohydrate, for gain and performance). A variant is a
  catalog recipe: a `foods` row with origin `dish` and no owner, with `recipe_ingredients` (spec 020),
  so its values are computed by the code, and it can be searched, logged and planned like any food.
- **Preferred variant.** From the **applied** goal (spec 001: `low_bmi`, `low_target_bmi` or
  `teen_limited` turn a requested `lose` into `maintain`): `lose` → `light`; `gain` → `energy`; a
  `hypertrophy` or `strength` focus → `high_protein` (before the goal's variant when both apply); else
  `balanced`. `teen_limited` users never get `light` preferred, and `medical_condition` prefers
  `balanced` over `high_protein` (kidney disease may need less protein). The plan may use another variant of the same dish when it fits the day
  better.
- **The free plan is deterministic.** `buildMealPlan` in `@pt/core` fills the empty meal slots of the
  chosen days: it picks dishes by meal, diet, allergies, dislikes, time and variety, then scales each
  portion (0.5–2 servings, steps of 0.25) so the day lands within ±5 % of the kcal target and never
  below the calorie floor (`max(target × 0.95, floor)`), with protein between 90 % and 130 % of its
  target, carbohydrates within ±20 % and fat within ±20 % but never below the fat minimum of the
  targets (0.6 g/kg). The same inputs and seed
  always give the same plan. A day that cannot fit says by how much it misses.
- **Meal structure.** The form offers 3, 4 or 5 meals (default 4). The kcal split: 3 meals, breakfast
  30 / lunch 40 / dinner 30 %; 4 meals, breakfast 25 / lunch 35 / afternoon snack 10 / dinner 30 %; 5
  meals, breakfast 20 / mid-morning 10 / lunch 30 / afternoon snack 10 / dinner 30 %. A day that already has logged or planned food keeps it, and the plan fills only the other
  slots with what is left of the day's targets.
- **Variety.** A dish at most twice in the plan's days and never on two days in a row (breakfasts and
  snacks up to four times); a lunch and the dinner of the same day never share the main protein food.
- **Allergies are hard rules.** The profile's allergies are mapped to the 14 EU allergens by a
  dictionary in `@pt/core` (es and en synonyms: "lactosa" → milk, "frutos secos" → tree nuts and
  peanuts, "marisco" → crustaceans and molluscs…); a dish
  with a mapped allergen is never used. An allergy the dictionary does not know ("kiwi") excludes every
  dish whose ingredient names contain it, and the preview says it could only be checked by name. Diets
  are hard rules too; dislikes exclude dishes whose name or ingredients contain them.
- **Accepting writes the planner.** The plan becomes planned meal items of spec 013 (one bulk write,
  with "Deshacer"), each a dish variant with its servings; from there each is logged in one tap.
- **The AI plan (part c)** asks Claude Opus 5.5 to choose a dish variant for each slot, from the
  catalog through a `search_dishes` tool, with the user's tastes: the foods they log most, the dishes
  they rated (spec 026), dislikes, the time they have and a short preference text. The AI chooses, the
  code computes: `@pt/core` scales every portion and checks every hard rule; a pick that breaks one is
  replaced by the free plan's pick for that slot. The job runner for long AI tasks is decided in E7
  (BLUEPRINT §10).
- **More AI on higher tiers.** `PLANS` gains `mealPlanMode`: `core` (free), `ai` (the AI chooses dishes,
  part c). A later `ai_plus` (the AI may also compose a new dish from catalog foods, checked by the
  code) is out of scope; the field lets E6 map tiers without a new contract. In the beta every user has
  `core`, and `ai` once part (c) ships, with a cap of 1 plan a day.

## Acceptance criteria

### Part (a): the dish catalog

- **AC1** — Given the importer (`pnpm --filter @pt/db import:dishes`) and the curated dish CSVs, then
  each dish and its variants are stored, each variant as a `dish` food with its ingredients and values
  computed by `@pt/core` (spec 020), idempotently; a test fails when an ingredient of a dish has no
  curated tags, when a dish's allergens miss one of its ingredients' tags or one the allergy dictionary
  finds in an ingredient name, when a dish's diets do not match its ingredients' origins (`vegan` only
  `plant`; `vegetarian` no `fish` or `meat`; `pescatarian` no `meat`), or when a variant is
  not within its intent (`high_protein` ≥ 25 % of kcal from protein; `light` ≥ 20 % fewer kcal per
  serving than `balanced`; `energy` ≥ 50 % of kcal from carbohydrate). _(free)_
- **AC2** — Given the food search, then dish variants appear with their dish name and variant ("Pollo al
  curry · alto en proteína"), and can be logged and planned like any food. _(free)_
- **AC3** — Given a dish screen (`food/dishes/[id]`), then it shows the variants side by side (kcal and
  macros per serving), the ingredients of the chosen one, the steps, the time, the allergens, the diets,
  and "Añadir al registro" / "Planificar". _(free)_

### Part (b): the free plan

- **AC4** — Given the planner (spec 013) or the Food tab, when the user taps "Proponer menú", then a
  form asks for the days (the rest of this week, next week, or days picked from the plan horizon), the
  meals per day (3, 4 or 5), the time per meal (any, ≤ 15, ≤ 30, ≤ 45 min) and whether to use their own
  recipes too (spec 020), with the profile's diet and allergies shown read-only and a link to change
  them. _(free)_
- **AC5** — Given the form, when the user taps "Proponer", then `buildMealPlan` returns the plan in
  under a second on the device and the preview shows each day: its meals with dish, variant, servings
  and kcal, the day's totals against its targets (kcal, protein, carbs, fat), and any day that misses
  the tolerance with by how much. _(free)_
- **AC6** — Given the core function, then: the same inputs and seed give the same plan; every day
  within tolerance when the catalog allows it (fixtures of 10 profiles: 1,500–3,500 kcal, every diet,
  with and without allergies); no dish breaks a diet, an allergy or a dislike; variety rules hold;
  logged and planned food of those days is kept and counted. _(free)_
- **AC7** — Given the preview, then each meal offers "Cambiar" (three alternatives for that slot that
  keep the day within tolerance, best first) and "Quitar", and each day "Otra propuesta" (a new seed
  for that day only). Totals update at once. _(free)_
- **AC8** — Given "Añadir al plan", then the plan's meals become planned meal items in one bulk write
  (spec 013), the planner shows them, and "Deshacer" for 10 s removes exactly those items; offline the
  write is queued (ADR 005). Nothing is written before that tap. _(free)_
- **AC9** — Given a profile allergy the dictionary does not map, then the preview shows "Hemos
  comprobado «kiwi» solo por el nombre de los ingredientes" before "Añadir al plan". _(free)_

### Part (c): the AI plan (E7)

- **AC10** — Given a user whose plan has `mealPlanMode: ai`, when they tap "Proponer menú", then the
  form adds an optional preference text (≤ 200 characters, "cenas rápidas entre semana"), and the
  request goes to the AI with the minimal slice of the assumptions (no name, email, age or weight);
  the preview is the same as AC5, with a short reason per day ("Platos que repites a menudo"). _(premium)_
- **AC11** — Given the AI's picks, then `@pt/core` scales the portions and replaces every pick that
  breaks a hard rule or an unknown ref with the free plan's pick for that slot; the preview never shows
  a pick that breaks one. _(premium)_
- **AC12** — Given an AI failure (time-out, refusal, invalid output, the daily cap or the global AI
  budget of spec 018), then the free plan is shown with a line saying so, and the usage is recorded in
  `ai_usage` (`meal_plan`). _(premium)_
- **AC13** — Given the eval (`apps/api/evals/meal-plan/`, 50 profiles reviewed by the professional),
  then: 0 hard-rule violations after core, ≥ 95 % valid outputs, ≥ 90 % of days within tolerance, and an
  LLM judge scores variety and fit to the stated tastes ≥ 4 of 5 on average; the cost per plan is
  ≤ 0.10 USD. _(premium)_

### Safety

- **AC14** — Given the `ed_soft_stop` flag, then "Proponer menú" is not offered; the planner shows "Los
  menús propuestos no están disponibles ahora. Si quieres un plan, un dietista-nutricionista puede
  hacerlo contigo." _(free)_
- **AC15** — Given the `pregnancy` flag (pregnancy or breastfeeding), the app shows no targets (spec
  001), so "Proponer menú" is not offered; the planner says "Con embarazo o lactancia, las necesidades
  cambian: tu matrona o tu médico pueden ayudarte con un menú." Dishes marked `pregnancy_avoid` show "No
  recomendado en el embarazo" on their screen for everyone. Given `teen_limited`, then the plan uses the
  user's targets (never a deficit: spec 001) and prefers `balanced` variants. Given
  `medical_condition`, then it prefers `balanced` variants and the preview says to check the menu with
  the doctor or dietitian. _(free)_
- **AC16** — Given any plan, then no day's planned kcal is below `max(target × 0.95, floor)` and no
  day's fat below the targets' fat minimum, unless the day already has food that leaves less, and the
  preview never states a weight-loss promise. _(free)_

## Data changes

| Table         | Column             | Type                                                        | Notes                           |
| ------------- | ------------------ | ----------------------------------------------------------- | ------------------------------- |
| dishes        | id                 | uuid PK                                                     |                                 |
|               | key                | text unique                                                 | stable key from the CSV         |
|               | name_es, name_en   | text                                                        |                                 |
|               | steps_es, steps_en | text                                                        | short, numbered                 |
|               | meal_types         | `meal_type`[]                                               |                                 |
|               | diets              | text[] (omnivore, pescatarian, vegetarian, vegan)           | curated                         |
|               | allergens          | text[] (EU 14 tags, `en:milk`…)                             | curated; checked by AC1         |
|               | prep_minutes       | smallint, check 1–240                                       |                                 |
|               | pregnancy_avoid    | boolean not null default false                              |                                 |
|               | source_id, version | uuid FK knowledge_sources, text                             | "own content"                   |
| dish_variants | dish_id            | uuid FK dishes `on delete cascade`                          | PK (dish_id, variant)           |
|               | variant            | enum `dish_variant` (balanced, high_protein, light, energy) |                                 |
|               | food_id            | uuid FK foods `on delete cascade`, unique                   | the variant's `dish` recipe     |
| foods         | origin             | enum `food_origin` gains `dish`                             | no owner; `recipe_servings` set |
|               | diet_origin        | enum `diet_origin` (plant, dairy_egg, fish, meat) null      | curated for dish ingredients    |
|               | allergens_curated  | boolean not null default false                              | true: `allergens` is complete   |

RLS: `dishes` and `dish_variants` are readable by any authenticated user; no write policies. `foods`
keeps its policy (a `dish` has no owner, so it is readable like the catalog). No table for plans: an
accepted plan is planned meal items (spec 013), and a preview lives on the device. One new migration;
the dishes come with the importer.

## API contracts

- Schemas to add to `@pt/contracts` (`meal-plan.ts`): `MEAL_PLAN_LIMITS` (days 1–7, meals 3–5, kcal
  split, servings 0.5–2 step 0.25, tolerances, variety, preference text 200, AI cap), `DishVariantSchema`,
  `DishSchema` (with its variants as foods), `DishListResponseSchema`, `MealPlanRequestSchema` (`days`,
  `mealsPerDay`, `maxPrepMinutes`, `useOwnRecipes`, `seed`, `preference` for the AI),
  `MealPlanSchema` (days → slots → `{ mealType, foodId, dishId, variant, servings, portion,
snapshot }`, day totals, misses, notes), `MealPlanAiResponseSchema` (part c), `MealPlanModeSchema`
  (`core` | `ai`); `PLANS` gains `mealPlanMode`; `CappedFeature` gains `meal_plan`.
- `GET /dishes?locale&mealType&diet` → 200 / 401 / 403 (the catalog for the device, cached offline)
- `GET /dishes/{id}?locale` → 200 / 401 / 403 / 404
- Part (b) needs no route: the plan is built on the device from the cached dishes, targets and plan,
  and written with `POST /me/plan/meal-items` (spec 013).
- `POST /me/meal-plans/ai` → 200 (`MealPlanAiResponseSchema`) / 400 / 401 / 403 (not entitled) / 429
  (daily cap) / 503 (AI unavailable: the app falls back to part b) — part (c).
- `@pt/core` (`plan/meal-plan`): `preferredVariant`, `eligibleDishes`, `buildMealPlan(input, seed)`,
  `alternativesFor(slot, plan)`, `scalePortions(day)`, `allergyTags(allergies)`, `validateAiPlan`.
- `@pt/ai` (part c): `meal_plan` feature (Opus 5.5, effort decided by the eval), `search_dishes` tool,
  output schema with dish variant refs only.

## UI

- `food/dishes/[id]` (AC3) and dish results in the food search (AC2).
- "Proponer menú" from the planner and the Food tab → `plan/menu` form (AC4) → preview (AC5, AC7, AC9)
  with loading (part c: a wait in steps, as spec 019), error and offline states (part b works offline
  from the cache; part c needs coverage).
- i18n (es reference + en): `dishes.*` (variants, diets, allergens, steps, time), `mealPlan.*` (form,
  preview, misses, alternatives, accept, undo, unknown allergy, safety lines, AI fallback),
  `consent.points.use` (part c sends a summary to the AI provider).

## Safety & edge cases

- **Calorie floor and deficits:** the plan follows the user's targets, which already respect the floor
  and the maximum deficit (spec 001); AC16 keeps every day at or above the floor and the fat minimum.
- **Eating disorders:** no proposed menus with `ed_soft_stop` (AC14).
- **Allergies:** curated allergen tags on every dish ingredient, a dictionary for the profile's
  allergies and for ingredient names, a name check for unknown allergies with a visible line (AC9);
  traces are treated as allergens.
- **Pregnancy and breastfeeding:** no proposed menus (no targets with the flag); `pregnancy_avoid`
  dishes are marked (AC15).
- **Minors:** no `light` preference and never a deficit (AC15).
- **Medical conditions:** `balanced` before `high_protein` and a line to check with a professional
  (AC15).
- **AI:** the AI never computes a number and never bypasses a hard rule (AC11); the consent text is
  updated for part (c) and `CONSENT_VERSION` changes then.
- **Units:** portions in servings and grams or ml; imperial users see oz.

## Out of scope

- A shopping list (its own spec).
- `ai_plus` (the AI composing new dishes) and the tier prices (E6).
- Dish photos.
- Community recipes in the plan (spec 026 may add them later).
- Planning sessions or training together with meals (spec 013 already lets the user plan sessions).
- Cost per meal, seasonality, leftovers and batch cooking.

## Open questions

- Professional review: the 60 dishes and their variants, the kcal split per meal, the tolerances,
  the variant intents of AC1, the `pregnancy_avoid` list, the curated allergen tags and origins, and
  whether proposed menus could be offered with `ed_soft_stop` or `pregnancy` in some form (for
  example `balanced` variants without numbers).
- Part (c): the job runner (inline with a 60 s wait, or a queue: BLUEPRINT §10), the beta cap (1 a day
  is assumed), and whether the free plan should use the AI on a few days as a preview (BLUEPRINT §3
  says "Preview" for free).
- Should the allergy dictionary become chips in the profile (the 14 EU allergens plus "otra"), so
  nothing is checked only by name?

## Progress

- [x] contracts · [x] core · [x] db · [x] api · [x] client · [x] ui · [x] e2e · [x] ai (part c, E7) ·
      [x] eval (part c)
- Parts (a) and (b) complete on 2026-12-14: AC1–AC9 and AC14–AC16 covered by tests (AC1 and AC6 in
  `packages/db/src/knowledge/dishes/*.test.ts` on the real catalog, the rules in
  `packages/core/src/plan/*.test.ts`, the journeys in `apps/e2e/tests/meal-plan.spec.ts`). AC10–AC13
  are part (c), E7. Left for the human: the phone check in Expo Go (the dish screen's version cards
  at 360 px, the form's day toggles, the menu's "Cambiar" inline and its long scroll, the 10-second
  "Deshacer", AC5's "under a second" on a phone); a read of the `dishes.*` and `mealPlan.*` copy in
  es and en; the professional review (`docs/knowledge/dish-review.md` and the Open questions);
  before merging, migration `0022`, `import:foods` and `import:dishes` on production.
- Plan of part (c) approved on 2026-12-18 on `feat/spec-025c-ai-meal-plan` (from the spec 029 branch;
  no migration): contracts, core (`plan/meal-plan-ai.ts`), ai (`meal_plan`, Opus 5.5), api (`POST
/me/meal-plans/ai` starts a `meal_plan` job, spec 028), client, ui in two commits (the form, the wait
  and the preview; the "Tu menú está listo" card), e2e (`meal-plan-ai.spec.ts`), the eval (run only
  with the human's OK), close. The human's answers: the dishes go in the prompt as a compact list of
  those the user may eat, not a `search_dishes` tool (D31); the beta caps stay 1 a day on
  `beta_premium` and 5 on `beta_lab` (D32).
- 2026-12-18: contracts. `meal-plan-ai.ts`: `MEAL_PLAN_AI_LIMITS`, `MealPlanAiRequestSchema` (the form,
  `preference` ≤ 200, `locale`, `clientRequestId`), `MealPlanAiSliceSchema` (what the model sees, the
  job's snapshot: no name, email, age, weight, allergies or flags), `MealPlanAiOutputSchema` (loose:
  core checks it), `MealPlanAiResultSchema` (the job's result: the request, the plan, a reason per
  day, how many picks core replaced), `MealPlanAiSafetyResponseSchema` (a preference with a safety
  term: no job, the assistant's fixed reply, as spec 021 D8); error code `menus_unavailable`;
  `CONSENT_VERSION` `2026-12-v18` with the AI menu in `consent.points.use` (kept 30 days with the job).
- 2026-12-18: core (9baf25b: `mealPlanAiSlice`, `planFromPicks`, `mealPlanFromAi`, reasons screened),
  ai (1b793e8: `meal_plan` on Opus 5.5, effort medium, no tools, the job's signal and a per-call
  timeout), api (9204a18: `POST /me/meal-plans/ai`, 202 with the job, 200 safety, 400, 403
  `not_entitled` / `menus_unavailable`, 409 `job_running` with the job, 429). The server builds the
  plan's input as the device does, and the job's result carries the request so the device can do
  "Cambiar" and "Otra propuesta"; the request carries the device's `localDate`.
- 2026-12-18: domain review of core and the prompt applied. The human's answers on 2026-12-18:
  - D33: an allergy, an intolerance or a diet the preference names after a cue ("sin gluten", "alergia
    al marisco", "soy vegana", "sin carne") is a hard rule of that plan (`mealPlanPreferenceRules`,
    only ever stricter, only words that name an allergen: "sin pan" stays a taste); the result carries
    them for the device's changes and the preview asks to add them to the profile.
  - D34: a user's recipe with alcohol (its name, an ingredient's name, or an ingredient marked
    "Contiene alcohol") is never in a proposed menu, free or AI, for anyone.
  - D35: the AI picks keep the free plan's repeats per plan (a dish twice, a breakfast or snack four
    times); a pick past them is replaced. Days in a row are left to the model (the eval measures it).
  - D36: a preference that asks for less (an amount of kcal, fasting, skipping a meal, eating less, a
    deficit) keeps the targets; the preview shows "El menú sigue tus objetivos de cada día". No
    safety signal is recorded; for the professional review.
    Applied without a question, as the review's rules:
  - D37 (AC16, D6, D13): a day of the AI plan under its kcal floor or fat minimum, or over 110 % of
    the protein target with a medical condition, changes one dish at a time for the one that helps
    most; if it still breaks them and the free plan's day does not, it is the free plan's day.
  - D38: the reasons are screened with spec 008's and spec 015's reviewed lists plus weight, body,
    burning, purity, morality, appetite, health claims and number words; a day with a slot not taken
    from the model loses its reason; more than half the open meals without a usable pick is an
    invalid answer (the app shows the free plan, AC12).
  - D39: the frequent foods are only foods of the curated catalog, by their catalog names, never a
    name that tells an allergy, a condition ("sin gluten", a medical nutrition drink) or alcohol; a
    dislike that names an allergen is not sent (it is already a rule); user text cannot close the
    `<preference>` tag.
  - D14: `mealPlanAiSlice` is null with `ed_soft_stop` or `pregnancy`, so no data leaves even if a
    caller forgets the availability check; the app checks availability again before showing a job's
    result (UI step).
  - Consent v18 also names the user's recipes when the form asks to use them. The AI preview gets an
    "Orientativo" line (UI step).
    (cb69a82)
- 2026-12-18: client (cf5d505). `startMealPlanAi` (202 started, 409 `job_running` with the job, 200
  safety), `useStartMealPlanAi` (caches the job for `useAiJob`, reads the entitlements again, `/me`
  after a safety reply that raised a flag), `mealPlanAiStartFailure`, `mealPlanAiResultOf`. The mock
  runs `meal_plan` jobs in the API's order with a rule-based chooser, steps by the clock, and
  `pt.mock-meal-plan.v1` (`{ stepMs, fail }`) for the E2E.
- 2026-12-18: UI part 1. `plan/menu` with `mealPlanMode` `ai`: the form's "Con IA" part (the
  preference, ≤ 200 with its count, "Hoy te quedan N menús con IA", "Proponer con IA"); the wait
  (`MealPlanAiWaiting`) from the job's real step with "Cancelar"; the menu with a reason per day, the
  "Orientativo" line, the preference's rules with "Cambiar en tu perfil" (D33) and the restriction
  line (D36) (`MealPlanAiLines`); changes and "Añadir al plan" with `withPreferenceRules` and the
  job id (an `ai` container); the free menu with a line for the cap, the AI or budget unavailable,
  no connection, a plan without AI menus or any other failure (`mealPlanAiFallback` in the client,
  AC12); the assistant's fixed reply for a safety term. Checked on web at 390 px (light and dark)
  and 1280 px on the mock: the steps, the reasons, "Otra propuesta" dropping its day's reason, the
  container `ai` with its job seen, the fallback, the cancel, the cap, the safety reply then the
  AC14 line, "solo 1000 kcal" keeping the targets. Decisions:
  - D40. With no AI menus left today (the cached entitlements) the form says so and "Proponer"
    builds the free menu at once with the cap line, with no call; offline at the tap, the free menu
    with the connection line.
  - D41. The free menu shown in place of the AI's keeps the preference's rules (D33) and its
    restriction line (D36), read on the device with `readMealPlanPreference`: "sin gluten" holds
    whoever chooses the dishes.
  - D42. "Cancelar" waits for the job's id; a cancel that finds the job finished shows its menu; a
    cancelled job goes back to the form. A job that cannot be read (no connection) keeps running:
    the wait says so and offers "Ver el menú sin IA" (the job is not marked seen, so Today can offer
    it later).
  - D43. A day changed on the device ("Cambiar", "Quitar", "Otra propuesta") loses its reason (as
    D38). A finished job shown here, as its menu or as its fallback, is marked seen.
  - D44. `menus_unavailable` from the API reads `/me` again and shows the planner's line for the
    flag, or "Los menús propuestos no están disponibles ahora". The safety reply shows before the
    availability check, so a reply that raised `ed_soft_stop` keeps its resources and "No me
    refería a eso"; "Volver" then shows the AC14 line.
  - D45. The preview does not show how many picks core replaced (the eval reports it).
- 2026-12-18: UI part 2. Today's card (`TodayMealPlanJob`, from `mealPlanJobCard` in the client):
  "Preparando tu menú con IA" with the job's step and "Ver" while the menu this device asked for
  runs; then "Tu menú con IA está listo" ("Tienes una propuesta para 3 días…") with "Ver el menú"
  (`plan/menu?job=`), or "No hemos podido preparar tu menú con IA" with "Volver a intentarlo" (the
  form); "Descartar" marks it seen; nothing when menus are not offered (D14). The wait gains
  "Seguir en Hoy". Checked on web at 390 px, light and dark: leave the wait, the card runs, turns
  ready, opens the menu and goes; a failed job's card opens the form and goes. Decisions:
  - D46. The menu this device asked for is followed outside the screen (`lib/mealPlanJob`, in
    memory): Today polls it while it runs, so leaving the wait never loses it; after a restart the
    API's unseen list tells instead. The start is read as a promise, not `mutate`'s callbacks, so a
    wait left before the start answers still records the job. A cancelled job is marked seen and
    never shown on Today.
  - D47. `plan/menu?job=` opens a job's wait or its menu; a failed job, or one the API no longer
    has, shows the form with "No hemos podido preparar ese menú con IA" (its request is not on the
    device, so no free menu in its place).
- 2026-12-18: e2e. `apps/e2e/tests/meal-plan-ai.spec.ts` (7 journeys, 23 s): the preference, the
  wait's step, a reason per day, "Orientativo" and the "sin gluten" rule, the job's snapshot with
  the slice's keys only and no email (AC10), every day within tolerance, "Otra propuesta" dropping
  its day's reason, nothing written before "Añadir al plan", one `ai` container with the job, the
  job seen (AC10, AC11, D33, D43); the free menu in place of a failed AI with its line, no reason,
  "sin lactosa" kept and no milk dish (AC12, D41); the day's cap with no call (D40); leaving the
  wait, Today's card running then ready, the menu opened from it, a cancelled job never on Today
  (D42, D46); a failed job's card opening the form (D46); a safety term's reply then the AC14 line
  (D44); no AI part on the `beta` plan. The related suites pass (meal plans, plan containers,
  planner: 19 of 20; the planner's ed_soft_stop test timed out under the parallel run and passes
  alone, the known flaky reload).
- 2026-12-21: eval (1c798d0). `apps/api/evals/meal-plan.ts` runs the API's own code
  (`prepareMealPlanAi`, the `meal_plan` chooser, `mealPlanAiResult`) on the 50 profiles of
  `meal-plan/fixtures.ts` (40 es, 10 en) over the dev catalogs, checks every plan again apart from
  core, and asks an Opus 5.5 judge (effort low) for variety and tastes; `--check` runs without the model
  and runs the checker on core's free plans. The first run (with the human's OK) failed only on the
  judge's variety, 3.86: the most logged food on most days, the same base at lunch and dinner, the
  same pair twice; 14 plans had reasons the judge found untrue ("como te gusta" never said, "cinco
  minutos"). After the fix (066053f) the second run **passed** on 2026-12-21, `meal_plan` on Opus 5.5
  effort medium: 50 of 50 valid outputs, 0 hard-rule violations after core, 276 of 285 days within
  tolerance (96.8 %; the free plan 98.6 %), judge variety 4.62 and tastes 4.78, reasons untrue in 2
  plans, 25 of 1,129 picks replaced by core (2.2 %, in 10 plans), 265 of 285 days with a reason (1
  screened out, 19 dropped with a day core changed), 14 lunch or dinner dishes on two days in a row
  (most in the short lists of a vegan with a soy allergy and gluten and lactose free at 15 minutes),
  0.065 USD a plan (max 0.092), median 15.5 s, p90 22.5 s. Both runs cost about 9.6 USD. Decisions:
  - D48. The eval's checker counts the repeats per plan as broken only when the AI plan repeats more
    than the free plan of the same profile: with a short list no dish keeps them and core takes the
    cheapest break (D7); the free plan broke them on 3 profiles.
  - D49. The prompt caps a main protein food at lunch or dinner to about half the days, varies the
    base (rice, pasta, pulses, potatoes) within a day, forbids the same lunch and dinner pair twice,
    reads "mucha proteína" as the highest-protein dishes, and asks for a check before answering; a
    reason's claim must hold in the lists ("como pediste" for the preference, "que sueles comer" for a
    frequent food, "como te gusta" for a dish rated 4 or 5). Core also drops number words from two
    ("cinco minutos", "ten-minute") and "light" / "ligero" from the reasons (D38).
  - D50 (the human's answer, 2026-12-21; 02d2a72). The eval found a gap of parts (a) and (b): a
    dislike that names a food group was checked only by name, so "pescado" left every fish dish in
    the menu (profile es-21: hake, cod, salmon, tuna), and D39 withheld it from the model as "already
    a rule". Now a dislike that names a whole group (`dislikedGroup` in `@pt/core`: pescado, marisco,
    frutos secos, lácteos, carne, legumbres, and their English words, with or without an article)
    leaves out the group in the free and the AI menus and their changes: its allergen tags (fish;
    crustaceans and molluscs; nuts and peanuts; milk), its diet (carne: the pescatarian dishes) or its
    foods by name (pulses: lentejas, garbanzos, alubias…); own recipes by the names' allergens. A
    single food ("merluza", "leche") or a part of a group ("pescado azul", "carne picada") stays a
    dislike by name; "pescado" does not leave out the shellfish. The eval's checker checks the
    groups; with the fix es-21's list goes from 46 to 39 dishes, none of them fish. For the
    professional review: the group words and what each leaves out.
- 2026-12-21: close. Part (c) complete: AC10–AC13 covered (AC10–AC12 by the core, ai, api and client
  tests and `apps/e2e/tests/meal-plan-ai.spec.ts`, AC13 by the eval above). Left for the human: the
  phone check in Expo Go (the form's "Con IA" part and its count, the wait in steps and "Seguir en
  Hoy", the preview's reasons and lines, Today's card); a read of the `mealPlan.ai.*` copy in es and en
  and of the eval report (`apps/api/evals/meal-plan/reports/2026-12-21.md`, not in git: the reasons
  and a sample of menus); the professional review of the 50 eval profiles (AC13), D33, D36, D50 and
  the Open questions; on production, nothing new for part (c) beyond spec 028's steps (no migration;
  consent `2026-12-v18` ships with the code), plus parts (a) and (b)'s `0022`, `import:foods` and
  `import:dishes`.
- Plan of parts (a) and (b) approved on 2026-12-11 on `feat/spec-025-meal-plans` (from
  `feat/spec-022-professional-accounts`, so the migration is `0022`): contracts, core before db (the
  importer checks the dishes with core), db with the dish content in batches, api, client, ui in three
  commits (the dish screen; "Proponer menú" and its form; the preview), e2e (`meal-plan.spec.ts`),
  close. Part (c) waits for E7.
- 2026-12-11: contracts (8244401) and core (e87d2dc, domain review applied: D4, D6, D11–D15).
  Next, db: migration `0022` (`dishes`, `dish_variants`, `foods.diet_origin`,
  `foods.allergens_curated`, origin `dish` compared as text in the checks); a source "own content";
  `import:dishes` with the dish CSVs (about 60 dishes, es and en, variants as recipes of catalog
  foods) and curated allergen tags and origins in `foods.csv` for every ingredient used. CIQUAL
  values are not in git: commit a snapshot of the per-100 g values of the dish ingredients (Etalab
  licence, attributed) so the AC1 test (`checkDish` on every dish) and the AC6 test (10 profiles,
  7 days, on the real catalog: no misses, no variety breaks) run offline; the importer checks the
  snapshot against CIQUAL.
- 2026-12-11: db (de92b54). Migration `0022` applied on dev; `import:foods` and `import:dishes`
  run on dev (60 dishes, 213 variants, 1,040 ingredient rows; running it again changes nothing).
  14 breakfasts, 10 snacks and 36 lunches and dinners (13 meat, 10 fish, 5 vegetarian, 8 vegan), 97
  curated ingredients. AC1: every dish passes `checkDish` and the recipe limits
  (`dishes/catalog.test.ts`, with the AESAN pregnancy list). AC6 on the real catalog
  (`dishes/meal-plan.test.ts`): the 10 profiles fill 7 days with no misses and no variety breaks,
  under 50 ms a week. `pnpm --filter @pt/db dishes:snapshot` writes the snapshot
  (`dishes/ingredient-values.csv`) and `docs/knowledge/dish-review.md` for the professional read.
  Next, api.
- 2026-12-11: api. `GET /dishes?locale` (the whole catalog and a version, for the device's cache)
  and `GET /dishes/{id}?locale` (AC3), both behind the session and the consent (401, 403; 404 for
  an unknown dish), in `routes/foods/dishes.ts` with `services/dishes.ts` (a per-instance cache as
  the food catalog's) and `store/dish-store.ts`. The variants' foods join the food catalog cache
  (`listCatalog` reads origins `catalog` and `dish`, with their recipe counts), so they are found by
  `GET /foods/search` ("Tostada con huevo · alto en proteína", after a plain food of the same
  match: popularity 5), logged in quarters and planned like any food (AC2). Tests:
  `routes/foods/dishes.test.ts` (17) and `store/dish-store.integration.test.ts` (read-only, passed
  on dev: every dish, variant food and ingredient of the import). The list weighs 464 KB on dev
  (78 KB gzipped): the client keeps one locale in its offline cache. Next, client.
- 2026-12-11: client. `listDishes` and `getDish` on the client; `dishes.ts` (`dishesQueryOptions`,
  kept offline in one language and fetched again after 12 h; `dishQueryOptions`, read from the
  cached list when it has the dish; `dishesByFood`, a variant's food to its dish); hooks `useDishes`,
  `useDish` and `useMealPlanSources` (`/me`, dishes, food log, plan, weights and, when asked, the
  user's recipes), whose sources `mealPlanInputFrom` (`@pt/core`, with `mealPlanExisting`) turns into
  the plan's input or the reason none is offered. "Añadir al plan" needs no new client code:
  `acceptMealPlan` and its undo go through `useSavePlanChanges` (offline queue, AC8). The mock backend
  serves the 60 real dishes (D22), finds the variants in the user's search but not in the drafts
  (D20), and logs and plans them; a mock test builds 7 days for the default profile with no misses,
  accepts them and undoes them. Next, ui part 1 (the dish screen and the search results).
- 2026-12-14: ui part 1. A dish variant is tagged "Plato" in the food lists and "Plato · 4
  ingredientes" in its portion sheet, with its own grams hint (AC2); the sheet offers "Ver el plato"
  once the device has the dish catalog. `food/dishes/[id]` (AC3): the versions side by side (kcal and
  macros per serving, none with an eating-disorder signal), the chosen one's ingredients, the steps,
  the time and meals, the allergens (or "none of the 14") with "check the labels", the diets, and "No
  recomendado en el embarazo" on `pregnancy_avoid` dishes; loading, error with retry and a gone dish.
  Checked on web at 390 px, light and dark (D25, D26). Next, ui part 2 ("Proponer menú" and its form).
- 2026-12-14: ui parts 2 and 3, in one commit (the form is not usable without its preview).
  `mealPlanDayChoices`, `togglePlanDay` and `mealPlanDays` in `@pt/core` (the form's days, tested).
  "Proponer menú" in the planner (the week view, current and later weeks) and under the meals of the
  Food tab; with `ed_soft_stop` or `pregnancy` the planner shows the line of AC14 or AC15 instead.
  `plan/menu`: the form (AC4: days, meals a day with their names, time per meal, own recipes, the
  profile's diet, allergies and dislikes read-only with "Cambiar en tu perfil"), its loading, offline
  and error (with retry) states, then the proposed menu (AC5, AC7, AC9): each day with its meals,
  "Cambiar" (the alternatives inline), "Quitar", the totals against the targets, what a day misses
  by, "Otra propuesta", the notes first; "Añadir al plan" writes once and offers "Deshacer" for 10 s
  (AC8). Checked on web at 390 px, light and dark: 7 days, 25 meals, undo removes exactly them (D27–D30).
  Next, e2e (`meal-plan.spec.ts`).
- 2026-12-14: e2e. `apps/e2e/tests/meal-plan.spec.ts` (5 journeys, 15 s): a dish found by search,
  its screen, a version logged (input method `search`) and one planned from the dish opened alone
  (AC2, AC3, the AC15 mark); the form, the menu within tolerance every day, "Cambiar", "Quitar",
  "Otra propuesta" on one day only, nothing written before "Añadir al plan", one write of 14 meals
  and "Deshacer" (AC4–AC8); "lactosa, kiwi": the by-name note and no milk or kiwi dish (AC6, AC9);
  no menus with `ed_soft_stop` (AC14) or in pregnancy (AC15). The related suites pass (planner,
  food, recipes, feedback: 19/19).
- Draft domain review (2026-12-08) applied: curated allergen tags and origins for every dish ingredient
  (the old check could never fail), no menus with `pregnancy` (no targets), AESAN's
  `pregnancy_avoid` list, the calorie floor and fat minimum per day, the variant from the applied goal,
  the 3- and 5-meal splits, `balanced` first with `medical_condition`.
- Decisions taken during implementation:
  - D1 (user's answer 2026-12-11). The food log takes servings in quarters (`servingsStep` 0.25), so a
    plan's portion of 1.25 servings is a planned item in servings; the stepper and the AI drafts keep
    steps of 0.5 (`servingsInputStep`).
  - D2. A plan's day is `MealPlanDay`: its slots, the meals kept (logged or planned food already
    there), what they bring, the targets, the totals and the misses; notes say an allergy checked by
    name, a medical condition, or a meal no dish fits. Part (c)'s schemas come with part (c).
  - D3 (user's answer 2026-12-11). With "usar también mis recetas", an own recipe may fill any meal
    where 0.5–2 servings fit the meal's share of the kcal; it has no meal types, diets or time.
  - D4 (user's answers 2026-12-11, the second after the domain review). Own recipes are checked by
    name (the recipe's and its ingredients', through the dictionary) against the allergies, the diet
    (words of meat, fish and seafood, dairy, egg and honey; "vegetal" or "vegano" in a name says none)
    and the dislikes. With an allergy or a diet other than omnivore, the preview says "Tus recetas se
    han comprobado solo por el nombre".
  - D5. The profile's "otras restricciones" (religious, ethical) are not checked; the preview lists
    them ("No hemos comprobado: halal").
  - D6 (domain review). Stricter than "prefers": a profile that gets no deficit (`NO_DECREASE_FLAGS`:
    a minor, a low BMI or target BMI) never gets `light` variants and its day never lands under its
    kcal target (the band is target to +5 %, not −5 %); `medical_condition` never gets
    `high_protein` variants.
  - D7. The search is greedy per day in a seeded order; when it misses or has to break a variety rule
    (no dish keeps them), it tries again with up to 7 seeds derived from the user's and keeps the
    attempt that breaks the fewest rules, then misses the fewest days; a forced break takes the
    cheapest one (a dish once too often before a dish on the next day, before the same main protein
    at lunch and dinner). Still deterministic. The portions of the kept attempt are chosen among all
    combinations (at most 7⁵ a day).
  - D8. "Cambiar" offers one alternative per dish (its best variant), those that keep the day within
    tolerance first; when the catalog cannot keep it, the best ones still show with their misses.
  - D9. "Quitar" leaves the other portions as they are; the totals and misses update.
  - D10. `PLANS` stays the caps of the AI features; `MEAL_PLAN_MODES` (`beta: core`) holds who chooses
    the dishes. `CappedFeature` gains `meal_plan` with part (c).
  - D11 (domain review). Allergy words typed in the profile are read without their negation: "sin
    gluten" or "no lactosa" as an allergy means gluten and milk. An allergy with words the dictionary
    does not read ("huevo y kiwi") maps what it reads and is also checked by name. In a food name only
    the regulated claim "sin gluten" removes an allergen; "sin leche" keeps milk (traces count). The
    dictionary covers the legal wording ("frutos de cáscara"), APLV, anisakis and common dishes
    (tortilla, hummus, salsa de soja, bollería, natillas).
  - D12 (domain review). A profile diet "other" filters nothing; the preview says so.
  - D13 (domain review, KDIGO). With `medical_condition` protein aims at its target and stays at or
    under 110 % of it.
  - D14 (domain review). Every core entry point (`buildMealPlan`, `replanDay`, `alternativesFor`,
    `acceptMealPlan`) refuses `ed_soft_stop` and `pregnancy` itself; `acceptMealPlan` checks the
    hard rules again with the profile of the tap and skips (and counts) what no longer fits.
  - D15 (domain review). `DishSchema.names` carries the dish's and its ingredients' names in es and
    en for the name checks; AC1 also reads the dish's names and steps ("rebozar en pan rallado"); a
    `light` serving weighs within ±10 % of the `balanced` one ("same volume"). Curation: honey and
    other non-flesh animal foods take the origin `dairy_egg` (not vegan).
  - D16. Dish steps are `text[]` (one step per item), es and en with the same count; the CSV
    separates them with `|`.
  - D17. A variant is a catalog food of origin `dish` with one serving ("1 ración"): quantities in
    the CSV are for one person, meat and fish raw, grains and legumes cooked or canned. The
    `balanced` food takes the dish's name; the others add a suffix ("· alto en proteína",
    "· ligero", "· energético"; en "· high protein", "· light", "· high energy").
  - D18. Curated foods carry traces as allergens (the label's "puede contener"): wholemeal bread
    gluten and sesame, rice cakes sesame, nuts peanuts, sliced turkey milk and soy, curry mustard and
    celery, frozen prawns sulphites. Plain soy yogurt is curated with soy and milk (traces); the
    dictionary has no exception for "yogur de soja", so no dish names it without milk.
  - D19. Dishes avoid foods the dictionary or the safety rules would flag without need: raisins
    (sulphites), raw sprouts, stock cubes, wine and vinegar, chia, lentil pasta ("pasta" reads gluten).
  - D20. The AI drafts of a meal (spec 007 sentence and photo, spec 021 voice) keep searching foods
    without the dishes (`Catalog.draftIndex`), as their evals measured them; letting them pick a
    dish needs those evals run again (it spends API money), so it waits for the human's call.
  - D21. `GET /dishes` takes only `locale` (contracts): the device filters by meal and diet. A variant
    whose food the food cache does not have yet (an import seen by one cache and not the other) is
    left out, a dish without variants too, and the version counts what is served, so the device
    fetches the whole list again once both caches agree.
  - D22. The mock backend's dishes come from the CSVs: `dishes:snapshot` also writes
    `api-client/src/mock/dishes.json` (the dishes and their ingredients' values, one per line, not
    formatted by prettier), and the mock computes each variant with the importer's `@pt/core`
    functions; `dishes/mock.test.ts` fails when the file is out of date.
  - D23. The plan's sources wait for `/me`, the dishes, the food log, the plan and the weight log;
    a piece never fetched without a connection says "offline". With "usar también mis recetas", a
    recipe whose ingredients the device cannot read (an error, or never opened and offline) is left
    out of the plan, never checked by its name alone.
  - D24. A dish variant is a catalog recipe, so spec 020's rule holds: it is not an ingredient of a
    user's recipe (`recipe_in_recipe`), and the recipe's food picker does not list it.
  - D25. The dish screen opened from the add screen (`?mode=log|plan`) has one button, "Añadir al
    registro" or "Añadir al plan": the chosen version goes back to the add screen (`dishChoice`), which
    opens its portion in its own mode and day. Opened alone (a link, the plan preview later), "Añadir
    al registro" opens the add screen on one serving of that version, and "Planificar" asks the day
    first (the plan horizon) and opens it in plan mode; the logged item's input method is `search`.
  - D26. The dish screen does not warn about the user's own allergies (AC3 does not ask for it): the
    plan checks them (AC6), and a dish found by search is logged like any food. Worth adding after
    the professional review if they want it.
  - D27. The form's days count from today: "Lo que queda de semana" is today to Sunday (today only
    on a Sunday), "La semana que viene" next Monday to Sunday, "Elegir días" any days of the plan
    horizon up to 7. Opened from next week in the planner, it starts on "La semana que viene". The
    first proposal uses seed 0; "Otra propuesta" moves that day's seed on by one.
  - D28. In the preview a dish's name opens its screen to read only (`?mode=view`: no add buttons).
  - D29. "Añadir al plan" builds the input again from what the device holds then (D14); meals that
    no longer fit are skipped and the toast says how many. The menu closes, and the planner or the
    Food tab underneath shows "Deshacer" for 10 s (`MENU_UNDO_MS`; other plan changes keep 5 s).
  - D30. The Food tab offers "Proponer menú" under the meals only when menus are available; the
    lines of AC14 and AC15 are the planner's, as the ACs say.
