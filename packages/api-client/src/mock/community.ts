/**
 * The mock's community recipes (spec 026), with the API's rules (`apps/api/src/services/community.ts`)
 * and the same `@pt/core` functions. A publication, a rating, a report and a copy's original live on the
 * record of the user who made them; the community is found by reading every record.
 *
 * The mock catalog has no curated allergens or origins: every catalog food counts as curated, with the
 * allergens and the origin its names give. A custom food stays unchecked, as in the API.
 *
 * The human's review (`community:review`) is the storage key `MOCK_COMMUNITY_REVIEW_KEY`, so an E2E or a
 * person testing `web:mock` can restore or remove a recipe:
 * `{ "reviews": [{ "recipeId": "…", "action": "remove", "reason": "Publicidad" }] }`. Each review is
 * applied once, when the recipe's state allows it (D17), then removed.
 */
import {
  AliasRequestSchema,
  COMMUNITY_LIMITS,
  CommunityIdParamSchema,
  CommunityListQuerySchema,
  CommunityRecipeQuerySchema,
  CopyRecipeRequestSchema,
  DishIdParamSchema,
  EU_ALLERGENS,
  PublicationRequestSchema,
  RatingRequestSchema,
  RecipeIdParamSchema,
  ReportRequestSchema,
  type AliasResponse,
  type ApiErrorCode,
  type AvailableRecipeCard,
  type CommunityExport,
  type CommunityListResponse,
  type CommunityRecipe,
  type CommunityRecipeCard,
  type CommunityStatus,
  type DeclaredDiet,
  type DietaryPrefs,
  type DietOrigin,
  type Dish,
  type EuAllergen,
  type Food,
  type Locale,
  type MealType,
  type Nutrients,
  type Profile,
  type Publication,
  type RatingCount,
  type RatingSummary,
  type Recipe,
  type RecipeIngredient,
  type RecipeUpsertRequest,
  type ReportReason,
  type ReportResolution,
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
  hiddenForAllergies,
  itemNutrition,
  matchesCommunityFilters,
  nameAllergens,
  nameDietOrigins,
  nextAliasChange,
  publicationProblem,
  ratingMean,
  recipeBenefits,
  recipeDietOrigins,
  recipeInLocale,
  sortCommunityRecipes,
  statusAfterReport,
  userAllergensIn,
  visibleBenefits,
  type CommunityIngredientFacts,
  type FilterableRecipe,
} from '@pt/core';
import type { z } from 'zod';
import type { ApiClient, ApiError } from '../client';
import type { KeyValueStorage } from './backend';
import { mockDishById, mockDishList } from './dishes';
import { MOCK_CATALOG, type MockCatalogFood } from './foods';
import type { MockUser } from './identity';

/** Storage key of the human's review of recipes in review (AC13). */
export const MOCK_COMMUNITY_REVIEW_KEY = 'pt.mock-community-review.v1';

export interface MockCommunityReview {
  recipeId: string;
  action: 'restore' | 'remove';
  /** Shown to the author when removed. */
  reason?: string;
}

export interface MockPublication {
  description: string | null;
  steps: string | null;
  mealTypes: MealType[];
  declaredDiet: DeclaredDiet | null;
  prepMinutes: number | null;
  status: CommunityStatus;
  removedReason: string | null;
  removedAt: string | null;
  withdrawnAt: string | null;
  publishedAt: string;
  updatedAt: string;
  /** The last save of the recipe itself (D7). */
  recipeUpdatedAt: string;
}

export interface MockRating {
  foodId: string | null;
  dishId: string | null;
  stars: number;
  updatedAt: string;
}

export interface MockReport {
  foodId: string;
  reason: ReportReason;
  note: string | null;
  createdAt: string;
  resolvedAt: string | null;
  resolution: ReportResolution | null;
}

/** What the community stores on a user's record, and what it reads there. */
export interface MockCommunityRecord {
  alias: { alias: string; key: string; changedAt: string } | null;
  /** By recipe id; withdrawn ones kept (D14). */
  publications: Record<string, MockPublication>;
  ratings: MockRating[];
  reports: MockReport[];
  /** A copy's original recipe, by the copy's id (D6). */
  copiedFrom: Record<string, string>;
  profile: Profile | null;
  dietaryPrefs: DietaryPrefs | null;
  customFoods: Food[];
  recipeIngredients: Record<string, RecipeIngredient[]>;
  favourites: { foodId: string; createdAt: string }[];
}

