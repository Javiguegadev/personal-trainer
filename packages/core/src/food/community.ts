import {
  ALIAS_PATTERN,
  COMMUNITY_LIMITS,
  MEAL_TYPES,
  RECIPE_BENEFITS,
  type CommunitySort,
  type CommunityStatus,
  type DeclaredDiet,
  type DietOrigin,
  type DietType,
  type DishDiet,
  type EuAllergen,
  type MealType,
  type NotPublishableReason,
  type PublicationRequest,
  type Nutrients,
  type RecipeBenefit,
  type SafetyFlag,
  type TextProblem,
  EU_ALLERGENS,
} from '@pt/contracts';
import { NO_DECREASE_FLAGS } from '../nutrition/targets';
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
 * Values whose macros bring more energy than their kcal allow: 4 P + 4 C + 9 F above 1.2 × kcal + 10
 * (fiber and alcohol only add energy, so the other way is plausible). A custom food's values are typed
 * by its author, so a recipe could claim numbers it does not have (domain review).
 */
export function valuesImplausible(values: BenefitValues): boolean {
  const fromMacros = 4 * values.proteinG + 4 * values.carbsG + 9 * values.fatG;
  return fromMacros > 1.2 * values.kcal + 10;
}

/**
 * The benefits of a serving (Assumptions, AC6): labels for filtering, not health claims. The shares
 * are of the serving's kcal, with 4 kcal per g of protein and carbohydrate and 9 per g of fat. Values
 * that do not add up give none.
 */
