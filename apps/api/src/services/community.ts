import { randomUUID } from 'node:crypto';
import {
  COMMUNITY_LIMITS,
  type AliasResponse,
  type AvailableRecipeCard,
  type CommunityListQuery,
  type CommunityListResponse,
  type CommunityRecipe,
  type CommunityRecipeCard,
  type DeclaredDiet,
  type Locale,
  type Nutrients,
  type NotPublishableReason,
  type OwnRecipeResponse,
  type Publication,
  type PublicationRequest,
  type RatingCount,
  type RatingSummary,
  type RecipeIngredient,
  type ReportRequest,
  type SafetyFlag,
} from '@pt/contracts';
import {
  aliasKey,
  aliasProblems,
  canPublishAgain,
  communityRecipeAllergens,
  communityRecipeDiets,
  communitySteps,
  communityTextProblems,
  declaredDietFits,
  euAllergensOf,
  hiddenForAllergies,
  itemNutrition,
  matchesCommunityFilters,
  nextAliasChange,
  publicationProblem,
  ratingMean,
  recipeBenefits,
  recipeDietOrigins,
  sortCommunityRecipes,
  statusAfterReport,
  userAllergensIn,
  visibleBenefits,
  type CommunityIngredientFacts,
  type FilterableRecipe,
} from '@pt/core';
import type {
  CommunityRecord,
  Deps,
  RatingTarget,
  RatingTotals,
  StoredPublication,
  StoredRecipe,
} from '../deps';
import { toDish, type DishCatalog } from './dishes';
import { resolveFoods, toFood, type Catalog } from './foods';
import { loadRecipe, saveRecipe, type RecipeGuardRefusal } from './recipes';

/**
 * Community recipes (spec 026): the alias, a recipe's publication, the list and screen of a recipe, the
 * stars, the reports and the copies. The rules live in `@pt/core`; this module reads the stores and
 * answers without ever naming an author but by alias (AC15).
 */

type CommunityDeps = Pick<Deps, 'store' | 'now'>;

const DAY_MS = 24 * 60 * 60 * 1000;
const dayBefore = (now: Date) => new Date(now.getTime() - DAY_MS);

// ── Alias ─────────────────────────────────────────────────────────────────────────────────────────

function aliasResponse(alias: string | null, changedAt: Date | null, now: Date): AliasResponse {
  return {
    alias,
    changedAt: changedAt?.toISOString() ?? null,
    nextChangeAt: nextAliasChange(changedAt, now)?.toISOString() ?? null,
  };
}

/** `GET /me/alias` (D3). */
export async function loadAlias(deps: CommunityDeps, userId: string): Promise<AliasResponse> {
  const { alias, changedAt } = await deps.store.getAlias(userId);
  return aliasResponse(alias, changedAt, deps.now());
}

export type AliasResult =
  | { status: 'saved'; alias: AliasResponse }
  | { status: 'text_rejected'; fields: Record<string, string> }
  | { status: 'alias_taken' }
  | { status: 'alias_change_too_soon' };

/**
 * `PUT /me/alias` (AC1, AC2): screened, unique without case or accents, and changed at most once in 30
 * days. The same alias again changes nothing.
 */
export async function changeAlias(
  deps: CommunityDeps,
  userId: string,
  alias: string,
): Promise<AliasResult> {
  const problems = aliasProblems(alias);
  if (problems[0]) return { status: 'text_rejected', fields: { alias: problems[0] } };
  const now = deps.now();
  const current = await deps.store.getAlias(userId);
  if (current.alias === alias) {
    return { status: 'saved', alias: aliasResponse(current.alias, current.changedAt, now) };
  }
  if (current.alias !== null && nextAliasChange(current.changedAt, now) !== null) {
    return { status: 'alias_change_too_soon' };
  }
  if (!(await deps.store.setAlias(userId, alias, aliasKey(alias), now))) {
    return { status: 'alias_taken' };
  }
  return { status: 'saved', alias: aliasResponse(alias, now, now) };
}

// ── What a recipe holds ───────────────────────────────────────────────────────────────────────────