export const emptyCommunityRecord = (): Pick<
  MockCommunityRecord,
  'alias' | 'publications' | 'ratings' | 'reports' | 'copiedFrom'
> => ({ alias: null, publications: {}, ratings: [], reports: [], copiedFrom: {} });

export interface StoreRecipeOptions {
  /** Ingredients to keep by id when the recipe is new: a copy keeps the original's. */
  kept?: ReadonlyMap<string, RecipeIngredient>;
}

export interface MockCommunityContext<R extends MockCommunityRecord> {
  db: Record<string, R>;
  now: () => Date;
  persist: () => void;
  storage?: KeyValueStorage;
  authenticateWithConsent: () => Promise<{ user: MockUser; record: R }>;
  fail: (code: ApiErrorCode, fields?: Record<string, string>) => ApiError;
  parse: <S extends z.ZodType>(schema: S, body: unknown) => z.infer<S>;
  /** A food the user may read, community recipes included. */
  findFood: (record: R, id: string, locale: Locale) => Food | null;
  /** A recipe as `GET /me/recipes/:id` returns it. */
  recipeOf: (record: R, food: Food, ingredients: RecipeIngredient[], locale: Locale) => Recipe;
  /** `PUT /me/recipes/:id` without its guard, for a copy; throws the API's errors. */
  storeRecipe: (
    userId: string,
    record: R,
    id: string,
    request: RecipeUpsertRequest,
    options: StoreRecipeOptions,
  ) => Recipe;
}

type CommunityMethods = Pick<
  ApiClient,
  | 'ownRecipe'
  | 'alias'
  | 'setAlias'
  | 'publishRecipe'
  | 'withdrawRecipe'
  | 'communityRecipes'
  | 'communityRecipe'
  | 'rateRecipe'
  | 'rateDish'
  | 'dishWithRating'
  | 'reportRecipe'
  | 'copyRecipe'
>;

const DAY_MS = 24 * 60 * 60 * 1000;
const ORIGIN_ORDER: DietOrigin[] = ['meat', 'fish', 'dairy_egg', 'plant'];
const catalogById = new Map(MOCK_CATALOG.map((food) => [food.id, food]));

/** The mock's curation of a catalog food: from its names (see the module's comment). */
function curated(food: MockCatalogFood): { allergens: EuAllergen[]; origin: DietOrigin } {
  const found = new Set([...nameAllergens(food.nameEs), ...nameAllergens(food.nameEn)]);
  const origins = new Set(nameDietOrigins(food.nameEs));
  return {
    allergens: EU_ALLERGENS.filter((tag) => found.has(tag)),
    origin: ORIGIN_ORDER.find((origin) => origins.has(origin)) ?? 'plant',
  };
}

function ingredientFacts(ingredient: RecipeIngredient): CommunityIngredientFacts {
  const food = ingredient.foodId ? catalogById.get(ingredient.foodId) : undefined;
  if (!food) return { names: [ingredient.label], curatedAllergens: null, dietOrigin: null };
  const { allergens, origin } = curated(food);
  return { names: [food.nameEs, food.nameEn], curatedAllergens: allergens, dietOrigin: origin };
}

const perServingOf = (food: Food): Nutrients =>
  itemNutrition(food.per100g, food.servings[0]?.grams ?? 100);

const emptyToNull = (text: string | null) => (text === null || text === '' ? null : text);

const isVisible = (publication: MockPublication) =>
  publication.status === 'published' && publication.withdrawnAt === null;

