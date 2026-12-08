# 020 — Drinks in millilitres and recipes made of ingredients

- Status: approved (2026-12-03, with the defaults of the open questions on the ml list and the stale notice)
- Phase: E4 follow-up, before the beta (two requests from the phone test of 2026-11-27, `docs/backlog.md`)
- Tier: free (no AI in this spec, so there is no cap)

## Problem / user story

As a user, I want to log a glass of milk, a can of beer or a coffee in millilitres, because that is how
I measure drinks, so that the amount I see is the one on the glass or the can.

As a user who makes the same shake or stew again and again, I want to build it once from its
ingredients and their amounts, and then log it in one tap ("1 ración"), so that I do not have to look
up or type its calories and macros by hand.

Today a curated drink is stored per 100 g and its servings are grams ("1 vaso (250 g)"). Scanned
products and the user's own foods can already be per 100 ml (spec 006), so the app knows the unit `ml`;
only the catalog and the conversion between grams and millilitres are missing. A food of the user's own
(spec 006) takes its values per 100 g by hand; nothing computes them from ingredients.

## Assumptions (to confirm in the review)

- **A catalog drink becomes a food in ml.** Its values are stored per 100 ml and its servings in ml
  ("1 vaso (250 ml)", "1 tercio (330 ml)"), like a product labelled per 100 ml (spec 006). The rule is
  "drunk from a glass, a cup, a can or a bottle": water, coffee, tea, infusions, juices, soft drinks,
  sports and energy drinks, milk shakes, plant drinks, milks, kefir, drinkable yogurt, beer, wine, cider,
  vermouth, sangría, spirits, liqueurs, gazpacho and broths. Not: cream, oil, vinegar, sauces, soups
  eaten with a spoon, cocoa or coffee powder. The list (about 75 foods) is in the PR for the human.
- **One density per drink converts grams and millilitres.** The source values are per 100 g, so the
  importer multiplies them by the density (g/ml) to get the values per 100 ml. Densities come from the
  household measures of USDA FoodData Central (public domain; for example 1 cup of whole milk = 244 g,
  1 fl oz of 40 % spirit = 27.8 g), recorded per food in the curated CSV. A drink without a USDA
  measure takes 1.00 and is listed for review.
- **Products and own foods have no density.** Where a conversion is needed for them (a recipe in g with
  a product in ml), 1 ml counts as 1 g, and the user can correct the final weight (AC12).