/**
 * What the community knows of an ingredient: a catalog food's curated allergens and origin, else only
 * its name (a custom food or a product, or a dish of the app: unchecked, domain review).
 */
function ingredientFacts(catalog: Catalog, ingredient: RecipeIngredient): CommunityIngredientFacts {
  const food = ingredient.foodId ? catalog.byId.get(ingredient.foodId) : undefined;
  if (!food || food.origin === 'dish') {
    return { names: [ingredient.label], curatedAllergens: null, dietOrigin: null };
  }
  return {
    names: [food.nameEs, food.nameEn],
    curatedAllergens: food.allergensCurated ? euAllergensOf(food.allergens) : null,
    dietOrigin: food.dietOrigin ?? null,
  };
}

/** One serving's values: the recipe's "1 ración", or 100 g without servings. */
function perServingOf(food: {
  per100g: Nutrients;
  servings: readonly { grams: number }[];
}): Nutrients {
  return itemNutrition(food.per100g, food.servings[0]?.grams ?? 100);
}

const ratingCount = (totals: RatingTotals): RatingCount => ({
  mean: ratingMean(totals.sum, totals.count),
  count: totals.count,
});

/** The facts of a published recipe that its card and screen show (AC5–AC7). */
function describe(
  record: Pick<CommunityRecord, 'publication' | 'recipe'>,
  catalog: Catalog,
  locale: Locale,
  user: { flags: readonly SafetyFlag[]; allergies: readonly string[] },
) {
  const { publication, recipe } = record;
  const name = locale === 'en' ? recipe.food.nameEn : recipe.food.nameEs;
  const texts = [
    recipe.food.nameEs,
    recipe.food.nameEn,
    publication.description ?? '',
    publication.steps ?? '',
  ].filter((text) => text !== '');
  const facts = recipe.ingredients.map((i) => ingredientFacts(catalog, i));
  const { allergens, unchecked } = communityRecipeAllergens(texts, facts);
  const { diets, byAuthor } = communityRecipeDiets(facts, publication.declaredDiet);
  const perServing = perServingOf(recipe.food);
  const names = [...texts, ...facts.flatMap((f) => f.names)];
  return {
    name,
    perServing,
    benefits: visibleBenefits(recipeBenefits(perServing), user.flags),
    allergens,
    allergensUnchecked: unchecked,
    userAllergens: userAllergensIn({ allergens, names }, user.allergies),
    diets,
    dietByAuthor: byAuthor,
  };
}

const isVisible = (publication: StoredPublication) =>
  publication.status === 'published' && publication.withdrawnAt === null;

// ── Publication ───────────────────────────────────────────────────────────────────────────────────

function toPublication(
  stored: StoredPublication,
  rating: RatingTotals,
  saveCount: number,
): Publication {
  return {
    status: stored.status,
    removedReason: stored.status === 'removed' ? stored.removedReason : null,
    description: stored.description,
    steps: stored.steps,
    mealTypes: stored.mealTypes,
    declaredDiet: stored.declaredDiet,
    prepMinutes: stored.prepMinutes,
    rating: ratingCount(rating),
    saveCount,
    publishedAt: stored.publishedAt.toISOString(),
    updatedAt: stored.updatedAt.toISOString(),
  };
}

/** The author's view of a publication; null when never published or withdrawn (AC3). */
async function authorView(
  deps: CommunityDeps,
  foodId: string,
  stored: StoredPublication | null,
): Promise<Publication | null> {
  if (!stored || stored.withdrawnAt !== null) return null;
  const [rating, saves] = await Promise.all([
    deps.store.getRatingTotals({ foodId }),
    deps.store.countSaves([foodId]),
  ]);
  return toPublication(stored, rating, saves.get(foodId) ?? 0);
}

/**
 * `GET` and `PUT /me/recipes/:id` and a copy (D11): the recipe, its publication and the alias of the
 * recipe it copies.
 */
export async function ownRecipeResponse(
  deps: CommunityDeps,
  catalog: Catalog,
  userId: string,
  id: string,
  locale: Locale,
): Promise<OwnRecipeResponse | null> {
  const [recipe, stored, basedOn] = await Promise.all([
    loadRecipe(deps, catalog, userId, id, locale),
    deps.store.getPublication(userId, id),
    deps.store.getBasedOnAlias(userId, id),
  ]);
  if (!recipe) return null;
  return {
    recipe,
    publication: await authorView(deps, id, stored),
    basedOn: basedOn ? { alias: basedOn } : null,
  };
}