export function createMockCommunity<R extends MockCommunityRecord>(ctx: MockCommunityContext<R>) {
  const { db, now, persist, storage, fail, parse } = ctx;
  const dayBefore = () => new Date(now().getTime() - DAY_MS).toISOString();

  /** A published recipe with its author's record (any state). */
  interface Located {
    authorId: string;
    author: R;
    food: Food;
    ingredients: RecipeIngredient[];
    publication: MockPublication;
  }

  function locate(foodId: string): Located | null {
    for (const [authorId, author] of Object.entries(db)) {
      const publication = author.publications?.[foodId];
      const food = author.customFoods.find((f) => f.id === foodId && f.origin === 'recipe');
      if (publication && food) {
        return {
          authorId,
          author,
          food,
          ingredients: author.recipeIngredients[foodId] ?? [],
          publication,
        };
      }
    }
    return null;
  }

  function located(): Located[] {
    return Object.keys(db).flatMap((authorId) =>
      Object.keys(db[authorId]?.publications ?? {}).flatMap((id) => {
        const found = locate(id);
        return found && found.authorId === authorId ? [found] : [];
      }),
    );
  }

  const records = () => Object.values(db);

  function ratingTotals(target: { foodId?: string; dishId?: string }) {
    let sum = 0;
    let count = 0;
    for (const record of records()) {
      for (const rating of record.ratings ?? []) {
        const hit = target.foodId
          ? rating.foodId === target.foodId
          : rating.dishId === target.dishId;
        if (hit) {
          sum += rating.stars;
          count += 1;
        }
      }
    }
    return { sum, count };
  }

  const ratingCount = (totals: { sum: number; count: number }): RatingCount => ({
    mean: ratingMean(totals.sum, totals.count),
    count: totals.count,
  });

  const saveCount = (foodId: string) =>
    records().filter((record) => record.favourites.some((f) => f.foodId === foodId)).length;

  const openReports = (foodId: string) =>
    records().flatMap((record) =>
      (record.reports ?? []).filter((r) => r.foodId === foodId && r.resolvedAt === null),
    );

  /** The reviews of the storage key that can be applied now, applied and removed (AC13). */
  function applyReviews() {
    let reviews: MockCommunityReview[];
    try {
      const raw = storage?.getItem(MOCK_COMMUNITY_REVIEW_KEY);
      if (!raw) return;
      reviews = (JSON.parse(raw) as { reviews: MockCommunityReview[] }).reviews;
    } catch {
      return;
    }
    const at = now().toISOString();
    const left = reviews.filter((review) => {
      const found = locate(review.recipeId);
      const from: CommunityStatus[] =
        review.action === 'restore' ? ['in_review', 'removed'] : ['in_review', 'published'];
      if (!found || !from.includes(found.publication.status)) return true;
      const publication = found.publication;
      if (review.action === 'restore') {
        Object.assign(publication, { status: 'published', removedReason: null, removedAt: null });
      } else {
        Object.assign(publication, {
          status: 'removed',
          removedReason: review.reason ?? 'Moderación',
          removedAt: at,
        });
      }
      publication.updatedAt = at;
      for (const report of openReports(review.recipeId)) {
        report.resolvedAt = at;
        report.resolution = review.action === 'restore' ? 'restored' : 'removed';
      }
      return false;
    });
    if (left.length === reviews.length) return;
    storage?.setItem(MOCK_COMMUNITY_REVIEW_KEY, JSON.stringify({ reviews: left }));
    persist();
  }

  async function session() {
    const result = await ctx.authenticateWithConsent();
    applyReviews();
    return result;
  }

  // ── What a recipe holds ───────────────────────────────────────────────────────────────────────

  interface Viewer {
    userId: string;
    record: R;
    flags: SafetyFlag[];
    allergies: string[];
    favourites: Set<string>;
    reported: Set<string>;
  }

  const viewerOf = (userId: string, record: R): Viewer => ({
    userId,
    record,
    flags: record.profile?.safetyFlags ?? [],
    allergies: record.dietaryPrefs?.allergies ?? [],
    favourites: new Set(record.favourites.map((f) => f.foodId)),
    reported: new Set((record.reports ?? []).map((r) => r.foodId)),
  });

  function describe(found: Located, locale: Locale, viewer: Viewer) {
    const { food, ingredients, publication } = found;
    const name = recipeInLocale(food, locale).name;
    const texts = [food.name, publication.description ?? '', publication.steps ?? ''].filter(
      (text) => text !== '',
    );
    const facts = ingredients.map(ingredientFacts);
    const { allergens, unchecked } = communityRecipeAllergens(texts, facts);
    const { diets, byAuthor } = communityRecipeDiets(facts, publication.declaredDiet);
    const perServing = perServingOf(food);
    const names = [...texts, ...facts.flatMap((f) => f.names)];
    return {
      name,
      perServing,
      benefits: visibleBenefits(recipeBenefits(perServing), viewer.flags),
      allergens,
      allergensUnchecked: unchecked,
      userAllergens: userAllergensIn({ allergens, names }, viewer.allergies),
      diets,
      dietByAuthor: byAuthor,
    };
  }

  function toPublication(foodId: string, stored: MockPublication): Publication {
    return {
      status: stored.status,
      removedReason: stored.status === 'removed' ? stored.removedReason : null,
      description: stored.description,
      steps: stored.steps,
      mealTypes: stored.mealTypes,
      declaredDiet: stored.declaredDiet,
      prepMinutes: stored.prepMinutes,
      rating: ratingCount(ratingTotals({ foodId })),
      saveCount: saveCount(foodId),
      publishedAt: stored.publishedAt,
      updatedAt: stored.updatedAt,
    };
  }

  /** The author's view: null when never published or withdrawn (AC3). */
  const authorView = (foodId: string, stored: MockPublication | undefined) =>
    stored && stored.withdrawnAt === null ? toPublication(foodId, stored) : null;

  /** The author's own foods among these ingredients, whose names they typed: screened (D15). */
  function ownIngredientProblems(record: R, ingredients: readonly RecipeIngredient[]) {
    const fields: Record<string, string> = {};
    ingredients.forEach((ingredient, index) => {
      const own = record.customFoods.some((f) => f.id === ingredient.foodId);
      const problem = own ? communityTextProblems(ingredient.label)[0] : undefined;
      if (problem) fields[`ingredients.${index}`] = problem;
    });
    return fields;
  }

  const dietContradicted = (
    declared: DeclaredDiet | null,
    ingredients: readonly RecipeIngredient[],
  ) =>
    declared !== null &&
    !declaredDietFits(declared, recipeDietOrigins(ingredients.map(ingredientFacts)));

  // ── Hooks of the rest of the mock ─────────────────────────────────────────────────────────────

  /** Another user's recipe in the community, readable as a food: logged, planned, saved (AC8). */
  function publishedFood(id: string, locale: Locale): Food | null {
    const found = locate(id);
    return found && isVisible(found.publication) ? recipeInLocale(found.food, locale) : null;
  }

  /**
   * A recipe's save (AC4, D2): a recipe in the community has its name and its own ingredients screened
   * again, and keeps fitting its declared diet. Throws the API's 400.
   */
  function guardRecipeSave(record: R, id: string, name: string, ingredients: RecipeIngredient[]) {
    const publication = record.publications?.[id];
    if (!publication || publication.withdrawnAt !== null) return;
    const fields = ownIngredientProblems(record, ingredients);
    const nameProblem = communityTextProblems(name)[0];
    if (nameProblem) fields.name = nameProblem;
    if (Object.keys(fields).length > 0) throw fail('text_rejected', fields);
    if (dietContradicted(publication.declaredDiet, ingredients)) throw fail('diet_mismatch');
  }

  /** After a recipe's save: its publication knows when (D7). */
  function recipeSaved(record: R, id: string) {
    const publication = record.publications?.[id];
    if (publication) publication.recipeUpdatedAt = now().toISOString();
  }

  /** A deleted recipe leaves the community with its publication. */
  function recipeDeleted(record: R, id: string) {
    if (record.publications) delete record.publications[id];
    if (record.copiedFrom) delete record.copiedFrom[id];
  }

  function exportOf(record: R): CommunityExport {
    return {
      alias: record.alias?.alias ?? null,
      aliasChangedAt: record.alias?.changedAt ?? null,
      publications: Object.entries(record.publications ?? {})
        .sort(([, a], [, b]) => a.publishedAt.localeCompare(b.publishedAt))
        .map(([recipeId, p]) => ({
          recipeId,
          status: p.status,
          removedReason: p.status === 'removed' ? p.removedReason : null,
          description: p.description,
          steps: p.steps,
          mealTypes: p.mealTypes,
          declaredDiet: p.declaredDiet,
          prepMinutes: p.prepMinutes,
          publishedAt: p.publishedAt,
          updatedAt: p.updatedAt,
          withdrawnAt: p.withdrawnAt,
        })),
      ratings: (record.ratings ?? []).map((r) => ({ ...r })),
      reports: (record.reports ?? []).map((r) => ({ ...r })),
    };
  }

  // ── The list ──────────────────────────────────────────────────────────────────────────────────

  interface Entry {
    card: AvailableRecipeCard;
    filterable: FilterableRecipe;
    sortable: {
      name: string;
      rating: { sum: number; count: number };
      saveCount: number;
      publishedAt: string | null;
    };
  }

  function recipeEntry(found: Located, locale: Locale, viewer: Viewer): Entry {
    const { publication, food } = found;
    const facts = describe(found, locale, viewer);
    const rating = ratingTotals({ foodId: food.id });
    const saves = saveCount(food.id);
    return {
      card: {
        availability: 'available',
        id: food.id,
        source: 'community',
        foodId: food.id,
        name: facts.name,
        alias: found.author.alias?.alias ?? null,
        own: found.authorId === viewer.userId,
        rating: ratingCount(rating),
        saveCount: saves,
        saved: viewer.favourites.has(food.id),
        perServing: { kcal: facts.perServing.kcal, proteinG: facts.perServing.proteinG },
        benefits: facts.benefits,
        prepMinutes: publication.prepMinutes,
        mealTypes: publication.mealTypes,
        diets: facts.diets,
        dietByAuthor: facts.dietByAuthor,
        allergens: facts.allergens,
        allergensUnchecked: facts.allergensUnchecked,
        userAllergens: facts.userAllergens,
        publishedAt: publication.publishedAt,
      },
      filterable: {
        name: facts.name,
        benefits: facts.benefits,
        rating,
        mealTypes: publication.mealTypes,
        diets: facts.diets,
      },
      sortable: {
        name: facts.name,
        rating,
        saveCount: saves,
        publishedAt: publication.publishedAt,
      },
    };
  }

  const balancedOf = (dish: Dish) =>
    dish.variants.find((v) => v.variant === 'balanced') ?? dish.variants[0];

  function dishEntry(dish: Dish, viewer: Viewer): Entry | null {
    const variant = balancedOf(dish);
    if (!variant) return null;
    const perServing = perServingOf(variant.food);
    const benefits = visibleBenefits(recipeBenefits(perServing), viewer.flags);
    const rating = ratingTotals({ dishId: dish.id });
    const saves = saveCount(variant.food.id);
    return {
      card: {
        availability: 'available',
        id: dish.id,
        source: 'dish',
        foodId: variant.food.id,
        name: dish.name,
        alias: null,
        own: false,
        rating: ratingCount(rating),
        saveCount: saves,
        saved: viewer.favourites.has(variant.food.id),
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
      sortable: { name: dish.name, rating, saveCount: saves, publishedAt: null },
    };
  }

  /** A community recipe the user may open: visible, or their own in any state (AC12, AC13). */
  function openable(userId: string, id: string): Located | null {
    const found = locate(id);
    if (!found) return null;
    return found.authorId === userId || isVisible(found.publication) ? found : null;
  }

  function rate(record: R, target: { foodId?: string; dishId?: string }, stars: number | null) {
    const at = now().toISOString();
    record.ratings ??= [];
    const matches = (r: MockRating) =>
      target.foodId ? r.foodId === target.foodId : r.dishId === target.dishId;
    if (stars !== null) {
      const given = record.ratings.filter((r) => r.updatedAt >= dayBefore()).length;
      if (given >= COMMUNITY_LIMITS.ratingsPerDay) throw fail('daily_limit');
    }
    record.ratings = record.ratings.filter((r) => !matches(r));
    if (stars !== null) {
      record.ratings.push({
        foodId: target.foodId ?? null,
        dishId: target.dishId ?? null,
        stars,
        updatedAt: at,
      });
    }
    persist();
    return { ...ratingCount(ratingTotals(target)), mine: stars } satisfies RatingSummary;
  }

  const mineFor = (record: R, target: { foodId?: string; dishId?: string }) =>
    (record.ratings ?? []).find((r) =>
      target.foodId ? r.foodId === target.foodId : r.dishId === target.dishId,
    )?.stars ?? null;

  function ownRecipeOf(record: R, id: string, locale: Locale) {
    const food = record.customFoods.find((f) => f.id === id && f.origin === 'recipe');
    if (!food) return null;
    const original = record.copiedFrom?.[id];
    const originalAlias = original ? (locate(original)?.author.alias?.alias ?? null) : null;
    return {
      recipe: ctx.recipeOf(record, food, record.recipeIngredients[id] ?? [], locale),
      publication: authorView(id, record.publications?.[id]),
      basedOn: originalAlias ? { alias: originalAlias } : null,
    };
  }

  const methods: CommunityMethods = {
    ownRecipe: async (id, locale) => {
      const { record } = await session();
      const { id: recipeId } = parse(RecipeIdParamSchema, { id });
      const response = ownRecipeOf(record, recipeId, locale);
      if (!response) throw fail('not_found', { id: 'not_found' });
      return response;
    },

    alias: async () => {
      const { record } = await session();
      return aliasResponse(record);
    },

    setAlias: async (alias) => {
      const { record } = await session();
      const request = parse(AliasRequestSchema, { alias });
      const problem = aliasProblems(request.alias)[0];
      if (problem) throw fail('text_rejected', { alias: problem });
      const at = now();
      if (record.alias?.alias === request.alias) return aliasResponse(record);
      if (record.alias && nextAliasChange(new Date(record.alias.changedAt), at) !== null) {
        throw fail('alias_change_too_soon');
      }
      const key = aliasKey(request.alias);
      if (records().some((other) => other !== record && other.alias?.key === key)) {
        throw fail('alias_taken', { alias: 'taken' });
      }
      record.alias = { alias: request.alias, key, changedAt: at.toISOString() };
      persist();
      return aliasResponse(record);
    },

    publishRecipe: async (id, body) => {
      const { record } = await session();
      const { id: recipeId } = parse(RecipeIdParamSchema, { id });
      const request = parse(PublicationRequestSchema, body);
      const food = record.customFoods.find((f) => f.id === recipeId && f.origin === 'recipe');
      if (!food) throw fail('not_found', { id: 'not_found' });
      if (!record.alias) throw fail('alias_required');
      const ingredients = record.recipeIngredients[recipeId] ?? [];
      const description = emptyToNull(request.description);
      const steps = emptyToNull(request.steps);
      const fields = ownIngredientProblems(record, ingredients);
      for (const [field, text] of Object.entries({ name: food.name, description, steps })) {
        const problem = text === null ? undefined : communityTextProblems(text)[0];
        if (problem) fields[field] = problem;
      }
      if (Object.keys(fields).length > 0) throw fail('text_rejected', fields);
      const problem = publicationProblem(
        ingredients.map((i) => ({ foodId: i.foodId, nutrients: i.nutrients })),
      );
      if (problem) throw fail('not_publishable', { recipe: problem });
      if (dietContradicted(request.declaredDiet, ingredients)) {
        throw fail('diet_mismatch', { declaredDiet: 'diet_mismatch' });
      }
      record.publications ??= {};
      const existing = record.publications[recipeId];
      const at = now().toISOString();
      const publishing =
        !existing || existing.withdrawnAt !== null || existing.status === 'removed';
      if (publishing) {
        const made = Object.values(record.publications).filter(
          (p) => p.publishedAt >= dayBefore(),
        ).length;
        if (made >= COMMUNITY_LIMITS.publicationsPerDay) throw fail('daily_limit');
      }
      if (existing?.status === 'removed') {
        const again = canPublishAgain({
          removedAt: new Date(existing.removedAt ?? existing.updatedAt),
          recipeUpdatedAt: new Date(existing.recipeUpdatedAt),
          textsChanged: existing.description !== description || existing.steps !== steps,
        });
        if (!again) throw fail('not_publishable', { recipe: 'unchanged_after_removal' });
      }
      const saved: MockPublication = {
        description,
        steps,
        mealTypes: request.mealTypes,
        declaredDiet: request.declaredDiet,
        prepMinutes: request.prepMinutes,
        // A removed recipe published again goes to review (AC13); any other keeps its state (D14).
        status: existing?.status === 'removed' ? 'in_review' : (existing?.status ?? 'published'),
        removedReason: null,
        removedAt: null,
        withdrawnAt: null,
        publishedAt: publishing ? at : existing.publishedAt,
        updatedAt: at,
        recipeUpdatedAt: existing?.recipeUpdatedAt ?? at,
      };
      record.publications[recipeId] = saved;
      persist();
      return authorView(recipeId, saved);
    },

    withdrawRecipe: async (id) => {
      const { record } = await session();
      const { id: recipeId } = parse(RecipeIdParamSchema, { id });
      const publication = record.publications?.[recipeId];
      if (!publication || publication.withdrawnAt !== null) {
        throw fail('not_found', { id: 'not_found' });
      }
      publication.withdrawnAt = now().toISOString();
      persist();
    },

    communityRecipes: async (filters, cursor) => {
      const { user, record } = await session();
      const query = parse(CommunityListQuerySchema, {
        source: filters.source,
        sort: filters.sort,
        locale: filters.locale,
        ...(filters.query ? { query: filters.query } : {}),
        ...(filters.benefits?.length ? { benefits: filters.benefits.join(',') } : {}),
        ...(filters.minStars !== undefined ? { minStars: String(filters.minStars) } : {}),
        ...(filters.mealType ? { mealType: filters.mealType } : {}),
        ...(filters.diet ? { diet: filters.diet } : {}),
        ...(filters.withAllergens ? { withAllergens: 'true' } : {}),
        ...(cursor ? { cursor: String(cursor) } : {}),
      });
      const viewer = viewerOf(user.userId, record);
      const entries: Entry[] = [];
      const unavailable: CommunityRecipeCard[] = [];
      const dishes = mockDishList(query.locale).dishes;
      if (query.source === 'community') {
        for (const found of located()) {
          if (!isVisible(found.publication) || viewer.reported.has(found.food.id)) continue;
          entries.push(recipeEntry(found, query.locale, viewer));
        }
      } else if (query.source === 'dishes') {
        for (const dish of dishes) {
          const entry = dishEntry(dish, viewer);
          if (entry) entries.push(entry);
        }
      } else {
        for (const { foodId } of record.favourites) {
          const found = locate(foodId);
          if (!found) continue;
          const visible = isVisible(found.publication);
          // The author's own recipe out of the community is only one of their recipes (D16).
          if (found.authorId === user.userId && !visible) continue;
          if (visible && !viewer.reported.has(foodId)) {
            entries.push(recipeEntry(found, query.locale, viewer));
          } else {
            const name = recipeInLocale(found.food, query.locale).name;
            unavailable.push({
              availability: 'unavailable',
              id: foodId,
              source: 'community',
              foodId,
              name,
            });
          }
        }
        for (const dish of dishes) {
          const variant = balancedOf(dish);
          const entry =
            variant && viewer.favourites.has(variant.food.id) ? dishEntry(dish, viewer) : null;
          if (entry) entries.push(entry);
        }
      }
      // No calorie filter where no calorie chip is shown (AC14, D9, D15).
      const benefits = visibleBenefits(query.benefits ?? [], viewer.flags);
      const matching = entries.filter((entry) =>
        matchesCommunityFilters(entry.filterable, {
          ...(query.query ? { query: query.query } : {}),
          benefits,
          ...(query.minStars !== undefined ? { minStars: query.minStars } : {}),
          ...(query.mealType ? { mealType: query.mealType } : {}),
          ...(query.diet ? { diet: query.diet } : {}),
        }),
      );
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
      } satisfies CommunityListResponse;
    },

    communityRecipe: async (id, locale) => {
      const { user, record } = await session();
      const params = parse(CommunityIdParamSchema, { id });
      const { locale: lang } = parse(CommunityRecipeQuerySchema, { locale });
      const found = openable(user.userId, params.id);
      if (!found) throw fail('not_found', { id: 'not_found' });
      const viewer = viewerOf(user.userId, record);
      const facts = describe(found, lang, viewer);
      const { food, publication } = found;
      return {
        id: food.id,
        food: recipeInLocale(food, lang),
        alias: found.author.alias?.alias ?? '',
        own: found.authorId === user.userId,
        description: publication.description,
        steps: communitySteps(publication.steps),
        ingredients: found.ingredients.map((i) => ({
          ...i,
          foodId: i.foodId && ctx.findFood(record, i.foodId, 'es') ? i.foodId : null,
        })),
        servings: food.recipe?.servings ?? 1,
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
          ...ratingCount(ratingTotals({ foodId: food.id })),
          mine: mineFor(record, { foodId: food.id }),
        },
        saveCount: saveCount(food.id),
        saved: viewer.favourites.has(food.id),
        reported: viewer.reported.has(food.id),
        publishedAt: publication.publishedAt,
      } satisfies CommunityRecipe;
    },

    rateRecipe: async (id, stars) => {
      const { user, record } = await session();
      const params = parse(CommunityIdParamSchema, { id });
      if (stars !== null) parse(RatingRequestSchema, { stars });
      const found = openable(user.userId, params.id);
      if (!found) throw fail('not_found', { id: 'not_found' });
      if (found.authorId === user.userId) throw fail('own_recipe');
      return rate(record, { foodId: params.id }, stars);
    },

    rateDish: async (id, stars) => {
      const { record } = await session();
      const params = parse(DishIdParamSchema, { id });
      if (stars !== null) parse(RatingRequestSchema, { stars });
      if (!mockDishById(params.id, 'es')) throw fail('not_found', { id: 'not_found' });
      return rate(record, { dishId: params.id }, stars);
    },

    dishWithRating: async (id, locale) => {
      const { record } = await session();
      const params = parse(DishIdParamSchema, { id });
      const dish = mockDishById(params.id, locale);
      if (!dish) throw fail('not_found', { id: 'not_found' });
      const variant = balancedOf(dish);
      return {
        dish,
        rating: {
          ...ratingCount(ratingTotals({ dishId: dish.id })),
          mine: mineFor(record, { dishId: dish.id }),
        },
        saveCount: variant ? saveCount(variant.food.id) : 0,
      };
    },

    reportRecipe: async (id, body) => {
      const { user, record } = await session();
      const params = parse(CommunityIdParamSchema, { id });
      const request = parse(ReportRequestSchema, body);
      const found = openable(user.userId, params.id);
      if (!found) throw fail('not_found', { id: 'not_found' });
      if (found.authorId === user.userId) throw fail('own_recipe');
      record.reports ??= [];
      if (record.reports.some((r) => r.foodId === params.id)) throw fail('already_reported');
      if (
        record.reports.filter((r) => r.createdAt >= dayBefore()).length >=
        COMMUNITY_LIMITS.reportsPerDay
      ) {
        throw fail('daily_limit');
      }
      record.reports.push({
        foodId: params.id,
        reason: request.reason,
        note: emptyToNull(request.note),
        createdAt: now().toISOString(),
        resolvedAt: null,
        resolution: null,
      });
      // The third open report sends it to review in the same request (AC12).
      found.publication.status = statusAfterReport(
        found.publication.status,
        openReports(params.id).length,
      );
      persist();
    },

    copyRecipe: async (id, newId, locale) => {
      const { user, record } = await session();
      const params = parse(CommunityIdParamSchema, { id });
      const request = parse(CopyRecipeRequestSchema, { newId, locale });
      const existing = ownRecipeOf(record, request.newId, request.locale);
      if (existing) return existing;
      const found = openable(user.userId, params.id);
      if (!found || !isVisible(found.publication)) throw fail('not_found', { id: 'not_found' });
      const kept = new Map<string, RecipeIngredient>();
      for (const ingredient of found.ingredients) {
        const keptId = crypto.randomUUID();
        const readable = ingredient.foodId && ctx.findFood(record, ingredient.foodId, 'es');
        kept.set(keptId, {
          ...ingredient,
          id: keptId,
          foodId: readable ? ingredient.foodId : null,
        });
      }
      const food = found.food;
      ctx.storeRecipe(
        user.userId,
        record,
        request.newId,
        {
          name: recipeInLocale(food, request.locale).name,
          unit: food.unit,
          servings: food.recipe?.servings ?? 1,
          totalQuantity: food.recipe?.totalQuantity ?? null,
          ingredients: [...kept.keys()].map((keptId) => ({ kind: 'kept' as const, id: keptId })),
          servingIds: { one: crypto.randomUUID(), whole: crypto.randomUUID() },
          locale: request.locale,
        },
        { kept },
      );
      record.copiedFrom ??= {};
      record.copiedFrom[request.newId] = params.id;
      persist();
      const response = ownRecipeOf(record, request.newId, request.locale);
      if (!response) throw fail('not_found', { newId: 'not_found' });
      return response;
    },
  };

  function aliasResponse(record: R): AliasResponse {
    const changedAt = record.alias ? new Date(record.alias.changedAt) : null;
    return {
      alias: record.alias?.alias ?? null,
      changedAt: record.alias?.changedAt ?? null,
      nextChangeAt: nextAliasChange(changedAt, now())?.toISOString() ?? null,
    };
  }

  return { methods, publishedFood, guardRecipeSave, recipeSaved, recipeDeleted, exportOf };
}