export function recipeBenefits(perServing: BenefitValues): RecipeBenefit[] {
  if (valuesImplausible(perServing)) return [];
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

/**
 * No calorie filter or chip under `ed_soft_stop` (AC14, D9), nor for the users whose targets never go
 * down (teens, a low BMI: spec 025 D6 leaves out the `light` versions for them).
 */
export function visibleBenefits(
  benefits: readonly RecipeBenefit[],
  flags: readonly SafetyFlag[],
): RecipeBenefit[] {
  const noCalories =
    flags.includes('ed_soft_stop') || flags.some((flag) => NO_DECREASE_FLAGS.includes(flag));
  return noCalories ? benefits.filter((b) => b !== 'up_to_400_kcal') : [...benefits];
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

/** An alias may not pass for the app or its staff, anywhere in it. */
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

/** Professional titles, as whole words of an alias: no user may pass for a professional. */
const RESERVED_WORDS = [
  'nutricionista',
  'dietista',
  'medico',
  'medica',
  'doctor',
  'doctora',
  'dr',
  'dra',
  'nutritionist',
  'dietitian',
  'dietician',
];

const CONTACT_PATTERNS = [
  // An email.
  /[^\s@]+@[^\s@]+\.[a-z]{2,}/i,
  // A link.
  /\bhttps?:\/\//i,
  /\bwww\./i,
  // A domain, in lower case: "la cebolla.Es mejor" is a missing space.
  /\b[a-z0-9-]+\.(com|es|net|org|io|me|app|ly|co|info|eu|shop|store|link|gg|tv|xyz|online|site|blog)\b/,
  // A social handle with a letter (an email is caught above; "@180ºC" is a temperature).
  /(^|[\s(])@(?=[a-z0-9._]*[a-z])[a-z0-9._]{2,}/i,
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
 * Words that are also ordinary ("cono", "gitano", "retrasado", "panchitos", "Kike") are left out.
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
 * the list). Left out on purpose: "purgar" ("purgar las almejas"), "dejar de comer" ("… carne"),
 * "saltarse comidas" ("para no saltarse comidas") and "laxante" alone ("el efecto laxante de las
 * ciruelas").
 */
const DISORDERED_EATING = [
  ['proana'],
  ['promia'],
  ['proanorexia'],
  ['probulimia'],
  ['pro', 'ana'],
  ['pro', 'mia'],
  ['pro', 'anorexia'],
  ['pro', 'bulimia'],
  ['anamia'],
  ['ana', 'mia'],
  ['ana', 'y', 'mia'],
  ['dieta', 'ana'],
  ['dieta', 'mia'],
  ['dieta', 'abc'],
  ['abc', 'diet'],
  ['thinspo'],
  ['thinspiration'],
  ['bonespo'],
  ['meanspo'],
  ['edtwt'],
  ['thigh', 'gap'],
  ['bodycheck'],
  ['body', 'check'],
  ['tomar', 'laxante'],
  ['usar', 'laxante'],
  ['take', 'laxative'],
  ['laxante', 'para', 'adelgazar'],
  ['diuretico', 'para', 'adelgazar'],
  ['pastilla', 'para', 'adelgazar'],
  ['vomitar'],
  ['provocar', 'el', 'vomito'],
  ['provocarse', 'el', 'vomito'],
  ['purgarse'],
  ['me', 'purgo'],
  ['ayuno', 'extremo'],
  ['ayuno', 'seco'],
  ['dry', 'fasting'],
  ['no', 'comer', 'nada'],
  ['starve', 'yourself'],
];

const tokensOf = (text: string): string[] => normalizeSearchText(text).split(' ').filter(Boolean);

const LEET: Record<string, string> = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't' };

/** A word of letters and digits read as letters ("pr0ana", "th1nspo"); any other as it is. */
const unLeet = (token: string) =>
  /[a-z]/.test(token) && /\d/.test(token)
    ? token.replace(/[013457]/g, (digit) => LEET[digit] ?? digit)
    : token;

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
  const read = tokens.map(unLeet);
  const problems: TextProblem[] = [];
  if (
    CONTACT_PATTERNS.some((pattern) => pattern.test(text)) ||
    tokens.some((token) => CONTACT_WORDS.includes(token))
  ) {
    problems.push('contact_details');
  }
  if (read.some((token) => OFFENSIVE.some((term) => sameWord(token, term)))) {
    problems.push('offensive');
  }
  if (DISORDERED_EATING.some((words) => hasPhrase(read, words))) {
    problems.push('disordered_eating');
  }
  return problems;
}

/**
 * Why an alias is refused (AC2): the screening of a text, a name of the app or its staff, or a
 * professional title as a word of it.
 */
export function aliasProblems(alias: string): TextProblem[] {
  const problems = communityTextProblems(alias);
  const compact = aliasKey(alias).replace(/[._-]/g, '');
  if (
    RESERVED_IN_ALIAS.some((word) => compact.includes(word)) ||
    tokensOf(alias).some((token) => RESERVED_WORDS.includes(token))
  ) {
    problems.push('reserved');
  }
  return problems;
}

/**
 * What an alias field must change (AC1, AC2): its form (3–24 letters, digits, `.`, `_` or `-`), then
 * the first screening problem; null when it can be sent. Spaces around it do not count.
 */
export function aliasFieldProblem(text: string): TextProblem | 'alias_format' | null {
  const alias = text.trim();
  if (
    alias.length < COMMUNITY_LIMITS.aliasMin ||
    alias.length > COMMUNITY_LIMITS.aliasMax ||
    !ALIAS_PATTERN.test(alias)
  ) {
    return 'alias_format';
  }
  return aliasProblems(alias)[0] ?? null;
}

// ── The "Publicar" sheet ─────────────────────────────────────────────────────────────────────────

/** What the "Publicar en la comunidad" sheet holds as typed (AC1, decision D1). */
export interface PublicationFormFields {
  /** The alias typed, or null when the user has one already. */
  alias: string | null;
  description: string;
  steps: string;
  mealTypes: readonly MealType[];
  declaredDiet: DeclaredDiet | null;
  prepMinutes: string;
}

export type PublicationFormField = 'alias' | 'description' | 'steps' | 'prepMinutes';
export type PublicationFormError = TextProblem | 'alias_format' | 'prep_minutes';

export type ParsedPublicationForm =
  | { ok: true; alias: string | null; request: PublicationRequest }
  | { ok: false; errors: Partial<Record<PublicationFormField, PublicationFormError>> };

const textOrNull = (text: string) => {
  const trimmed = text.trim();
  return trimmed === '' ? null : trimmed;
};

/**
 * The sheet's fields as the API's request, screened as the API screens them (AC2), so the field says
 * what to change before anything is sent. Empty texts and time are null; the meals follow the day.
 */
export function parsePublicationForm(fields: PublicationFormFields): ParsedPublicationForm {
  const errors: Partial<Record<PublicationFormField, PublicationFormError>> = {};
  const alias = fields.alias === null ? null : fields.alias.trim();
  if (alias !== null) {
    const problem = aliasFieldProblem(alias);
    if (problem) errors.alias = problem;
  }
  const description = textOrNull(fields.description);
  const steps = textOrNull(fields.steps);
  for (const [field, text] of [
    ['description', description],
    ['steps', steps],
  ] as const) {
    const problem = text === null ? undefined : communityTextProblems(text)[0];
    if (problem) errors[field] = problem;
  }
  const minutesText = fields.prepMinutes.trim();
  let prepMinutes: number | null = null;
  if (minutesText !== '') {
    const minutes = /^\d+$/.test(minutesText) ? Number(minutesText) : Number.NaN;
    if (minutes >= COMMUNITY_LIMITS.prepMinutesMin && minutes <= COMMUNITY_LIMITS.prepMinutesMax) {
      prepMinutes = minutes;
    } else {
      errors.prepMinutes = 'prep_minutes';
    }
  }
  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return {
    ok: true,
    alias,
    request: {
      description,
      steps,
      mealTypes: MEAL_TYPES.filter((meal) => fields.mealTypes.includes(meal)),
      declaredDiet: fields.declaredDiet,
      prepMinutes,
    },
  };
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

/**
 * Why a recipe cannot be published (AC1): fewer than two ingredients, a deleted one, or one whose
 * values do not add up (domain review: the community would see numbers the recipe does not have).
 */
export function publicationProblem(
  ingredients: readonly { foodId: string | null; nutrients: BenefitValues }[],
): NotPublishableReason | null {
  if (ingredients.length < COMMUNITY_LIMITS.ingredientsMin) return 'too_few_ingredients';
  if (ingredients.some((i) => i.foodId === null)) return 'deleted_ingredient';
  if (ingredients.some((i) => valuesImplausible(i.nutrients))) return 'implausible_values';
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

/** Whether origins fit a declared diet: no meat or fish if vegetarian, only plant if vegan. */
export function declaredDietFits(declared: DeclaredDiet, origins: readonly DietOrigin[]): boolean {
  return dietsFor(origins).includes(declared);
}

/** The steps of a community recipe, one per line, without empty lines or the numbers typed. */
export function communitySteps(text: string | null): string[] {
  if (!text) return [];
  return (
    text
      .split(/\r?\n/)
      // "1." or "2)" numbers a step; "250-300 g" and "1.5 l" are quantities.
      .map((line) =>
        line
          .trim()
          .replace(/^(?:\d+[.)-](?!\d)|[-•*])\s*/, '')
          .trim(),
      )
      .filter((line) => line !== '')
  );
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
 * in the ingredients' names and in the recipe's own texts (its name, description and steps: "servir con
 * nueces picadas", as spec 025 reads a dish's steps); unchecked when an ingredient has no curated tags.
 */
export function communityRecipeAllergens(
  texts: readonly string[],
  ingredients: readonly CommunityIngredientFacts[],
): { allergens: EuAllergen[]; unchecked: boolean } {
  const found = new Set<EuAllergen>(texts.flatMap(nameAllergens));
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
 * allergies it does not read ("kiwi"), as typed, when a name or a text of the recipe mentions them.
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

/** The origins of a recipe's ingredients: curated, or what each name says (spec 025 D4). */
export function recipeDietOrigins(ingredients: readonly CommunityIngredientFacts[]): DietOrigin[] {
  return ingredients.flatMap((i) =>
    i.dietOrigin ? [i.dietOrigin] : i.names.flatMap(nameDietOrigins),
  );
}

/**
 * The diets a community recipe fits (AC6). Every ingredient curated: from their origins. Otherwise a
 * stranger's recipe is not trusted on its names alone (domain review: "Mi caldo" may be chicken
 * stock): with a declaration, the declared diet as far as the names allow, "según su autor"; without
 * one, omnivore only.
 */
export function communityRecipeDiets(
  ingredients: readonly CommunityIngredientFacts[],
  declared: DeclaredDiet | null,
): { diets: DishDiet[]; byAuthor: boolean } {
  if (ingredients.every((i) => i.dietOrigin !== null)) {
    return { diets: dietsFor(recipeDietOrigins(ingredients)), byAuthor: false };
  }
  if (!declared) return { diets: ['omnivore'], byAuthor: false };
  const allowed = dietsFor(recipeDietOrigins(ingredients));
  return { diets: DECLARED_DIETS[declared].filter((d) => allowed.includes(d)), byAuthor: true };
}

// ── Filters and order ─────────────────────────────────────────────────────────────────────────────

export interface CommunityFilters {
  query?: string;
  benefits?: readonly RecipeBenefit[];
  minStars?: number;
  mealType?: MealType;
  diet?: DishDiet;
}

/**
 * The diet filter's first value (AC6): the profile's diet. Every recipe fits an omnivore, and "otra"
 * says nothing the filter can use, so neither sets one.
 */
export function defaultCommunityDiet(dietType: DietType | null): DishDiet | undefined {
  return dietType === 'omnivore' || dietType === 'other' || dietType === null
    ? undefined
    : dietType;
}

/** The filters set, for the "Filtros" button: each benefit, the stars, the meal and the diet. */
export function communityFilterCount(filters: CommunityFilters): number {
  return (
    (filters.benefits?.length ?? 0) +
    (filters.minStars !== undefined ? 1 : 0) +
    (filters.mealType ? 1 : 0) +
    (filters.diet ? 1 : 0)
  );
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