/** The user's own foods among these ingredients, whose names they typed: screened as the texts. */
async function ownIngredientProblems(
  deps: CommunityDeps,
  catalog: Catalog,
  userId: string,
  ingredients: readonly RecipeIngredient[],
): Promise<Record<string, string>> {
  const ids = ingredients.flatMap((i) =>
    i.foodId && !catalog.byId.has(i.foodId) ? [i.foodId] : [],
  );
  const foods = ids.length > 0 ? await resolveFoods(deps.store, catalog, userId, ids) : new Map();
  const fields: Record<string, string> = {};
  ingredients.forEach((ingredient, index) => {
    const food = ingredient.foodId ? foods.get(ingredient.foodId) : undefined;
    if (food?.ownerId !== userId) return;
    const problem = communityTextProblems(ingredient.label)[0];
    if (problem) fields[`ingredients.${index}`] = problem;
  });
  return fields;
}

/** A declared diet the ingredients contradict, by curated origin or by name (D2, D15). */
function dietContradicted(
  catalog: Catalog,
  declared: DeclaredDiet | null,
  ingredients: readonly RecipeIngredient[],
): boolean {
  if (!declared) return false;
  const facts = ingredients.map((i) => ingredientFacts(catalog, i));
  return !declaredDietFits(declared, recipeDietOrigins(facts));
}

/**
 * The guard of a recipe's save (AC4, D2): a recipe in the community (not withdrawn) has its name and
 * its own ingredients screened again, and keeps fitting its declared diet.
 */
export function publishedRecipeGuard(
  deps: CommunityDeps,
  catalog: Catalog,
  userId: string,
  id: string,
) {
  return async (recipe: {
    name: string;
    ingredients: RecipeIngredient[];
  }): Promise<RecipeGuardRefusal | null> => {
    const publication = await deps.store.getPublication(userId, id);
    if (!publication || publication.withdrawnAt !== null) return null;
    const fields = await ownIngredientProblems(deps, catalog, userId, recipe.ingredients);
    const nameProblem = communityTextProblems(recipe.name)[0];
    if (nameProblem) fields.name = nameProblem;
    if (Object.keys(fields).length > 0) return { status: 'text_rejected', fields };
    if (dietContradicted(catalog, publication.declaredDiet, recipe.ingredients)) {
      return { status: 'diet_mismatch' };
    }
    return null;
  };
}

export type PublishResult =
  | { status: 'published'; publication: Publication }
  | { status: 'not_found' }
  | { status: 'alias_required' }
  | { status: 'text_rejected'; fields: Record<string, string> }
  | { status: 'not_publishable'; reason: NotPublishableReason }
  | { status: 'diet_mismatch' }
  | { status: 'daily_limit' };

const emptyToNull = (text: string | null) => (text === null || text === '' ? null : text);

/**
 * `PUT /me/recipes/:id/publication` (AC1, AC2, AC4, AC13): publishes one of the user's recipes, or
 * changes what it shows. A recipe published again after a withdrawal keeps its state (D14); a removed
 * one needs a change since its removal and goes to review (D7).
 */
