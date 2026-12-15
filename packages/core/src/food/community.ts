import {
  COMMUNITY_LIMITS,
  RECIPE_BENEFITS,
  type CommunitySort,
  type CommunityStatus,
  type DeclaredDiet,
  type DietOrigin,
  type DishDiet,
  type EuAllergen,
  type MealType,
  type NotPublishableReason,
  type Nutrients,
  type RecipeBenefit,
  type SafetyFlag,
  type TextProblem,
  EU_ALLERGENS,
} from '@pt/contracts';
import { dietsFor } from '../plan/dish-check';
import { allergyTags, mentionsAllergy, nameAllergens, nameDietOrigins } from './allergens';
import { normalizeSearchText } from './search';

/**
 * Community recipes (spec 026): the benefits computed from the values, the ratings' order, the alias
 * and the screening of what a user publishes, the moderation state, and a recipe's allergens and diets.
 */

// ── Benefits ──────────────────────────────────────────────────────────────────────────────────────

export type BenefitValues = Pick<Nutrients, 'kcal' | 'proteinG' | 'carbsG' | 'fatG'>;

/** Float slack, so a share exactly on its threshold counts (20 g of 400 kcal is 20 %). */
const EPSILON = 1e-9;

/**
 * The benefits of a serving (Assumptions, AC6): labels for filtering, not health claims. The shares
 * are of the serving's kcal, with 4 kcal per g of protein and carbohydrate and 9 per g of fat.
 */
export function recipeBenefits(perServing: BenefitValues): RecipeBenefit[] {
  const b = COMMUNITY_LIMITS.benefits;
  const { kcal } = perServing;
  const share = (kcalOfNutrient: number, threshold: number) =>
    kcal > 0 && kcalOfNutrient + EPSILON >= threshold * kcal;
  const holds: Record<RecipeBenefit, boolean> = {
    high_protein:
      share(perServing.proteinG * 4, b.highProteinKcalShare) &&
      perServing.proteinG + EPSILON >= b.highProteinMinG,
    high_carb: share(perServing.carbsG * 4, b.highCarbKcalShare),
    high_fat: share(perServing.fatG * 9, b.highFatKcalShare),
    up_to_400_kcal: kcal <= b.lightKcalMax + EPSILON,
  };
  return RECIPE_BENEFITS.filter((benefit) => holds[benefit]);
}

/** Under `ed_soft_stop` no calorie filter or chip is offered (AC14, D9). */
export function visibleBenefits(
  benefits: readonly RecipeBenefit[],
  flags: readonly SafetyFlag[],
): RecipeBenefit[] {
  return flags.includes('ed_soft_stop')
    ? benefits.filter((benefit) => benefit !== 'up_to_400_kcal')
    : [...benefits];
}

// ── Ratings ───────────────────────────────────────────────────────────────────────────────────────

/** `(5 × 3.5 + sum) / (5 + n)`: one 5-star rating does not top the list (AC10). */
export function bayesianRating(sum: number, count: number): number {
  const { bayesianPrior, bayesianWeight } = COMMUNITY_LIMITS;
  return (bayesianWeight * bayesianPrior + sum) / (bayesianWeight + count);
}

/** The mean a card shows, to one decimal; null without ratings (AC5). */
export function ratingMean(sum: number, count: number): number | null {
  return count > 0 ? Math.round((sum / count) * 10) / 10 : null;
}

// ── Alias and screening ───────────────────────────────────────────────────────────────────────────