- **A recipe is one of the user's own foods** (`origin: 'recipe'`), with its ingredients stored apart.
  Its values per 100 g (or ml) are computed by `@pt/core` from the ingredients when it is saved, so the
  search, the recents, favourites, "Repetir lo de ayer", the planner (spec 013) and the meal sentence
  (spec 007, which already searches the user's own foods) treat it as any food, without changes.
- **The yield is a number of servings**, 1 by default (a shake), with an optional final weight for
  dishes that lose or gain water when cooked (a stew, rice). The recipe gets the servings "1 ración" and,
  with more than one, "Receta entera".
- **Values are a snapshot of the save**, as everywhere in the app: an ingredient edited later changes
  the recipe only when the recipe is saved again; the app says when an ingredient changed (AC17).
- **No consent change.** The consent text already lists "los alimentos que creas"; a recipe is one.

## Acceptance criteria

### Drinks in millilitres

- **AC1** — Given the curated CSV with the new columns `unit` (`g` or `ml`) and `density` (g/ml, 0.5–2.0,
  required when `unit` is `ml`), when the importer runs, then a food in ml gets its values per 100 ml
  (source value per 100 g × density, two decimals), `quantity_unit = 'ml'` and its density; its servings
  are written in ml in the CSV ("1 vaso (250 ml)") and keep their ids (the importer already keeps them by
  position). The energy check of spec 005 AC2 runs on the source values per 100 g. A row in ml without a
  density, or a serving whose unit is not the food's, is rejected and listed in the report. _(free)_
- **AC2** — Given the import, then every drink's value per 100 ml is its source value per 100 g × its
  density, spot-checked on semi-skimmed milk (47.7 kcal per 100 g × 1.03 ≈ 49 kcal per 100 ml), a cola
  (density ≈ 1.04) and a 40 % spirit (density 0.95: 0.948 at 20 °C). The report lists every drink whose density is
  1.00 by default. _(free)_
- **AC3** — Given a drink in the add screen, then the search result shows its default serving in ml
  ("1 vaso (250 ml) · 123 kcal"), and the portion sheet offers its servings and "Mililitros" (1–2000 ml)
  instead of "Gramos". The saved item has `unit: 'ml'` and shows "250 ml" in the meal. _(free)_
- **AC4** — Given an item logged before this change (a drink in g), then it keeps showing grams and its
  snapshot (spec 005 AC9). _(free)_
- **AC5** — Given a write that reuses a stored portion in grams whose unit is not the food's current unit
  (a "Repetir lo de ayer", a move to another meal, an undo, a planned item logged or copied, an item
  edited), then the portion carries the unit it was written in and the API converts the quantity with
  the food's density (ml = g ÷ density, rounded to 1 ml) before it computes the snapshot. A portion of
  servings needs no conversion (the serving keeps its id). A recent whose last portion is in another
  unit opens on the food's first serving. _(free)_
- **AC6** — Given the meal sentence (spec 007), then the `search_foods` tool shows each food's unit
  ("kcal por 100 ml") and the prompt keeps "millilitres go in `grams`": "un tercio de cerveza" gives
  330 ml of beer. The sentence eval of spec 007 and the search eval of spec 005 AC5 are run again and
  must still pass. _(free)_

### Recipes

- **AC7** — Given the add screen, then "Mis alimentos" gains "Crear receta", and the recipes show in that
  list with a "Receta" tag. A recipe counts towards the 200 foods of the user's own (spec 006 AC12).
  _(free)_
- **AC8** — Given "Crear receta", then the recipe screen asks for a name (1–80), "Es una bebida" (the
  recipe is in ml, off by default), the ingredients, the number of servings (stepper 1–20, default 1)
  and an optional final weight ("Peso final" or "Volumen final", 1–20000). With no ingredient it shows a
  one-line hint ("Añade lo que lleva, con sus cantidades: el aceite que se come, no el que sobra al
  freír"). _(free)_
- **AC9** — Given "Añadir ingrediente", then the add screen opens in picking mode: search, recents,
  favourites, "Mis alimentos", "Escanear" and "Crear alimento", without quick add, recipes or the meal
  chips. A tapped food opens the portion sheet of spec 005 (servings, grams or ml) with "Añadir a la
  receta"; the ingredient appears in the list with its portion and kcal, and the user can add the next
  one. An ingredient can be tapped to change its portion or removed. A recipe has 1–40 ingredients.
  _(free)_
- **AC10** — Given the ingredients, then the screen previews, as the user edits, the values of one
  serving (kcal, protein, carbohydrates, fat) and the size of one serving ("1 ración ≈ 450 g"), computed
  by `recipeNutrition` (`@pt/core`): each ingredient's nutrients from its food and portion (spec 005
  `itemNutrition`), the total quantity (the final weight, or else the sum of the ingredients converted to
  the recipe's unit: g = ml × density, 1 when the food has none), the values per 100 of the recipe
  (total nutrients ÷ total quantity × 100) and one serving = total quantity ÷ servings. Fiber is the sum
  of the known values, null when no ingredient has one or when ingredients of unknown fiber bring more
  than a quarter of the carbohydrates (a missing value is not a zero). _(free)_
- **AC11** — Given values per 100 outside the ranges of spec 006 AC4 (more than 900 kcal, 100 g of a
  macro or 105 g of macros), or a serving above 2000 g or ml (the log limit), then saving is blocked
  with the reason ("El peso final es demasiado bajo para estos ingredientes", "Cada ración pesaría más de
  2 kg: añade raciones"). _(free)_
- **AC12** — Given a final weight below half or above three times the sum of the ingredients, then
  saving asks for confirmation ("¿Pesa 1300 g después de cocinarla? Los ingredientes suman 400 g"), as
  rice or pasta cooked without their water can triple. Given oils (90 g of fat per 100 or more) above
  15 % of the ingredients, saving asks "¿Se come todo el aceite?": the whole frying oil is a common
  overestimate. An ingredient portion above 2000 g or ml is refused, as a log item is. _(free)_
- **AC13** — Given "Guardar", then `PUT /me/recipes/{id}` (client id, idempotent) stores the recipe; the
  API computes every ingredient snapshot and the recipe's values again from the foods and ignores
  client values (rule of spec 005 AC9); a `kept` ingredient whose food the user can still read is
  computed again too, so only one whose food is gone keeps its snapshot. The recipe gets the serving "1 ración (N g)" and, with more than
  one serving, "Receta entera (N g)", in es and en. Then the portion sheet opens for the recipe on "1
  ración" and the first item is logged with `inputMethod: 'custom'`. _(free)_
- **AC14** — Given an ingredient whose food is another user's, unknown, or itself a recipe, then the API
  answers 404 for the first two and 400 `recipe_in_recipe` for the third. Given an id that belongs to a
  food that is not one of the user's recipes, then 404. _(free)_
- **AC15** — Given a saved recipe, then it shows in the search (by name), the recents, the favourites, the
  planner and the meal sentence like any own food; its portion sheet shows "Receta · 4 ingredientes"
  with "Editar" and "Borrar". A recipe without a final weight has values per 100 g of its raw
  ingredients, so the sheet says under "Gramos" that weighing the cooked dish needs the final weight
  ("Para registrar por peso, añade el peso final de la receta"), with a link to the recipe screen.
  _(free)_
- **AC16** — Given "Editar", then the recipe screen opens with its ingredients; saving changes later logs
  only. Given "Borrar", then the recipe and its ingredients are deleted after the 5-second undo, and the
  logged and planned items keep their snapshots (spec 006 AC12). Given an ingredient whose food the user
  deleted, then it stays in the recipe with its snapshot, marked "Ya no está en tus alimentos", and can
  be removed, not edited. _(free)_
- **AC17** — Given a recipe whose ingredient snapshots no longer match their foods (an own food edited
  after the recipe was saved, a catalog value refreshed), then `GET /me/recipes/{id}` returns
  `stale: true` and the recipe screen says "Algún ingrediente ha cambiado desde que guardaste la receta"
  with the new values in the preview; saving updates it. A difference under 0.5 kcal and under 0.5 g of
  protein, carbohydrates and fat per ingredient does not count (a correction between macros may keep
  the energy). _(free)_
- **AC18** — Given no connection, then a recipe can be created or edited from the recents, favourites
  and own foods of the offline cache (search shows the offline notice of spec 005 AC6), and the recipe
  and its first item wait in the queue of the food log in order, as a custom food does (spec 006 AC11).
  _(free)_

### Data and privacy

- **AC19** — Given "Download my data", then the export includes the recipes (in `customFoods`) and their
  ingredients (`recipeIngredients`); given "Delete my account", then they are deleted (the schema-driven
  test covers the new table). _(free)_
- **AC20** — Given a profile with `ed_soft_stop`, then the recipe screen shows the ingredients and their
  portions without kcal, and no preview of values; recipes are logged as any food without numbers (spec
  005 AC18). The hints about the oil and the final weight are hidden, "Peso final" stays optional, and
  the oil confirmation of AC12 is not asked: they push calorie accuracy. Drinks in ml show no kcal
  either. _(free)_

## Data changes

| Table              | Column                                   | Type                                                      | Notes                                                    |
| ------------------ | ---------------------------------------- | --------------------------------------------------------- | -------------------------------------------------------- |
| foods              | density_g_ml                             | numeric(4,3) null, check between 0.5 and 2.0              | catalog drinks (AC1); null elsewhere (1 g = 1 ml)        |
|                    | recipe_servings                          | smallint null, check 1–20                                 | not null exactly when `origin = 'recipe'`                |
|                    | recipe_total                             | numeric(7,1) null, check 1–20000                          | final weight or volume typed by the user; null = the sum |
|                    | origin                                   | enum `food_origin` gains `recipe`                         | owned, so `foods_owner_matches_origin` still holds       |
| recipe_ingredients | id                                       | uuid PK (client-generated)                                |                                                          |
|                    | recipe_id                                | uuid FK foods `on delete cascade`                         | index (recipe_id, sort)                                  |
|                    | food_id                                  | uuid FK foods `on delete set null`                        | null once the food is deleted (AC16)                     |
|                    | serving_id / servings                    | uuid FK food_servings `on delete set null` / numeric(4,2) | the portion as entered, as on `meal_items`               |
|                    | quantity                                 | numeric(6,1), check 1–2000                                | in `quantity_unit`                                       |
|                    | quantity_unit                            | `quantity_unit`                                           | snapshot of the food's unit                              |
|                    | label, serving_label                     | text, text null                                           | snapshots, in the locale of the save                     |
|                    | kcal, protein_g, carbs_g, fat_g, fiber_g | numeric(7,2), fiber null                                  | snapshot of the ingredient's portion                     |
|                    | sort                                     | smallint                                                  |                                                          |

- RLS: `recipe_ingredients` is readable where its recipe's `owner_id = auth.uid()`; no write policies
  (every write goes through the API). `foods` keeps its policy (a recipe is owned).
- Migration `0018`: the enum value, the three columns and the table. The catalog drinks change with the
  importer (`pnpm --filter @pt/db import:foods`), not with the migration; `foods.csv` gains `unit` and
  `density`.
- `meal_items` and `planned_meal_items` do not change: their `quantity_unit` snapshot already exists.

## API contracts

- Schemas to add to `@pt/contracts` (`food.ts`): `RECIPE_LIMITS` (name 1–80, 1–40 ingredients, 1–20
  servings, total 1–20000, confirmation below 0.5× or above 3× the sum, stale threshold 0.5 kcal),
  `RecipeIngredientInputSchema` (`id`, `foodId`, `portion`), `RecipeUpsertRequestSchema` (`name`,
  `unit`, `servings`, `totalQuantity` nullable, `ingredients`, `locale`), `RecipeIngredientSchema`
  (the stored ingredient with its snapshot and a nullable `foodId`), `RecipeSchema` (`food`,
  `servings`, `totalQuantity`, `ingredients`, `stale`), `RecipeResponseSchema`.
- Schemas to change: `FoodOriginSchema` (`recipe`), `FoodSchema` (`density` nullable, `recipe`:
  `{ servings, ingredients }` or null), `PortionSchema` (the `grams` kind gains an optional `unit`, the
  unit the quantity was written in; absent means the food's unit, AC5), `ExportResponseSchema`
  (`recipeIngredients`), error code `recipe_in_recipe`, `CATALOG_FOOD_FIELDS` (the unit and density come
  from the row).
- `PUT /me/recipes/{id}` → 200 (`RecipeResponseSchema`) / 400 (invalid, ranges of AC11,
  `recipe_in_recipe`, `food_limit_reached`) / 401 / 403 / 404 (AC14)
- `GET /me/recipes/{id}?locale` → 200 / 401 / 403 / 404
- `DELETE /me/foods/{id}` deletes a recipe too (ingredients by cascade); `GET /me/foods` lists recipes;
  `GET /foods/search` finds them by name (spec 006 rules for own foods).
- `PUT /me/food-log/items/{id}` and `POST /me/plan/meal-items` (planned items and their copies)
  convert a portion in another unit (AC5).
- Every route needs the current consent (no new version).
- `@pt/core` (test-first): `toFoodUnit(quantity, fromUnit, food)` (AC5), `per100InMl(per100g, density)`
  (AC1), `recipeNutrition` and `checkRecipe` (AC10–AC12), `recipeServings(total, servings, locale)`
  (AC13), `recipeIsStale` (AC17), `recipeAsFood` (the optimistic food of a recipe made offline).
- `@pt/api-client`: `recipe`, `saveRecipe`, query options and an offline mutation in the food log's
  queue (`foodKeys.saveRecipe`); the mock backend with drinks in ml in its fixture, recipes and the
  conversion of AC5 (new storage key).
- `@pt/ai`: the `search_foods` tool result names the unit (AC6); no prompt change beyond that.

## UI

- Drinks: no new screen. `FoodRow`, `PortionSheet` and the meal rows already show the unit (spec 006);
  they get drinks from the catalog in ml.
- Recipes: route `food/recipe` (create, and `?id` to edit), opened from "Mis alimentos" and from a
  recipe's portion sheet. Components: `RecipeForm` (name, the drink switch, `IngredientRow` list,
  servings stepper, final weight field with the hint "Pésala después de cocinar si cambia", preview
  card), the add screen in picking mode (AC9), the "Receta" tag on `FoodRow`, the stale notice (AC17).
- States: empty recipe, editing, preview, invalid (AC11), confirmation (AC12), saving, pending sync,
  saved, offline (AC18), error with retry, deleted ingredient (AC16), stale (AC17), `ed_soft_stop`
  (AC20).
- Mobile-first (360–430 px), light and dark, touch targets of at least 44 px, the keyboard never covers
  the final weight field or "Guardar".
- i18n (es reference + en): `food.recipe.*` (form, hints, errors, confirmation, tag, servings "1 ración" /
  "Receta entera", stale notice, deleted ingredient), the error `recipe_in_recipe`, the export
  description. The drink servings live in the CSV (es and en), not in i18n.
- E2E (`apps/e2e`, mock backend): log milk by "1 vaso (250 ml)" and beer by ml, see "ml" in the meal and
  the totals; repeat yesterday's milk logged in grams and get ml (AC5); a shake with milk in ml, a banana
  by serving and an own protein powder, 1 serving, logged in one tap; a stew of 4 servings with a final
  weight and its confirmation; edit the protein powder and see the stale notice on the shake; delete a
  recipe with undo and keep its logged item; a recipe created offline that survives a reload and syncs
  before its item.
- BLUEPRINT §3 gains a row "Recipes: foods made of ingredients, the code computes their values · none ·
  ✅ · ✅", and `docs/backlog.md` loses the two items, pointing to this spec.

## Safety & edge cases

- **Values are estimates.** A recipe's values are as good as its ingredients and its weights: the app
  models the weight lost or gained in cooking (AC10, AC12), not the nutrients lost, nor the oil a fried
  food takes in (the hint asks to add the oil as an ingredient).
- **Alcohol.** Drinks in ml make beer and wine easier to log. No new number, judgement or advice about
  alcohol in this spec; alcohol's energy is already in the source values. Ages 16–17 log like everyone
  else (no change from spec 005).
- **`ed_soft_stop`** (spec 005 AC18): no numbers on the recipe screen or on drinks (AC20). Building a
  recipe asks for amounts but never shows energy with the flag.
- **Allergens.** A recipe shows no allergen information, as a catalog food shows none: listing only the
  allergens its scanned products declare would read as "these are all" (spec 006 domain review). The
  user's ingredients are visible on the recipe screen.
- **Limits** catch typing mistakes: the ranges of AC11, 40 ingredients, a serving up to 2000 g or ml,
  200 own foods. Any portion (a log item, a planned item, an ingredient) above 2000 g or ml is a 400
  `too_big`, never a database error: servings of a large serving (a 1.5 l bottle, a whole recipe) can
  pass it.
- **Densities** of AC1 are rounded to three decimals; an error of 1–3 % in a drink's values per 100 ml
  is below the precision of the source values.
- **Units:** g and ml internally and in both unit systems (no fluid ounces or cups). The only conversion
  is the density of AC1 and AC5 and the 1 g = 1 ml rule of AC10.
- Pregnancy and minors: no change; this spec adds no targets and no advice.
- Dates and offline writes: the rules of specs 003 and 005 (AC18).

## Out of scope

- A recipe as an ingredient of another recipe; saving a logged meal as a recipe ("saved meals").
- Building a recipe from a sentence, a photo or a web link (an AI shortcut can come later, ADR 004).
- Sharing recipes, a public recipe library, steps, photos, preparation time.
- Nutrient losses in cooking, oil absorption, allergen information on recipes.
- A density for scanned products and own foods; fluid ounces and cups.
- Water intake as its own target; alcohol tracking as its own field.
- Meal plans with recipes (E7), and the other backlog items (photos on meals, meal and sleep times,
  health sync).

## Open questions

- **For the human:** the list of catalog foods that change to ml (rule in Assumptions; the list is in
  the PR with each density and its source). Gazpacho and broths are in it: say if you prefer them in g.
- **For the human:** an edited own food does not change the recipes that use it until they are saved
  again (AC17 shows a notice). The alternative is to update every recipe that uses it on the same write
  (simpler for the user, more work offline). Say if you prefer it.
- **For the human:** the go-ahead to run the sentence eval again (AC6; it spends API money, well under
  1 USD).
- For the professional reviewer: the densities (the liqueur at 1.04 is a compromise between pacharán,
  about 1.00, and cream or coffee liqueurs, about 1.07), the fiber rule of AC10, the confirmation
  thresholds of AC12 (below 0.5× or above 3× the sum; oils above 15 %), the hints about the oil and the
  final weight and their absence under `ed_soft_stop` (AC20), and the oil serving "1 cucharada (10 g)"
  (a 15 ml spoon holds about 13.5 g), now the largest single error of a recipe.
- **For the human:** drinkable yogurts: "Yogur líquido" moved to ml, the Actimel-type rows stayed in g
  (their labels are by weight). Say if you want one rule for both.

## Progress

- [x] contracts · [x] db · [x] core · [x] api · [x] client · [x] ui · [x] e2e
- Decisions taken during implementation:
  - 58 catalog drinks moved to ml, not about 75; densities by type in `docs/knowledge/catalog-review.md`
    (USDA FoodData Central refused automated requests, so they are physical densities, for review).
  - `per100InMl` lives in `@pt/db` (the importer), not in `@pt/core`: `db` cannot import `core`.
  - Migration 0018 checks `origin::text = 'recipe'`: Postgres refuses a new enum value used in the
    transaction that adds it.
  - AC6 needed no prompt change: the `search_foods` tool results already carry the unit.
  - `PUT /me/foods/{id}` answers 404 for a recipe (its values come from its ingredients), and
    `PUT /me/recipes/{id}` answers 404 for an own food, a product or a catalog food.
  - Domain review (2026-12-03): portions above 2000 g or ml are a 400 everywhere (log, plan,
    ingredients); a recipe's fiber is null when foods of unknown fiber bring over a quarter of its
    carbohydrates; a `kept` ingredient with a readable food is computed again; the stale check also
    compares macros; the oil confirmation and hint (AC8, AC12); the final-weight hint for logging a
    recipe by grams (AC15, `Food.recipe.totalQuantity`); no hints under `ed_soft_stop` (AC20); a
    replaced food converts g to ml with the drink's density.
  - UI: the ingredient picker is the add screen with `?pick=recipe` (id `food-pick-screen`), opened
    over the recipe screen; the picked ingredients live in an in-memory store (`lib/recipeDraft.ts`),
    as the training picker does. Picking hides the meal chips, quick add, the plate photo and sentence
    shortcuts, "Crear receta", recipes, and "Editar" / "Borrar" on own foods.
  - AC15: the grams hint names «Editar» on the same sheet instead of a link to the recipe screen.
  - The portion stepper of any food stops at 2000 g or ml (`servingsMaxFor`), so a large serving
    cannot reach the 400 `too_big`.
- Verification (2026-12-03): `pnpm check` green; E2E 85/85 (`drinks.spec.ts`, `recipes.spec.ts`; one
  flaky voice test passed on rerun); the search eval of spec 005 AC5 passed again (95.8 % first, 98.6 %
  top 3); web check at 390 px (light and dark) and 1280 px without console errors.
- Left for the human: the review of the 58 drink densities and the Actimel and liqueur questions
  (`docs/knowledge/catalog-review.md`); the go-ahead to run the sentence eval of spec 007 again (AC6,
  it spends API money); the phone check in Expo Go (recipe screen, picker, keyboard over the final
  weight and "Guardar receta", stepper); the professional review (Open questions).