export async function publishRecipe(
  deps: CommunityDeps,
  catalog: Catalog,
  userId: string,
  id: string,
  request: PublicationRequest,
): Promise<PublishResult> {
  const recipe = await deps.store.getRecipe(userId, id);
  if (!recipe) return { status: 'not_found' };
  const { alias } = await deps.store.getAlias(userId);
  if (alias === null) return { status: 'alias_required' };

  const description = emptyToNull(request.description);
  const steps = emptyToNull(request.steps);
  const fields = await ownIngredientProblems(deps, catalog, userId, recipe.ingredients);
  const texts = { name: recipe.food.nameEs, description, steps };
  for (const [field, text] of Object.entries(texts)) {
    const problem = text === null ? undefined : communityTextProblems(text)[0];
    if (problem) fields[field] = problem;
  }
  if (Object.keys(fields).length > 0) return { status: 'text_rejected', fields };

  const problem = publicationProblem(
    recipe.ingredients.map((i) => ({ foodId: i.foodId, nutrients: i.nutrients })),
  );
  if (problem) return { status: 'not_publishable', reason: problem };
  if (dietContradicted(catalog, request.declaredDiet, recipe.ingredients)) {
    return { status: 'diet_mismatch' };
  }

  const now = deps.now();
  const existing = await deps.store.getPublication(userId, id);
  const publishing = !existing || existing.withdrawnAt !== null || existing.status === 'removed';
  if (publishing) {
    const made = await deps.store.countPublicationsSince(userId, dayBefore(now));
    if (made >= COMMUNITY_LIMITS.publicationsPerDay) return { status: 'daily_limit' };
  }
  if (existing?.status === 'removed') {
    const again = canPublishAgain({
      removedAt: existing.removedAt ?? existing.updatedAt,
      recipeUpdatedAt: recipe.updatedAt,
      textsChanged: existing.description !== description || existing.steps !== steps,
    });
    if (!again) return { status: 'not_publishable', reason: 'unchanged_after_removal' };
  }

  const saved = await deps.store.savePublication(
    userId,
    id,
    {
      description,
      steps,
      mealTypes: request.mealTypes,
      declaredDiet: request.declaredDiet,
      prepMinutes: request.prepMinutes,
      // A removed recipe published again goes to review (AC13); any other keeps its state (D14).
      status: existing?.status === 'removed' ? 'in_review' : (existing?.status ?? 'published'),
      // Only a removed recipe has a removal (a check of the table).
      removedReason: null,
      removedAt: null,
      withdrawnAt: null,
      publishedAt: publishing ? now : existing.publishedAt,
    },
    now,
  );
  if (!saved) return { status: 'not_found' };
  const publication = await authorView(deps, id, saved);
  return publication ? { status: 'published', publication } : { status: 'not_found' };
}

/** `DELETE /me/recipes/:id/publication` (AC3): false when there is nothing to withdraw. */
export async function withdrawRecipe(
  deps: CommunityDeps,
  userId: string,
  id: string,
): Promise<boolean> {
  return deps.store.withdrawPublication(userId, id, deps.now());
}

// ── The list ──────────────────────────────────────────────────────────────────────────────────────

interface Viewer {
  userId: string;
  flags: SafetyFlag[];
  allergies: string[];
  favourites: Set<string>;
  reported: Set<string>;
}

async function viewerOf(deps: CommunityDeps, userId: string): Promise<Viewer> {
  const [me, favourites, reported] = await Promise.all([
    deps.store.getMe(userId),
    deps.store.listFavouriteFoodIds(userId),
    deps.store.listReportedFoodIds(userId),
  ]);
  return {
    userId,
    flags: me.profile?.safetyFlags ?? [],
    allergies: me.dietaryPrefs?.allergies ?? [],
    favourites: new Set(favourites),
    reported: new Set(reported),
  };
}

/** A card with what the filters and the order read. */
interface Entry {
  card: AvailableRecipeCard;
  filterable: FilterableRecipe;
  sortable: { name: string; rating: RatingTotals; saveCount: number; publishedAt: string | null };
}

function recordEntry(
  record: CommunityRecord,
  catalog: Catalog,
  locale: Locale,
  viewer: Viewer,
): Entry {
  const { publication, recipe } = record;
  const facts = describe(record, catalog, locale, viewer);
  const publishedAt = publication.publishedAt.toISOString();
  const card: AvailableRecipeCard = {
    availability: 'available',
    id: publication.foodId,
    source: 'community',
    foodId: publication.foodId,
    name: facts.name,
    alias: record.alias,
    own: record.authorId === viewer.userId,
    rating: ratingCount(record.rating),
    saveCount: record.saveCount,
    saved: viewer.favourites.has(publication.foodId),
    perServing: { kcal: facts.perServing.kcal, proteinG: facts.perServing.proteinG },
    benefits: facts.benefits,
    prepMinutes: publication.prepMinutes,
    mealTypes: publication.mealTypes,
    diets: facts.diets,
    dietByAuthor: facts.dietByAuthor,
    allergens: facts.allergens,
    allergensUnchecked: facts.allergensUnchecked,
    userAllergens: facts.userAllergens,
    publishedAt,
  };
  return {
    card,
    filterable: {
      name: [facts.name, recipe.food.nameEs, recipe.food.nameEn].join(' '),
      benefits: facts.benefits,
      rating: record.rating,
      mealTypes: publication.mealTypes,
      diets: facts.diets,
    },
    sortable: { name: facts.name, rating: record.rating, saveCount: record.saveCount, publishedAt },
  };
}