/** The alias without case or accents: two aliases with the same key are the same (D5). */
export function aliasKey(alias: string): string {
  return alias.trim().normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

/** An alias may not pass for the app or its staff (decision of the screening). */
const RESERVED_IN_ALIAS = [
  'admin',
  'moderador',
  'moderator',
  'soporte',
  'support',
  'personaltrainer',
  'oficial',
  'official',
  'staff',
  'anthropic',
  'claude',
];

const CONTACT_PATTERNS = [
  // An email.
  /[^\s@]+@[^\s@]+\.[a-z]{2,}/i,
  // A link.
  /\bhttps?:\/\//i,
  /\bwww\./i,
  // A domain.
  /\b[a-z0-9-]+\.(com|es|net|org|io|me|app|ly|co|info|eu|shop|store|link|gg|tv|xyz|online|site|blog)\b/i,
  // A social handle (an email is caught above).
  /(^|[\s(])@[a-z0-9._]{2,}/i,
  // A phone number: nine digits or more, with single spaces, dots or dashes between them.
  /(?:\+\d{1,3}[\s.-]?)?(?:\d[\s.-]?){8,}\d/,
];

/** Platforms whose name invites to contact the author elsewhere, normalised. */
const CONTACT_WORDS = [
  'instagram',
  'insta',
  'telegram',
  'whatsapp',
  'wasap',
  'tiktok',
  'onlyfans',
  'snapchat',
  'facebook',
  'twitter',
  'youtube',
  'twitch',
];

/**
 * Slurs and strong insults, es and en, normalised (lowercase, no accents), whole words in any plural.
 * Words that are also ordinary in a recipe ("cono", "gitano", "retrasado") are left out on purpose.
 */
const OFFENSIVE = [
  'puta',
  'puto',
  'hijoputa',
  'maricon',
  'marica',
  'bollera',
  'sudaca',
  'negrata',
  'panchito',
  'mongolo',
  'mongolico',
  'subnormal',
  'gilipollas',
  'cabron',
  'zorra',
  'malparido',
  'nigger',
  'nigga',
  'faggot',
  'dyke',
  'retard',
  'retarded',
  'spic',
  'kike',
  'chink',
  'tranny',
  'whore',
  'slut',
  'cunt',
  'bitch',
  'fuck',
  'fucking',
  'motherfucker',
];

/**
 * Terms that promote disordered eating, normalised, as words or phrases (the professional reviews
 * the list). "Purgar" is left out: "purgar las almejas" is ordinary cooking.
 */
const DISORDERED_EATING = [
  ['proana'],
  ['promia'],
  ['pro', 'ana'],
  ['pro', 'mia'],
  ['ana', 'y', 'mia'],
  ['thinspo'],
  ['thinspiration'],
  ['bonespo'],
  ['meanspo'],
  ['laxante'],
  ['laxative'],
  ['vomitar'],
  ['provocar', 'el', 'vomito'],
  ['ayuno', 'extremo'],
  ['dejar', 'de', 'comer'],
  ['no', 'comer', 'nada'],
  ['saltarse', 'comidas'],
  ['saltar', 'comidas'],
  ['starve', 'yourself'],
  ['skip', 'meals'],
  ['body', 'check'],
];

const tokensOf = (text: string): string[] => normalizeSearchText(text).split(' ').filter(Boolean);

/** A word or one of its plurals. */
const sameWord = (word: string, term: string) =>
  word === term || word === `${term}s` || word === `${term}es`;

function hasPhrase(tokens: readonly string[], words: readonly string[]): boolean {
  for (let start = 0; start + words.length <= tokens.length; start++) {
    if (words.every((word, i) => sameWord(tokens[start + i] ?? '', word))) return true;
  }
  return false;
}

/**
 * Why a published text is refused (AC2): contact details, an offensive word, a term that promotes
 * disordered eating. Each problem once, in that order; empty when the text can be published.
 */
export function communityTextProblems(text: string): TextProblem[] {
  const tokens = tokensOf(text);
  const problems: TextProblem[] = [];
  if (
    CONTACT_PATTERNS.some((pattern) => pattern.test(text)) ||
    tokens.some((token) => CONTACT_WORDS.includes(token))
  ) {
    problems.push('contact_details');
  }
  if (tokens.some((token) => OFFENSIVE.some((term) => sameWord(token, term)))) {
    problems.push('offensive');
  }
  if (DISORDERED_EATING.some((words) => hasPhrase(tokens, words))) {
    problems.push('disordered_eating');
  }
  return problems;
}

/** Why an alias is refused (AC2): the screening of a text, or a name of the app or its staff. */
export function aliasProblems(alias: string): TextProblem[] {
  const problems = communityTextProblems(alias);
  const compact = aliasKey(alias).replace(/[._-]/g, '');
  if (RESERVED_IN_ALIAS.some((word) => compact.includes(word))) problems.push('reserved');
  return problems;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** When the alias can change again (once every 30 days); null when it can change now. */
export function nextAliasChange(changedAt: Date | null, now: Date): Date | null {
  if (!changedAt) return null;
  const next = new Date(changedAt.getTime() + COMMUNITY_LIMITS.aliasChangeDays * DAY_MS);
  return next.getTime() > now.getTime() ? next : null;
}

// ── Publication and moderation ────────────────────────────────────────────────────────────────────

/** A published recipe goes to review at the third open report from different users (AC12). */
export function statusAfterReport(current: CommunityStatus, openReports: number): CommunityStatus {
  return current === 'published' && openReports >= COMMUNITY_LIMITS.reportThreshold
    ? 'in_review'
    : current;
}

/** Why a recipe cannot be published (AC1): fewer than two ingredients, or a deleted one. */
export function publicationProblem(
  ingredients: readonly { foodId: string | null }[],
): NotPublishableReason | null {
  if (ingredients.length < COMMUNITY_LIMITS.ingredientsMin) return 'too_few_ingredients';
  if (ingredients.some((i) => i.foodId === null)) return 'deleted_ingredient';
  return null;
}

/** A removed recipe is published again only after a change of the recipe or its texts (AC13, D7). */
export function canPublishAgain(input: {
  removedAt: Date;
  recipeUpdatedAt: Date;
  textsChanged: boolean;
}): boolean {
  return input.textsChanged || input.recipeUpdatedAt.getTime() > input.removedAt.getTime();
}

/** Whether curated origins fit a declared diet: no meat or fish if vegetarian, only plant if vegan. */
export function declaredDietFits(declared: DeclaredDiet, origins: readonly DietOrigin[]): boolean {
  return dietsFor(origins).includes(declared);
}

/** The steps of a community recipe, one per line, without empty lines or the numbers typed. */
export function communitySteps(text: string | null): string[] {
  if (!text) return [];
  return text
    .split(/\r?\n/)
    .map((line) =>
      line
        .trim()
        .replace(/^(\d+[.)-]|[-•*])\s*/, '')
        .trim(),
    )
    .filter((line) => line !== '');
}

// ── Allergens and diets ───────────────────────────────────────────────────────────────────────────

/** What the community knows of an ingredient (Assumptions). */
export interface CommunityIngredientFacts {
  /** Its names in every language, or the snapshot's label when the food is not readable. */
  names: string[];
  /** Curated EU-14 tags, traces included; null when the food has none (custom or not curated). */
  curatedAllergens: EuAllergen[] | null;
  /** Curated origin; null when the food has none. */
  dietOrigin: DietOrigin | null;
}

/**
 * A recipe's allergens (AC7): the curated tags of its ingredients plus what the allergy dictionary finds
 * in the recipe's and the ingredients' names; unchecked when an ingredient has no curated tags.
 */
export function communityRecipeAllergens(
  recipeName: string,
  ingredients: readonly CommunityIngredientFacts[],
): { allergens: EuAllergen[]; unchecked: boolean } {
  const found = new Set<EuAllergen>(nameAllergens(recipeName));
  for (const ingredient of ingredients) {
    for (const tag of ingredient.curatedAllergens ?? []) found.add(tag);
    for (const name of ingredient.names) for (const tag of nameAllergens(name)) found.add(tag);
  }
  return {
    allergens: EU_ALLERGENS.filter((tag) => found.has(tag)),
    unchecked: ingredients.some((i) => i.curatedAllergens === null),
  };
}

/**
 * The user's allergies a recipe holds (AC7): the EU tags the dictionary maps them to, then the
 * allergies it does not read ("kiwi"), as typed, when a name mentions them.
 */
export function userAllergensIn(
  recipe: { allergens: readonly EuAllergen[]; names: readonly string[] },
  allergies: readonly string[],
): string[] {
  const { tags, byName } = allergyTags(allergies);
  return [
    ...tags.filter((tag) => recipe.allergens.includes(tag)),
    ...byName.filter((allergy) => recipe.names.some((name) => mentionsAllergy(name, allergy))),
  ];
}

/** For a user with allergies, a recipe with one of them or with unchecked allergens is hidden (AC7). */
export function hiddenForAllergies(
  allergies: readonly string[],
  recipe: { userAllergens: readonly string[]; allergensUnchecked: boolean },
): boolean {
  return allergies.length > 0 && (recipe.userAllergens.length > 0 || recipe.allergensUnchecked);
}

const DECLARED_DIETS: Record<DeclaredDiet, DishDiet[]> = {
  vegetarian: ['omnivore', 'pescatarian', 'vegetarian'],
  vegan: ['omnivore', 'pescatarian', 'vegetarian', 'vegan'],
};

/**
 * The diets a community recipe fits (AC6): from the curated origins when every ingredient has one;
 * else from its author's declaration, "según su autor"; else from the names of the ingredients
 * without an origin, as the user's own recipes in spec 025 (D4).
 */
export function communityRecipeDiets(
  ingredients: readonly CommunityIngredientFacts[],
  declared: DeclaredDiet | null,
): { diets: DishDiet[]; byAuthor: boolean } {
  const checked = ingredients.every((i) => i.dietOrigin !== null);
  if (checked) {
    return {
      diets: dietsFor(ingredients.flatMap((i) => (i.dietOrigin ? [i.dietOrigin] : []))),
      byAuthor: false,
    };
  }
  if (declared) return { diets: [...DECLARED_DIETS[declared]], byAuthor: true };
  const origins = ingredients.flatMap((i) =>
    i.dietOrigin ? [i.dietOrigin] : i.names.flatMap(nameDietOrigins),
  );
  return { diets: dietsFor(origins), byAuthor: false };
}

// ── Filters and order ─────────────────────────────────────────────────────────────────────────────

export interface CommunityFilters {
  query?: string;
  benefits?: readonly RecipeBenefit[];
  minStars?: number;
  mealType?: MealType;
  diet?: DishDiet;
}

export interface FilterableRecipe {
  name: string;
  benefits: readonly RecipeBenefit[];
  rating: { sum: number; count: number };
  mealTypes: readonly MealType[];
  diets: readonly DishDiet[];
}

/**
 * Whether a recipe passes the filters (AC5, AC6): every word of the search starts a word of the name,
 * every benefit holds, the mean shown reaches the stars with enough ratings, and it suits the meal
 * and the diet.
 */
export function matchesCommunityFilters(
  recipe: FilterableRecipe,
  filters: CommunityFilters,
): boolean {
  if (filters.query) {
    const words = tokensOf(recipe.name);
    const wanted = tokensOf(filters.query);
    if (!wanted.every((part) => words.some((word) => word.startsWith(part)))) return false;
  }
  if (filters.benefits?.some((benefit) => !recipe.benefits.includes(benefit))) return false;
  if (filters.minStars !== undefined) {
    const mean = ratingMean(recipe.rating.sum, recipe.rating.count);
    if (
      recipe.rating.count < COMMUNITY_LIMITS.minRatingsForStarFilter ||
      mean === null ||
      mean < filters.minStars
    ) {
      return false;
    }
  }
  if (filters.mealType && !recipe.mealTypes.includes(filters.mealType)) return false;
  if (filters.diet && !recipe.diets.includes(filters.diet)) return false;
  return true;
}

export interface SortableRecipe {
  name: string;
  rating: { sum: number; count: number };
  saveCount: number;
  /** Null for a dish of the app. */
  publishedAt: string | null;
}

const byBayesian = (a: SortableRecipe, b: SortableRecipe) =>
  bayesianRating(b.rating.sum, b.rating.count) - bayesianRating(a.rating.sum, a.rating.count) ||
  b.rating.count - a.rating.count;
const byNewest = (a: SortableRecipe, b: SortableRecipe) =>
  (b.publishedAt ?? '').localeCompare(a.publishedAt ?? '');
const byName = (a: SortableRecipe, b: SortableRecipe) => a.name.localeCompare(b.name);

/** "Mejor valoradas", "Más recientes" or "Más guardadas" (AC6, AC10), in a new list. */
export function sortCommunityRecipes<T extends SortableRecipe>(
  recipes: readonly T[],
  sort: CommunitySort,
): T[] {
  const compare = {
    top_rated: (a: T, b: T) => byBayesian(a, b) || byNewest(a, b) || byName(a, b),
    newest: (a: T, b: T) => byNewest(a, b) || byName(a, b),
    most_saved: (a: T, b: T) => b.saveCount - a.saveCount || byBayesian(a, b) || byName(a, b),
  }[sort];
  return [...recipes].sort(compare);
}
