# 026 — Community recipes: publish, save, rate with stars and filter by benefits

- Status: approved (2026-12-08, with the human's answers to the draft)
- Phase: after the beta opened (request of 2026-12-08); the first user-generated content of the app
  (BLUEPRINT §7 lists social for E10). The human sets its place against E7 and E6.
- Tier: free (no AI)

## Problem / user story

As a user who cooks, I want to publish my recipes so that others can use them, and to find good recipes
from other people, saved for later and filtered by stars or by what they bring (high in protein, low in
calories…), so that eating to my targets is easier and more varied.

## Decisions taken with the human

- 2026-12-08 (request): users can publish their own recipes for the others to see; the others can save
  them and rate them, and the app's dishes, with stars; a filter finds community recipes by number of
  stars or by benefits, such as high in protein, carbohydrates or fat, or low in calories.
- 2026-12-08: **alias and reports.** The author picks a public alias (never the real name or the
  email); anyone can report a recipe; three reports hide it automatically until the human reviews it
  by hand; publishing is optional and can be withdrawn.
- 2026-12-08 (review of the draft): the filter is **"Hasta 400 kcal por ración"** instead of "Baja en
  calorías", and **16–17-year-olds can publish** with an alias.

## Assumptions (approved with the spec)

- **What is published is a recipe of spec 020**, with what the community needs on top: an optional
  description (≤ 500 characters), optional steps (≤ 2,000), the meals it suits and, optionally, a diet
  the author declares (vegetarian or vegan). The declaration is refused when a catalog ingredient's
  curated origin does not fit it (spec 025: `meat` or `fish` for vegetarian, anything but `plant` for
  vegan), and is shown as "según su autor" when a custom food could not be checked. Its values are
  computed by the code from the ingredients, as for any recipe.
- **Visible to signed-in users only**, never on the open web, and only with the author's alias. A custom
  food used as an ingredient is shown inside the recipe (its name and its share of the values), never
  as a food of its own.
- **Edits follow the recipe.** An edit of a published recipe changes it for everyone from then on and
  keeps its ratings; what others logged keeps its snapshot. Withdrawing removes it from the community
  at once; it stays in the author's recipes.
- **Saving is the favourite of spec 005.** "Guardar" marks the recipe as a favourite, so it appears in
  the favourites of the food search and logs in one tap. "Hacer una copia" adds an independent copy to
  the user's own recipes ("Basada en una receta de @alias"), to change it freely.
- **Stars.** One rating per user and recipe or dish (1–5, changeable, removable), never on one's own
  recipe. The card shows the mean to one decimal and the count; ordering uses a Bayesian mean
  (`(5 × 3.5 + sum) / (5 + n)`), so one 5-star rating does not top the list.
- **Benefits are computed by `@pt/core`** from the values per serving: "Alta en proteína" ≥ 20 % of
  kcal from protein (the EU threshold for "high protein", Regulation 1924/2006) and ≥ 15 g a serving;
  "Alta en hidratos" ≥ 55 % of kcal from carbohydrate; "Alta en grasas" ≥ 40 % of kcal from fat; "Hasta
  400 kcal por ración" for a light dish. The user asked for "bajas en calorías"; that name is not used
  because "low energy" is a regulated EU claim (≤ 40 kcal / 100 g) that almost no dish meets. They are
  labels for filtering, not health claims.
- **Allergens come from curated tags and names.** Catalog foods carry no allergen data, so a recipe's
  allergens are the curated EU-14 tags of its ingredients (spec 025) plus what the allergy dictionary
  finds in every ingredient name. An ingredient without curated tags (a custom food, or a catalog food
  not yet curated) makes the recipe's allergens unchecked.
- **The app's dishes** (spec 025) are browsed on the same screen with the same filters and can be rated
  and saved; they are not reported (they are our content). If this spec ships before spec 025, the
  "De la app" segment and the dish ratings wait for it, and the allergy dictionary of spec 025 comes
  with this spec.
- **Reports and review.** A report has a reason (inappropriate, spam or advertising, dangerous for
  health, false nutritional data, other) and an optional note (≤ 300). One report per user and recipe.
  At 3 reports from different users the recipe goes to `in_review`: hidden from the community, shown
  to its author as "En revisión" and to those who saved it as "No disponible". The human reviews with a
  script (`pnpm --filter @pt/api community:review`): restore (the reports are closed) or remove with a
  reason the author sees. A removed recipe can be published again only after an edit, and goes
  straight to `in_review`.
- **Screening before publishing.** `@pt/core` rejects an alias or a text with contact details (emails,
  phone numbers, URLs, social handles), slurs from a word list, or terms that promote disordered eating
  (word list reviewed by the professional); the field says what to change.
- **Limits.** 10 publications and 10 reports a day per user; 200 ratings a day; an alias changes at
  most once every 30 days and is unique (case and accents ignored).

## Acceptance criteria

### Alias and publishing

- **AC1** — Given one of the user's recipes (spec 020) with at least 2 ingredients and no deleted
  ingredient, when they tap "Publicar en la comunidad", then a sheet asks for the alias if they have
  none (3–24 letters, digits, `.`, `_` or `-`), the optional description, steps, meals and declared
  diet, and states what will be visible ("el nombre, los ingredientes y cantidades, los pasos y tu
  alias; nunca tu nombre ni tu email") and that it can be withdrawn; "Publicar" publishes it. _(free)_
- **AC2** — Given an alias or a text that breaks the screening, or an alias taken, then the field says
  what to change and nothing is published (400 `text_rejected`, 409 `alias_taken`). _(free)_
- **AC3** — Given a published recipe, then its screen shows "Publicada" with "Retirar de la
  comunidad"; withdrawing asks for confirmation and removes it at once from the community, the search
  results and others' saved lists ("No disponible"); what others logged or planned keeps its snapshot.
  _(free)_
- **AC4** — Given an edit of a published recipe, then the community shows the new version, its ratings
  stay, and the texts are screened again. _(free)_

### Browsing, filters and saving

- **AC5** — Given the Food tab, when the user taps "Recetas", then a screen with "Comunidad", "De la
  app" (the dishes of spec 025) and "Guardadas" lists cards with name, alias (community), stars and
  count, kcal and protein per serving, benefit chips and time; it searches by name and pages by 20.
  _(free)_
- **AC6** — Given the filters, then the user combines benefits (any of the four, all must hold), a
  minimum of stars (any, 3, 4, 4.5: the mean, with at least 3 ratings), the meal, and a diet (set to
  the profile's diet by default), and sorts by "Mejor valoradas" (Bayesian mean), "Más recientes" or "Más guardadas"; the count of
  results updates with each change. `recipeBenefits` is tested at each threshold. _(free)_
- **AC7** — Given a user with allergies (spec 025's dictionary), then recipes with one of the user's
  allergens (curated tags or ingredient names) and recipes with an unchecked ingredient are hidden by
  default; "Mostrar también las que pueden tener tus alérgenos" shows them, marked "Contiene: …" or
  "Alérgenos sin comprobar". For any user, a recipe with an unchecked ingredient shows "Alérgenos sin
  comprobar". _(free)_
- **AC8** — Given a recipe or dish screen, then it shows the ingredients with quantities, the steps, the
  values per serving and per 100 g, the benefits, the stars, "Guardar" / "Guardada", "Añadir al
  registro", "Planificar", "Hacer una copia" (community only) and "Denunciar" (community, not one's
  own). "Guardar" toggles the favourite (spec 005) and works offline (queued). _(free)_

### Stars

- **AC9** — Given a recipe or dish that is not the user's own, when they tap 1–5 stars, then the rating
  is saved (replacing an earlier one) and the mean and count update; "Quitar mi valoración" removes it;
  rating one's own recipe answers 400. _(free)_
- **AC10** — Given `bayesianRating`, then it returns `(5 × 3.5 + sum) / (5 + n)`, and the "Mejor
  valoradas" order follows it (a recipe with one 5 is below one with twenty ratings averaging 4.6).
  _(free)_

### Reports and review

- **AC11** — Given "Denunciar", then the user picks a reason and an optional note and sends it once
  (409 the second time, 429 past the daily limit); the recipe is hidden for them at once. _(free)_
- **AC12** — Given a third report from a different user, then the recipe is `in_review` in the same
  request: hidden from the community and others' saved lists, "En revisión" for its author, who can
  still withdraw it. _(free)_
- **AC13** — Given the review script, then it lists the recipes in review with their reports (reasons
  and notes, never the reporters' ids or emails), and restores or removes each one; a removed recipe
  shows its author "Retirada por moderación: <motivo>", and publishing it again needs an edit and goes
  to `in_review`. _(free)_

### Safety and privacy

- **AC14** — Given the `ed_soft_stop` flag, then the "Hasta 400 kcal por ración" filter and any kcal sort are not
  offered, and the values on cards follow the food log's rules for that flag. _(free)_
- **AC15** — Given any community response, then it holds the alias and never the author's id, name or
  email; counts of saves and ratings are aggregates; another user's reports or ratings are never
  returned. _(free)_
- **AC16** — Given the export, then it includes the alias, the publications, the ratings given and the
  reports made; given the account deletion, then the user's published recipes, ratings and reports are
  deleted, and others' logs keep their snapshots. The consent text says that published recipes are
  seen by other users with the alias, and `CONSENT_VERSION` changes. _(free)_

## Data changes

| Table             | Column                               | Type                                                        | Notes                                         |
| ----------------- | ------------------------------------ | ----------------------------------------------------------- | --------------------------------------------- |
| profiles          | public_alias                         | text null                                                   | unique on its normalised form                 |
|                   | alias_changed_at                     | timestamptz null                                            | 30-day rule                                   |
| published_recipes | food_id                              | uuid PK FK foods `on delete cascade`                        | a recipe of its author                        |
|                   | description, steps                   | text null, text null                                        |                                               |
|                   | meal_types                           | `meal_type`[]                                               |                                               |
|                   | declared_diet                        | text null (vegetarian, vegan)                               | "según su autor"                              |
|                   | status                               | enum `community_status` (published, in_review, removed)     | index (status, published_at)                  |
|                   | removed_reason                       | text null                                                   | shown to the author                           |
|                   | rating_count, rating_sum, save_count | integer not null default 0                                  | kept in the same transaction as the write     |
|                   | report_count                         | smallint not null default 0                                 | open reports                                  |
|                   | published_at, updated_at             | timestamptz                                                 |                                               |
| recipe_ratings    | user_id                              | uuid FK profiles `on delete cascade`                        |                                               |
|                   | food_id / dish_id                    | uuid FK foods / dishes `on delete cascade`, exactly one set | unique (user_id, food_id), (user_id, dish_id) |
|                   | stars                                | smallint, check 1–5                                         |                                               |
|                   | updated_at                           | timestamptz                                                 |                                               |
| recipe_reports    | id                                   | uuid PK                                                     |                                               |
|                   | reporter_id                          | uuid FK profiles `on delete cascade`                        | unique (reporter_id, food_id)                 |
|                   | food_id                              | uuid FK foods `on delete cascade`                           |                                               |
|                   | reason                               | enum `report_reason`                                        |                                               |
|                   | note                                 | text null (≤ 300)                                           |                                               |
|                   | created_at, resolved_at              | timestamptz, timestamptz null                               |                                               |
|                   | resolution                           | enum (restored, removed) null                               |                                               |

RLS: `published_recipes` is readable by authenticated users where `status = 'published'` or the recipe's
owner is `auth.uid()`; `foods`, `food_servings` and `recipe_ingredients` become readable for a recipe
published that way too; `recipe_ratings` and `recipe_reports` are readable by their own user only. No
write policies (every write goes through the API). One new migration.

## API contracts

- Schemas to add to `@pt/contracts` (`community.ts`): `COMMUNITY_LIMITS` (alias 3–24 and pattern,
  description 500, steps 2000, note 300, report threshold 3, daily limits, alias change 30 days, page
  20, Bayesian prior 3.5 and weight 5, minimum ratings for the star filter 3, benefit thresholds),
  `RecipeBenefitSchema` (`high_protein`, `high_carb`, `high_fat`, `up_to_400_kcal`),
  `AliasRequestSchema`, `PublicationRequestSchema`, `PublicationSchema` (status, removed reason),
  `CommunityRecipeCardSchema`, `CommunityRecipeSchema`, `CommunityListQuerySchema` (`source`:
  `community` | `dishes` | `saved`, `query`, `benefits`, `minStars`, `mealType`, `diet`, `sort`,
  `cursor`, `locale`), `CommunityListResponseSchema`, `RatingRequestSchema`, `ReportRequestSchema`.
  Error codes: `text_rejected`, `diet_mismatch`, `alias_taken`, `alias_change_too_soon`, `not_publishable`,
  `own_recipe`, `already_reported`, `daily_limit`. `ExportResponseSchema`: the new data.
- `PUT /me/alias` → 200 / 400 / 401 / 403 / 409
- `PUT /me/recipes/{id}/publication` → 200 / 400 / 401 / 403 / 404 / 409 (no alias) / 429
- `DELETE /me/recipes/{id}/publication` → 200 / 401 / 403 / 404
- `GET /community/recipes?…` → 200 / 400 / 401 / 403
- `GET /community/recipes/{id}?locale` → 200 / 401 / 403 / 404 (in review or removed, for others)
- `PUT /community/recipes/{id}/rating`, `DELETE …/rating` → 200 / 400 (own recipe) / 401 / 403 / 404 /
  429; the same for `/dishes/{id}/rating`
- `POST /community/recipes/{id}/reports` → 201 / 400 / 401 / 403 / 404 / 409 / 429
- `POST /community/recipes/{id}/copy` (`newId`) → 200 (`RecipeResponseSchema`) / 400
  (`food_limit_reached`) / 401 / 403 / 404
- Saving uses `PUT` / `DELETE /me/foods/favourites/{foodId}` (spec 005), allowed for published recipes
  and dish variants.
- `@pt/core` (`food/community`): `recipeBenefits(values, unit)`, `bayesianRating(sum, count)`,
  `aliasProblems(alias)`, `communityTextProblems(text)`, `statusAfterReport(openReports)`.

## UI

- Recipe screen (spec 020): "Publicar en la comunidad" sheet, "Publicada" / "En revisión" / "Retirada
  por moderación" states, "Retirar de la comunidad" (AC1–AC4, AC13).
- Food tab → `food/recipes` (AC5–AC7): segments, search, filter sheet with chips, sort, cards,
  empty states ("Aún no hay recetas con estos filtros"), loading, error, offline (saved ones work from
  the cache).
- `food/recipes/[id]` (AC8, AC9, AC11): detail with stars, save, copy, report sheet.
- Profile: the alias, with its change rule.
- i18n (es reference + en): `community.*` (publish, alias, visibility text, states, filters, benefits,
  sort, stars, report reasons, moderation), `consent.points.where`, `export.*`.
- Stars are buttons with labels ("4 estrellas de 5"), 44 pt each; benefit chips use text, never colour
  alone.

## Safety & edge cases

- **Eating disorders:** disordered-eating terms are blocked (word list), "dangerous for health" is a
  report reason, and `ed_soft_stop` hides calorie filters and sorts (AC14).
- **Allergies:** curated tags plus the dictionary on ingredient names; for users with allergies,
  recipes with their allergens or unchecked ingredients are hidden by default and marked (AC7).
- **False values:** values are always computed from the ingredients, never typed by the author, so a
  recipe cannot claim numbers it does not have; "false nutritional data" is a report reason for
  ingredients that do not match the name.
- **Minors:** 16–17-year-olds can browse, save, rate and publish with an alias (the human's choice;
  the age of digital consent in Spain is 14).
- **Abuse:** daily limits, one report and one rating per user, Bayesian ordering, screening of texts,
  and three distinct reporters to hide.
- **Privacy:** alias only; no author id in any response (AC15); deletion cascades (AC16).

## Out of scope

- Photos of recipes (storage, moderation and the privacy terms of the backlog item "photos on meals").
- Comments, follows, profiles of authors, messages or notifications.
- Automatic moderation by AI.
- Community recipes inside the proposed menus of spec 025.
- A public web page for a recipe or sharing links outside the app.
- Verified diets for custom foods.

## Open questions

- Legal check: obligations as a host of user content under the EU Digital Services Act (notice and
  action, statement of reasons, a contact point), the terms of use for publishing, and the wording of
  the benefit labels (the EU rules on nutrition claims apply to food marketing; here they are filters).
- Professional review: the benefit thresholds (especially "Hasta 400 kcal por ración"), the
  disordered-eating word list, the report reasons.
- Should a report from a very new account (under 24 h) count towards the three?

## Progress

- [x] contracts · [x] db · [x] core · [x] api · [x] client · [x] ui · [x] e2e
- Branch `feat/spec-026-community-recipes`, from the spec 024 branch (it holds spec 025's dishes and
  allergy dictionary).
- Done (2026-12-15): contracts fd0cd6c · db 57c6c6b (0025 on dev) · core ec7515e + domain review
  b6d7e55 · API store layer 2647d63 (`community-store.ts`, `test/fake-community-store.ts`, Store methods in
  `deps.ts`, published recipes readable through `getFoods`, `CatalogFood.dietOrigin/allergensCurated`,
  `RecipeWrite.basedOnRecipeId`, `StoredRecipe.updatedAt`, the export).
- API services and routes done (2026-12-15): `services/community.ts`, `routes/community/` (alias,
  publication, list, screen, stars of recipes and dishes, reports, copy), `GET`/`PUT /me/recipes/:id`
  answer `OwnRecipeResponseSchema` with a published recipe's edit screened and checked against its diet,
  `GET /dishes/:id` answers `DishWithRatingResponseSchema`; 67 route tests. `community:review` in
  `@pt/db` (list, restore, remove with a reason ≤ 300), tried on dev. The integration tests pass on dev,
  the account deletion now covering `published_recipes`, `recipe_ratings` and `recipe_reports`.
- API commits 1e07a41 (routes) and 1d34c99 (`community:review`). Client and mock 59b97fd: `community.ts`
  (query and mutation options, online writes), `community-cache.ts` (keys, card and screen updates),
  hooks `useAlias`, `useSetAlias`, `useRecipePublication`, `usePublishRecipe`, `useWithdrawRecipe`,
  `useCommunityList` (infinite, pages of 20), `useCommunityRecipe`, `useDishRating`, `useRate`,
  `useReportRecipe`, `useCopyRecipe`; `mock/community.ts`; mock DB key `pt.mock-db.v18`.
- UI part 1 done (2026-12-16, 8e884fd; Babel fix 0258c00): "En la comunidad" on the recipe screen
  (`RecipeCommunitySection`), the sheet `PublishRecipeSheet` (alias when none, texts, meals, diet,
  time, visibility text; screened on the device with `parsePublicationForm` of `@pt/core`, the API's
  refusals on their field, the recipe's name and ingredients in a notice), "Publicada" with stars and
  saves, "En revisión", "Retirada por moderación: …" with "Publicar de nuevo", "Cambiar la
  publicación", "Retirar de la comunidad" with a confirmation, "Basada en una receta de @alias" under
  the title, offline disabled. Checked on web (390 px light and dark, 1280 px, offline) with the mock.
  "Basada en…" shows on a copy (part 3a).
- UI part 2 done (2026-12-16): "Recetas" beside the Food tab's title opens `food/recipes`
  (`food/recipes/index`): "Comunidad" / "De la app" / "Guardadas", the search by name, the count and
  the order, "Filtros · n" opening `CommunityFilterSheet` (benefits, stars, meal, diet on the profile's
  with "(la tuya)", order; each change applies at once and the count follows), the cards
  (`CommunityRecipeCard`: alias or "De la app", "Tuya", time, stars and count, kcal and protein per
  serving, benefit chips in text, "Guardada", "Contiene: …", "Alérgenos sin comprobar", "No
  disponible" with "Quitar de guardadas"), "Ver más" by pages of 20, loading, error, empty states
  with their way on, offline. `defaultCommunityDiet` and `communityFilterCount` in `@pt/core`;
  `useCommunityText` (the rating, saves and count words, shared with `RecipeCommunitySection`).
  Checked on web with the mock (390 px light and dark, 1280 px, offline, a vegetarian profile, a user
  allergic to milk, `ed_soft_stop`). A dish card opens the dish screen; a community card opens
  nothing until part 3.
- UI part 3a done (2026-12-16, 03df311): `food/recipes/[id]` (`StarRating`, `ReportRecipeSheet`,
  `BenefitChips` shared with the card): the alias, time and meals, "Guardar" with the saves, the
  description, benefits, allergens ("Contiene", "Alérgenos sin comprobar"), the stars, the values per
  serving and per 100 g, ingredients, steps, diets ("según su autor"), "Hacer una copia", "Denunciar",
  "Añadir al registro" and "Planificar" (the add screen with `via=community`); "No disponible", the
  reported state, the author's "Editar la receta". UI part 3b done (2026-12-16, 639a861): "Guardar"
  and the stars on the dish screen, "Tu alias en la comunidad" (`settings/alias`, `aliasFieldProblem`
  in `@pt/core`), the consent, export and deletion texts. Checked on web with the mock (390 px light
  and dark, 1280 px, offline; a stranger's recipe, the author's own, one with an own ingredient, a
  report, a copy, a log, a dish, the alias taken, reserved and saved).
- E2E done (2026-12-16, e98d11d): `apps/e2e/tests/community.spec.ts`, two journeys with several
  accounts on the mock. (1) An author publishes from the recipe screen (the alias's format and an email
  in the description refused on the device, nothing stored), "Publicada" with its stars and saves; a
  second account finds it in "Recetas" by name (card with alias, time, rating, kcal and protein), opens
  it (description, ingredients, steps, diet, values, "Denunciar"), rates it 4, then 5, removes the
  rating and rates it 4 again, saves it, copies it ("Basada en una receta de @alias", not published),
  logs it and sees it in "Guardadas"; the author sees "4 de 5 · 1 valoración · Guardada 1 vez" and
  withdraws it after the confirmation; for the second account it is gone from the search and "No
  disponible" in "Guardadas" (removed there), and the log keeps its snapshot. (2) An alias taken in
  another case is refused on "Tu alias en la comunidad"; a report without a reason is refused; the
  first reporter saved it, so after the report it is "Gracias por avisarnos", gone from the search and
  "No disponible" in "Guardadas"; after the third report from a third account the author sees "En
  revisión" and can still withdraw it; the mock's review removes it ("Retirada por moderación:
  Publicidad"); published again unchanged it is refused (`unchanged_after_removal`), with a new
  description it goes to "En revisión". Both pass (1.2 min).
- Covered by the unit and route tests rather than the E2E: AC6 (`recipeBenefits` at each threshold,
  the filters and orders), AC7 (allergens and unchecked ingredients), AC10 (`bayesianRating`), the 409
  and 429 of AC11, the review script of AC13, AC14–AC16. AC6, AC7 and AC14 were also checked on web
  with the mock in UI part 2.
- Left for the human: the phone check in Expo Go (the recipe screen's "En la comunidad" and the
  publish sheet with the keyboard, "Recetas" and the filter sheet at 360 px, a community recipe's
  screen with the stars, the report sheet, "Tu alias en la comunidad"); a read of the copy (sheet,
  states, cards, report, consent `2026-12-v16`, export and deletion texts); the professional review
  and the legal check (Open questions); on production, migration `0025_community_recipes` before the
  merge, and who runs `community:review` (it reads `DATABASE_URL`).
- Draft domain review (2026-12-08) applied: allergens from curated tags and the dictionary on
  ingredient names, unchecked recipes hidden for users with allergies; "Hasta 400 kcal por ración"
  instead of "Baja en calorías" (a regulated claim); declared diets checked against the ingredients'
  origins; the diet filter defaults to the profile's diet.
- Decisions taken during implementation:
  - **D1** (human, 2026-12-15): the "Publicar" sheet asks for an optional "Tiempo de preparación"
    (1–240 min); a card shows the time only when it is there (AC5 shows a time, and a user's recipe
    had none).
  - **D2** (human, 2026-12-15): an edit of a published recipe that breaks its declared diet (a
    catalog ingredient of origin `meat` or `fish` under vegetarian, anything but `plant` under vegan)
    is refused with 400 `diet_mismatch`; the author changes the declaration first.
  - **D3**: `GET /me/alias` reads the alias and when it can change again (`AliasResponseSchema`); it
    stays out of `GET /me` so `profile.ts` does not import the community contracts.
  - **D4**: the ratings, saves and open reports are counted when read, without counter columns: the
    deletion of an account removes its ratings and favourites by cascade, and stored counters on
    other users' recipes would then be wrong without a trigger written by hand.
  - **D5**: the alias is unique on `profiles.public_alias_key`, its normalised form (lower case,
    without accents) written by the API with `aliasKey` of `@pt/core`.
  - **D6**: a copy keeps `foods.based_on_recipe_id` (`on delete set null`), so "Basada en una receta de
    @alias" shows while the original and its author's alias exist; the author's deletion clears it.
  - **D7**: `published_recipes.removed_at`: a removed recipe is published again only when the recipe
    was saved after the removal or the texts of the request differ from the stored ones (AC13).
  - **D8**: "Guardar" on a dish stars its `balanced` version; the stars and "Guardar" join the dish
    screen of spec 025, and `GET /dishes/:id` answers `DishWithRatingResponseSchema`.
  - **D9**: under `ed_soft_stop` the API drops the `up_to_400_kcal` filter and chip as well as the app
    (AC14); the numbers of the cards are hidden by the app, as in the food log.
  - **D10**: `community:review` lives in `@pt/db` beside `pro:review` (the spec said `@pt/api`).
  - **D11**: `GET` and `PUT /me/recipes/:id` and the copy answer `OwnRecipeResponseSchema` (the recipe,
    its publication and `basedOn`).
  - **D12**: a report answers 201 without a body: nothing tells the reporter whether the recipe went
    to review (AC15).
  - **D13**: publishing without an alias answers 409 `alias_required`; a recipe that cannot be
    published answers 409 `not_publishable` with the reason in `fields.recipe`.
  - **D14**: withdrawing keeps the `published_recipes` row with `withdrawn_at`, so a recipe in review or
    removed keeps its state when it is withdrawn and published again; `author_id` is kept on the row so
    its policy never reads `foods` (whose policy reads it). Migration `0025_community_recipes`, applied
    on dev on 2026-12-15.
  - **D15** (domain review of the core, 2026-12-15): allergens are also read in the recipe's name,
    description and steps; a stranger's recipe with an ingredient of no curated origin fits only
    `omnivore` unless its author declares a diet, and then only as far as the names allow (a declaration
    the names contradict is refused at publication); values whose macros bring more energy than
    `1.2 × kcal + 10` give no benefit and an ingredient with them makes the recipe `not_publishable`
    (`implausible_values`); the 400 kcal filter is also hidden for `teen_limited`, `low_bmi` and
    `low_target_bmi`; the screening lists lost their false positives ("purgar las almejas", "dejar de
    comer carne", "efecto laxante", "panchitos", "Kike", "cebolla.Es", "@180ºC"), gained pro-ED terms
    and read letters written as digits; aliases may not hold a professional title. The API screens the
    recipe's name and the names of custom ingredients too.
  - **D16**: in "Guardadas" a saved recipe no longer visible (withdrawn, in review, removed or
    reported by the user) is a "No disponible" card after the others, whatever the filters, so the user
    can still remove it; the author's own recipe out of the community is not listed there (it is one of
    their recipes).
  - **D17**: `community:review remove` also works on a published recipe (a takedown without three
    reports), and `restore` on a removed one; both close the open reports.
  - **D18**: the mock catalog has no curated tags: every mock catalog food counts as curated, with
    the allergens and the origin its names give; the mock's review is the storage key
    `pt.mock-community-review.v1` (`{ reviews: [{ recipeId, action, reason }] }`), as `pro:review`.
  - **D19**: a recipe's publication is read with the recipe itself (`GET /me/recipes/:id` seeds its
    cache); "Guardar" stays the queued favourite of spec 005 and marks the cards and the screen at
    once; every other community write needs a connection (never queued or retried).
  - **D20**: "Publicar en la comunidad" lives at the end of the recipe screen (the recipe form of
    spec 020) for a saved recipe; it stays disabled, saying why, while the form has unsaved changes, while
    a save of the recipe is still queued (`useRecipeSaving`), with fewer than 2 ingredients or a
    deleted one, and offline. The sheet replaces the form as the portion sheet does.
  - **D21**: a published recipe's name is screened on the device before "Guardar receta" (AC4); a
    refusal of the queued save (an own ingredient's name, `diet_mismatch`) shows in the food log's
    rejected-write notice with the text problem's wording.
  - **D22**: "En revisión" reads "La estamos revisando…" for both ways in (three reports, or published
    again after a removal), without saying who reported it.
  - **D23**: "Recetas" is a button beside the Food tab's title. The filters apply as they are chosen
    (AC6: the count follows each change); "Ver los resultados" only closes the sheet. The order sits in
    the sheet, and the list says it under the count.
  - **D24**: the diet filter follows the profile's diet until the user picks one (the profile read
    from the cache can change once fetched); an omnivore or "otra" sets none, and the filter offers
    pescatarian, vegetarian and vegan (every recipe fits an omnivore). "Quitar los filtros" clears it
    too and keeps the order.
  - **D25**: "Mostrar también las que pueden tener tus alérgenos" sits on the list, under the count of
    the hidden ones, for a user with allergies only.
  - **D26**: a "No disponible" card has "Quitar de guardadas" on the card itself (D16): the favourite
    of spec 005 removed by the food's id (`FavouriteFoodVariables` takes `{ id }` to remove), queued
    offline, and the card leaves "Guardadas" at once (`markSavedInCommunity`).
  - **D27**: offline, a list never fetched for these filters shows "Sin conexión…" instead of the
    previous filters' results.
  - **D28**: `food/recipes/[id]` is a screen of the stack ("← Volver"), with "Añadir al registro" and
    "Planificar" (the day first) in its footer, as the dish screen. "Hacer una copia" opens the copy
    in the recipe form; its id is made once per screen, so a second tap answers the same copy.
  - **D29**: once reported, the screen says "Gracias por avisarnos" instead of the recipe (AC11); a
    404 is "No disponible", with "Quitar de guardadas" when the recipe is among the favourites (D16).
  - **D30**: the add screen offers "Editar" and "Borrar" only for a food in the user's own foods:
    another user's recipe, opened from the community or the favourites, is of origin `recipe` too.
  - **D31**: the alias has its own screen, "Tu alias en la comunidad" in Profile (`settings/alias`):
    the alias, a field while it can change, otherwise the date it can change again.
  - **D32**: on the dish screen "Guardar" sits under the title, saying that the balanced version is
    saved (D8); the stars go after the diets.
  - **D33**: the consent text grows in `consent.points.where` (the version moved to `2026-12-v16`
    with the contracts); the export and deletion texts name the alias, publications, ratings and
    reports.