/** The variant a dish's card logs and saves: `balanced` (D8). */
const balancedVariant = <V extends { variant: string; foodId: string }>(variants: readonly V[]) =>
  variants.find((v) => v.variant === 'balanced') ?? variants[0];

function dishEntry(
  dishId: string,
  dishes: DishCatalog,
  catalog: Catalog,
  locale: Locale,
  viewer: Viewer,
  counts: { ratings: Map<string, RatingTotals>; saves: Map<string, number> },
): Entry | null {
  const stored = dishes.byId.get(dishId);
  const dish = stored ? toDish(stored, catalog, locale) : null;
  const variant = dish
    ? balancedVariant(dish.variants.map((v) => ({ ...v, foodId: v.food.id })))
    : undefined;
  if (!dish || !variant) return null;
  const perServing = perServingOf(variant.food);
  const benefits = visibleBenefits(recipeBenefits(perServing), viewer.flags);
  const rating = counts.ratings.get(dish.id) ?? { sum: 0, count: 0 };
  const saveCount = counts.saves.get(variant.foodId) ?? 0;
  return {
    card: {
      availability: 'available',
      id: dish.id,
      source: 'dish',
      foodId: variant.foodId,
      name: dish.name,
      alias: null,
      own: false,
      rating: ratingCount(rating),
      saveCount,
      saved: viewer.favourites.has(variant.foodId),
      perServing: { kcal: perServing.kcal, proteinG: perServing.proteinG },
      benefits,
      prepMinutes: dish.prepMinutes,
      mealTypes: dish.mealTypes,
      diets: dish.diets,
      dietByAuthor: false,
      allergens: dish.allergens,
      allergensUnchecked: false,
      userAllergens: userAllergensIn(
        { allergens: dish.allergens, names: dish.names },
        viewer.allergies,
      ),
      publishedAt: null,
    },
    filterable: {
      name: dish.names.slice(0, 2).join(' '),
      benefits,
      rating,
      mealTypes: dish.mealTypes,
      diets: dish.diets,
    },
    sortable: { name: dish.name, rating, saveCount, publishedAt: null },
  };
}

/** The dish entries of these dish ids, with their stars and saves. */
async function dishEntries(
  deps: CommunityDeps,
  dishIds: readonly string[],
  dishes: DishCatalog,
  catalog: Catalog,
  locale: Locale,
  viewer: Viewer,
): Promise<Entry[]> {
  if (dishIds.length === 0) return [];
  const foodIds = dishIds.flatMap((id) => {
    const variant = balancedVariant(dishes.byId.get(id)?.variants ?? []);
    return variant ? [variant.foodId] : [];
  });
  const [ratings, saves] = await Promise.all([
    deps.store.listDishRatings(),
    deps.store.countSaves(foodIds),
  ]);
  return dishIds.flatMap((id) => {
    const entry = dishEntry(id, dishes, catalog, locale, viewer, { ratings, saves });
    return entry ? [entry] : [];
  });
}

/**
 * `GET /community/recipes` (AC5–AC7, AC12, AC14): the community's visible recipes but the ones the user
 * reported, the app's dishes, or the user's saved ones; filtered, hidden for the user's allergies unless
 * asked, sorted and paged. In "Guardadas" a recipe no longer visible is a "No disponible" card after
 * the others, whatever the filters, so it can still be removed (D16).
 */
export async function listCommunity(
  deps: CommunityDeps,
  catalogs: { catalog: Catalog; dishes: DishCatalog },
  userId: string,
  query: CommunityListQuery,
): Promise<CommunityListResponse> {
  const { catalog, dishes } = catalogs;
  const viewer = await viewerOf(deps, userId);
  const entries: Entry[] = [];
  const unavailable: CommunityRecipeCard[] = [];

  if (query.source === 'community') {
    for (const record of await deps.store.listCommunityRecipes({ visible: true })) {
      if (viewer.reported.has(record.publication.foodId)) continue;
      entries.push(recordEntry(record, catalog, query.locale, viewer));
    }
  } else if (query.source === 'dishes') {
    const ids = dishes.dishes.map((d) => d.id);
    entries.push(...(await dishEntries(deps, ids, dishes, catalog, query.locale, viewer)));
  } else {
    const saved = [...viewer.favourites];
    const records = await deps.store.listCommunityRecipes({ foodIds: saved });
    for (const record of records) {
      const id = record.publication.foodId;
      // The author's own recipe out of the community is only one of their recipes, never "No disponible".
      if (record.authorId === viewer.userId && !isVisible(record.publication)) continue;
      if (isVisible(record.publication) && !viewer.reported.has(id)) {
        entries.push(recordEntry(record, catalog, query.locale, viewer));
      } else {
        const name = query.locale === 'en' ? record.recipe.food.nameEn : record.recipe.food.nameEs;
        unavailable.push({
          availability: 'unavailable',
          id,
          source: 'community',
          foodId: id,
          name,
        });
      }
    }
    const savedDishes = dishes.dishes.flatMap((dish) => {
      const variant = balancedVariant(dish.variants);
      return variant && viewer.favourites.has(variant.foodId) ? [dish.id] : [];
    });
    entries.push(...(await dishEntries(deps, savedDishes, dishes, catalog, query.locale, viewer)));
  }

  // No calorie filter where no calorie chip is shown (AC14, D9, D15).
  const benefits = visibleBenefits(query.benefits ?? [], viewer.flags);
  const filters = {
    ...(query.query ? { query: query.query } : {}),
    benefits,
    ...(query.minStars !== undefined ? { minStars: query.minStars } : {}),
    ...(query.mealType ? { mealType: query.mealType } : {}),
    ...(query.diet ? { diet: query.diet } : {}),
  };
  const matching = entries.filter((entry) => matchesCommunityFilters(entry.filterable, filters));
  const shown = query.withAllergens
    ? matching
    : matching.filter((entry) => !hiddenForAllergies(viewer.allergies, entry.card));
  const sorted = sortCommunityRecipes(
    shown.map((entry) => ({ ...entry.sortable, entry })),
    query.sort,
  );
  const cards: CommunityRecipeCard[] = [...sorted.map((s) => s.entry.card), ...unavailable];
  const offset = query.cursor ?? 0;
  const end = offset + COMMUNITY_LIMITS.pageSize;
  return {
    recipes: cards.slice(offset, end),
    total: cards.length,
    hiddenByAllergens: matching.length - shown.length,
    nextCursor: end < cards.length ? end : null,
  };
}

// ── One recipe ────────────────────────────────────────────────────────────────────────────────────

/** A community recipe the user may open: visible, or their own in any state (AC12, AC13). */
async function openRecord(
  deps: CommunityDeps,
  userId: string,
  id: string,
): Promise<CommunityRecord | null> {
  const [record] = await deps.store.listCommunityRecipes({ foodIds: [id] });
  if (!record) return null;
  if (record.authorId !== userId && !isVisible(record.publication)) return null;
  return record;
}

const mineFor = async (deps: CommunityDeps, userId: string, target: RatingTarget) => {
  const ratings = await deps.store.listUserRatings(userId);
  const found = ratings.find((r) =>
    'foodId' in target ? r.foodId === target.foodId : r.dishId === target.dishId,
  );
  return found?.stars ?? null;
};

/**
 * `GET /community/recipes/:id` (AC8, AC15): the recipe in full. Another user's custom food shows as
 * its name and values, with no food id (Assumptions).
 */
export async function loadCommunityRecipe(
  deps: CommunityDeps,
  catalog: Catalog,
  userId: string,
  id: string,
  locale: Locale,
): Promise<CommunityRecipe | null> {
  const record = await openRecord(deps, userId, id);
  if (!record) return null;
  const { publication, recipe } = record;
  const viewer = await viewerOf(deps, userId);
  const facts = describe(record, catalog, locale, viewer);
  const ids = recipe.ingredients.flatMap((i) => (i.foodId ? [i.foodId] : []));
  const readable = await resolveFoods(deps.store, catalog, userId, ids);
  return {
    id,
    food: toFood(recipe.food, locale),
    alias: record.alias ?? '',
    own: record.authorId === userId,
    description: publication.description,
    steps: communitySteps(publication.steps),
    ingredients: recipe.ingredients.map((i) => ({
      ...i,
      foodId: i.foodId && readable.has(i.foodId) ? i.foodId : null,
    })),
    servings: recipe.food.recipe?.servings ?? 1,
    perServing: facts.perServing,
    benefits: facts.benefits,
    prepMinutes: publication.prepMinutes,
    mealTypes: publication.mealTypes,
    declaredDiet: publication.declaredDiet,
    diets: facts.diets,
    dietByAuthor: facts.dietByAuthor,
    allergens: facts.allergens,
    allergensUnchecked: facts.allergensUnchecked,
    userAllergens: facts.userAllergens,
    rating: {
      ...ratingCount(record.rating),
      mine: await mineFor(deps, userId, { foodId: id }),
    },
    saveCount: record.saveCount,
    saved: viewer.favourites.has(id),
    reported: viewer.reported.has(id),
    publishedAt: publication.publishedAt.toISOString(),
  };
}

/** `GET /dishes/:id` with its stars and saves (D8). */
export async function dishRating(
  deps: CommunityDeps,
  userId: string,
  dish: { id: string; variants: readonly { variant: string; foodId: string }[] },
): Promise<{ rating: RatingSummary; saveCount: number }> {
  const variant = balancedVariant(dish.variants);
  const [totals, mine, saves] = await Promise.all([
    deps.store.getRatingTotals({ dishId: dish.id }),
    mineFor(deps, userId, { dishId: dish.id }),
    deps.store.countSaves(variant ? [variant.foodId] : []),
  ]);
  return {
    rating: { ...ratingCount(totals), mine },
    saveCount: variant ? (saves.get(variant.foodId) ?? 0) : 0,
  };
}

// ── Stars ─────────────────────────────────────────────────────────────────────────────────────────

export type RatingResult =
  | { status: 'rated'; rating: RatingSummary }
  | { status: 'not_found' }
  | { status: 'own_recipe' }
  | { status: 'daily_limit' };

async function rate(
  deps: CommunityDeps,
  userId: string,
  target: RatingTarget,
  stars: number | null,
): Promise<RatingResult> {
  const now = deps.now();
  if (stars !== null) {
    const given = await deps.store.countRatingsSince(userId, dayBefore(now));
    if (given >= COMMUNITY_LIMITS.ratingsPerDay) return { status: 'daily_limit' };
  }
  await deps.store.setRating(userId, target, stars, now);
  const totals = await deps.store.getRatingTotals(target);
  return { status: 'rated', rating: { ...ratingCount(totals), mine: stars } };
}

/** `PUT` and `DELETE /community/recipes/:id/rating` (AC9): never one's own recipe. */
export async function rateRecipe(
  deps: CommunityDeps,
  userId: string,
  id: string,
  stars: number | null,
): Promise<RatingResult> {
  const record = await openRecord(deps, userId, id);
  if (!record) return { status: 'not_found' };
  if (record.authorId === userId) return { status: 'own_recipe' };
  return rate(deps, userId, { foodId: id }, stars);
}

/** `PUT` and `DELETE /dishes/:id/rating` (AC9, D8). */
export async function rateDish(
  deps: CommunityDeps,
  dishes: DishCatalog,
  userId: string,
  id: string,
  stars: number | null,
): Promise<RatingResult> {
  if (!dishes.byId.has(id)) return { status: 'not_found' };
  return rate(deps, userId, { dishId: id }, stars);
}

// ── Reports ───────────────────────────────────────────────────────────────────────────────────────

export type ReportResult = 'added' | 'not_found' | 'own_recipe' | 'duplicate' | 'daily_limit';

/**
 * `POST /community/recipes/:id/reports` (AC11, AC12): once per user, 10 a day; the third open report
 * sends the recipe to review in the same transaction.
 */
export async function reportRecipe(
  deps: CommunityDeps,
  userId: string,
  id: string,
  report: ReportRequest,
): Promise<ReportResult> {
  const record = await openRecord(deps, userId, id);
  if (!record) return 'not_found';
  if (record.authorId === userId) return 'own_recipe';
  if ((await deps.store.listReportedFoodIds(userId)).includes(id)) return 'duplicate';
  const now = deps.now();
  if (
    (await deps.store.countReportsSince(userId, dayBefore(now))) >= COMMUNITY_LIMITS.reportsPerDay
  ) {
    return 'daily_limit';
  }
  const note = emptyToNull(report.note);
  return deps.store.addReport(userId, id, { ...report, note }, now, statusAfterReport);
}

// ── Copies ────────────────────────────────────────────────────────────────────────────────────────

export type CopyResult =
  | { status: 'copied'; response: OwnRecipeResponse }
  | { status: 'not_found'; fields: Record<string, string> }
  | { status: 'invalid'; fields: Record<string, string> }
  | { status: 'food_limit_reached' };

/** The request that writes a copy of a recipe: every ingredient kept by a new id. */
function copyRequest(recipe: StoredRecipe, locale: Locale) {
  const kept = new Map<string, RecipeIngredient>();
  for (const ingredient of recipe.ingredients) {
    const id = randomUUID();
    kept.set(id, { ...ingredient, id });
  }
  const food = recipe.food;
  return {
    kept,
    request: {
      name: locale === 'en' ? food.nameEn : food.nameEs,
      unit: food.unit,
      servings: food.recipe?.servings ?? 1,
      totalQuantity: food.recipe?.total ?? null,
      ingredients: [...kept.keys()].map((id) => ({ kind: 'kept' as const, id })),
      servingIds: { one: randomUUID(), whole: randomUUID() },
      locale,
    },
  };
}

/**
 * `POST /community/recipes/:id/copy`: an independent copy among the user's recipes (Assumptions, D6).
 * An ingredient the user can read is computed again from its food; another user's custom food keeps
 * its snapshot without its id. The same `newId` again answers the copy already made.
 */
export async function copyRecipe(
  deps: CommunityDeps,
  catalog: Catalog,
  userId: string,
  id: string,
  newId: string,
  locale: Locale,
): Promise<CopyResult> {
  const existing = await ownRecipeResponse(deps, catalog, userId, newId, locale);
  if (existing) return { status: 'copied', response: existing };
  const record = await openRecord(deps, userId, id);
  if (!record || !isVisible(record.publication)) {
    return { status: 'not_found', fields: { id: 'not_found' } };
  }
  const ids = record.recipe.ingredients.flatMap((i) => (i.foodId ? [i.foodId] : []));
  const readable = await resolveFoods(deps.store, catalog, userId, ids);
  const source: StoredRecipe = {
    ...record.recipe,
    ingredients: record.recipe.ingredients.map((i) => ({
      ...i,
      foodId: i.foodId && readable.has(i.foodId) ? i.foodId : null,
    })),
  };
  const { kept, request } = copyRequest(source, locale);
  const saved = await saveRecipe(deps, catalog, userId, newId, request, {
    kept,
    basedOnRecipeId: id,
  });
  switch (saved.status) {
    case 'saved': {
      const response = await ownRecipeResponse(deps, catalog, userId, newId, locale);
      return response
        ? { status: 'copied', response }
        : { status: 'not_found', fields: { newId: 'not_found' } };
    }
    case 'food_limit_reached':
      return { status: 'food_limit_reached' };
    case 'not_found':
      return { status: 'not_found', fields: { newId: 'not_found' } };
    case 'invalid':
      return { status: 'invalid', fields: saved.fields };
    default:
      return { status: 'invalid', fields: { id: saved.status } };
  }
}
