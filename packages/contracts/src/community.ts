import { z } from 'zod';
import {
  FoodSchema,
  MealTypeSchema,
  NutrientsSchema,
  RecipeIngredientSchema,
  RecipeSchema,
} from './food';
import { DishDietSchema, DishResponseSchema, EuAllergenSchema } from './meal-plan';
import { LocaleSchema } from './profile';

/**
 * Community recipes (spec 026): a user's recipe (spec 020) published under a public alias, saved as a
 * favourite (spec 005), rated with stars, reported, and browsed with the app's dishes (spec 025).
 */

/** Letters (accents too), digits, `.`, `_` and `-` (AC1). */
export const ALIAS_PATTERN = /^[\p{L}0-9._-]+$/u;

/** Limits and thresholds of the community (Assumptions, AC1, AC6, AC10, AC11). */
export const COMMUNITY_LIMITS = {
  aliasMin: 3,
  aliasMax: 24,
  /** An alias changes at most once in this many days. */
  aliasChangeDays: 30,
  descriptionMax: 500,
  stepsMax: 2000,
  /** The time a recipe takes, in minutes (decision D1: optional). */
  prepMinutesMin: 1,
  prepMinutesMax: 240,
  /** A published recipe has at least this many ingredients, none of them deleted (AC1). */
  ingredientsMin: 2,
  reportNoteMax: 300,
  /** The moderator's reason a removed recipe shows its author (AC13). */
  removedReasonMax: 300,
  /** Open reports from different users that send a recipe to review (AC12). */
  reportThreshold: 3,
  /** Per user and 24 hours. */
  publicationsPerDay: 10,
  reportsPerDay: 10,
  ratingsPerDay: 200,
  pageSize: 20,
  queryMax: 60,
  starsMin: 1,
  starsMax: 5,
  /** Bayesian mean `(weight × prior + sum) / (weight + n)` for "Mejor valoradas" (AC10). */
  bayesianPrior: 3.5,
  bayesianWeight: 5,
  /** The star filter counts a mean only from this many ratings (AC6). */
  minRatingsForStarFilter: 3,
  /** The star filter's minimums (AC6). */
  minStarsOptions: [3, 4, 4.5],
  /** Benefits per serving (Assumptions; the professional reviews them). */
  benefits: {
    /** ≥ 20 % of kcal from protein (Regulation 1924/2006 "high protein") and ≥ 15 g a serving. */
    highProteinKcalShare: 0.2,
    highProteinMinG: 15,
    highCarbKcalShare: 0.55,
    highFatKcalShare: 0.4,
    /** "Hasta 400 kcal por ración". */
    lightKcalMax: 400,
  },
} as const;

export const RecipeBenefitSchema = z.enum([
  'high_protein',
  'high_carb',
  'high_fat',
  'up_to_400_kcal',
]);
export type RecipeBenefit = z.infer<typeof RecipeBenefitSchema>;
export const RECIPE_BENEFITS = RecipeBenefitSchema.options;

/** A diet the author may declare (Assumptions); checked against the ingredients' origins. */
export const DeclaredDietSchema = z.enum(['vegetarian', 'vegan']);
export type DeclaredDiet = z.infer<typeof DeclaredDietSchema>;

export const CommunityStatusSchema = z.enum(['published', 'in_review', 'removed']);
export type CommunityStatus = z.infer<typeof CommunityStatusSchema>;

export const ReportReasonSchema = z.enum([
  'inappropriate',
  'spam',
  'dangerous',
  'false_data',
  'other',
]);
export type ReportReason = z.infer<typeof ReportReasonSchema>;

export const ReportResolutionSchema = z.enum(['restored', 'removed']);
export type ReportResolution = z.infer<typeof ReportResolutionSchema>;

/**
 * Why a text or an alias is refused (AC2): contact details (emails, phone numbers, URLs, handles), an
 * offensive word, a term that promotes disordered eating, or an alias reserved for the app.
 */
export const TextProblemSchema = z.enum([
  'contact_details',
  'offensive',
  'disordered_eating',
  'reserved',
]);
export type TextProblem = z.infer<typeof TextProblemSchema>;

/** Why a recipe cannot be published (409 `not_publishable`, AC1, AC13). */
export const NotPublishableReasonSchema = z.enum([
  'too_few_ingredients',
  'deleted_ingredient',
  'unchanged_after_removal',
  /** An ingredient's values do not add up (domain review). */
  'implausible_values',
]);
export type NotPublishableReason = z.infer<typeof NotPublishableReasonSchema>;

const datetime = z.iso.datetime({ offset: true });

// ── Alias ─────────────────────────────────────────────────────────────────────────────────────────

export const AliasSchema = z
  .string()
  .trim()
  .min(COMMUNITY_LIMITS.aliasMin)
  .max(COMMUNITY_LIMITS.aliasMax)
  .regex(ALIAS_PATTERN);

/** `PUT /me/alias` (AC1, AC2). */
export const AliasRequestSchema = z.object({ alias: AliasSchema });
export type AliasRequest = z.infer<typeof AliasRequestSchema>;

/** `GET` and `PUT /me/alias`: the alias and when it can change again (decision D3). */
export const AliasResponseSchema = z.object({
  alias: z.string().nullable(),
  changedAt: datetime.nullable(),
  /** Null when it can change now. */
  nextChangeAt: datetime.nullable(),
});
export type AliasResponse = z.infer<typeof AliasResponseSchema>;

// ── Publication ───────────────────────────────────────────────────────────────────────────────────

/** `PUT /me/recipes/:id/publication` (AC1, AC4): what the community shows besides the recipe. */
export const PublicationRequestSchema = z.object({
  description: z.string().trim().max(COMMUNITY_LIMITS.descriptionMax).nullable(),
  steps: z.string().trim().max(COMMUNITY_LIMITS.stepsMax).nullable(),
  mealTypes: z
    .array(MealTypeSchema)
    .refine((list) => new Set(list).size === list.length, { message: 'duplicate meal type' }),
  declaredDiet: DeclaredDietSchema.nullable(),
  prepMinutes: z
    .number()
    .int()
    .min(COMMUNITY_LIMITS.prepMinutesMin)
    .max(COMMUNITY_LIMITS.prepMinutesMax)
    .nullable(),
});
export type PublicationRequest = z.infer<typeof PublicationRequestSchema>;

/** Ratings as aggregates (AC15): the mean to one decimal, null without ratings. */
export const RatingCountSchema = z.object({
  mean: z.number().min(1).max(5).nullable(),
  count: z.number().int().min(0),
});
export type RatingCount = z.infer<typeof RatingCountSchema>;

/** A recipe's publication as its author sees it (AC3, AC12, AC13). */
export const PublicationSchema = z.object({
  status: CommunityStatusSchema,
  /** The moderator's reason, shown to the author once removed (AC13). */
  removedReason: z.string().nullable(),
  description: z.string().nullable(),
  steps: z.string().nullable(),
  mealTypes: z.array(MealTypeSchema),
  declaredDiet: DeclaredDietSchema.nullable(),
  prepMinutes: z.number().int().nullable(),
  rating: RatingCountSchema,
  saveCount: z.number().int().min(0),
  publishedAt: datetime,
  updatedAt: datetime,
});
export type Publication = z.infer<typeof PublicationSchema>;

export const PublicationResponseSchema = z.object({ publication: PublicationSchema.nullable() });
export type PublicationResponse = z.infer<typeof PublicationResponseSchema>;

/**
 * `GET` and `PUT /me/recipes/:id`, and a copy: the recipe (spec 020), its publication, and the recipe
 * it was copied from while its author keeps an alias ("Basada en una receta de @alias").
 */
export const OwnRecipeResponseSchema = z.object({
  recipe: RecipeSchema,
  publication: PublicationSchema.nullable(),
  basedOn: z.object({ alias: z.string() }).nullable(),
});
export type OwnRecipeResponse = z.infer<typeof OwnRecipeResponseSchema>;

// ── Browsing ──────────────────────────────────────────────────────────────────────────────────────

export const CommunitySourceSchema = z.enum(['community', 'dishes', 'saved']);
export type CommunitySource = z.infer<typeof CommunitySourceSchema>;

export const CommunitySortSchema = z.enum(['top_rated', 'newest', 'most_saved']);
export type CommunitySort = z.infer<typeof CommunitySortSchema>;

/** Comma-separated in the query string (`high_protein,up_to_400_kcal`). */
const benefitList = z
  .string()
  .transform((value) => value.split(',').filter((part) => part !== ''))
  .pipe(
    z
      .array(RecipeBenefitSchema)
      .refine((list) => new Set(list).size === list.length, { message: 'duplicate benefit' }),
  );

/** `GET /community/recipes` (AC5–AC7). */
export const CommunityListQuerySchema = z.object({
  source: CommunitySourceSchema.default('community'),
  query: z.string().trim().max(COMMUNITY_LIMITS.queryMax).optional(),
  /** Every benefit listed must hold. */
  benefits: benefitList.optional(),
  /** The mean, with at least `minRatingsForStarFilter` ratings. */
  minStars: z.coerce
    .number()
    .refine((value) => (COMMUNITY_LIMITS.minStarsOptions as readonly number[]).includes(value), {
      message: 'not an option',
    })
    .optional(),
  mealType: MealTypeSchema.optional(),
  /** The app sets the profile's diet by default (AC6). */
  diet: DishDietSchema.optional(),
  sort: CommunitySortSchema.default('top_rated'),
  /** "Mostrar también las que pueden tener tus alérgenos" (AC7). */
  withAllergens: z
    .enum(['true', 'false'])
    .transform((value) => value === 'true')
    .optional(),
  /** The offset of the page, from `nextCursor`. */
  cursor: z.coerce.number().int().min(0).optional(),
  locale: LocaleSchema.default('es'),
});
export type CommunityListQuery = z.infer<typeof CommunityListQuerySchema>;
export type CommunityListQueryInput = z.input<typeof CommunityListQuerySchema>;

/** What a recipe card shows of the allergens (AC7). */
const allergenFields = {
  /** The EU allergens known from curated tags and ingredient names. */
  allergens: z.array(EuAllergenSchema),
  /** An ingredient without curated tags: "Alérgenos sin comprobar". */
  allergensUnchecked: z.boolean(),
  /** The user's allergies it holds, as EU tags (`en:milk`) or the words typed: "Contiene: …". */
  userAllergens: z.array(z.string()),
};

/** One card of the list (AC5): a community recipe or a dish of the app. */
export const CommunityRecipeCardSchema = z.discriminatedUnion('availability', [
  z.object({
    availability: z.literal('available'),
    /** The recipe's food id, or the dish's id. */
    id: z.uuid(),
    source: z.enum(['community', 'dish']),
    /** What "Guardar" and "Añadir al registro" use: the recipe, or the dish's `balanced` version. */
    foodId: z.uuid(),
    name: z.string(),
    /** The author's alias; null for a dish. Never the author's id, name or email (AC15). */
    alias: z.string().nullable(),
    own: z.boolean(),
    rating: RatingCountSchema,
    saveCount: z.number().int().min(0),
    saved: z.boolean(),
    perServing: z.object({ kcal: z.number().min(0), proteinG: z.number().min(0) }),
    benefits: z.array(RecipeBenefitSchema),
    prepMinutes: z.number().int().nullable(),
    mealTypes: z.array(MealTypeSchema),
    /** The diets it fits, from the ingredients or, unchecked, from its author's declaration. */
    diets: z.array(DishDietSchema),
    /** The declared diet could not be checked against every ingredient: "según su autor". */
    dietByAuthor: z.boolean(),
    ...allergenFields,
    publishedAt: datetime.nullable(),
  }),
  /** A saved recipe withdrawn, in review or removed: "No disponible" (AC3, AC12). */
  z.object({
    availability: z.literal('unavailable'),
    id: z.uuid(),
    source: z.literal('community'),
    foodId: z.uuid(),
    name: z.string(),
  }),
]);
export type CommunityRecipeCard = z.infer<typeof CommunityRecipeCardSchema>;
export type AvailableRecipeCard = Extract<CommunityRecipeCard, { availability: 'available' }>;

export const CommunityListResponseSchema = z.object({
  recipes: z.array(CommunityRecipeCardSchema),
  /** Every result of the filters, for the count (AC6). */
  total: z.number().int().min(0),
  /** Hidden for the user's allergies or unchecked allergens (AC7); 0 with `withAllergens`. */
  hiddenByAllergens: z.number().int().min(0),
  nextCursor: z.number().int().min(0).nullable(),
});
export type CommunityListResponse = z.infer<typeof CommunityListResponseSchema>;

/** The user's stars and the aggregate (AC9). */
export const RatingSummarySchema = RatingCountSchema.extend({
  mine: z.number().int().min(COMMUNITY_LIMITS.starsMin).max(COMMUNITY_LIMITS.starsMax).nullable(),
});
export type RatingSummary = z.infer<typeof RatingSummarySchema>;

/** `GET /community/recipes/:id` (AC8): a community recipe in full. */
export const CommunityRecipeSchema = z.object({
  id: z.uuid(),
  /** The recipe as a food, to log, plan and save. */
  food: FoodSchema,
  alias: z.string(),
  own: z.boolean(),
  description: z.string().nullable(),
  /** The steps, one per line. */
  steps: z.array(z.string()),
  /**
   * In the recipe's order. A custom food of the author's shows its name and values with a null
   * `foodId`: it is never a food of its own (Assumptions).
   */
  ingredients: z.array(RecipeIngredientSchema),
  servings: z.number().int(),
  perServing: NutrientsSchema,
  benefits: z.array(RecipeBenefitSchema),
  prepMinutes: z.number().int().nullable(),
  mealTypes: z.array(MealTypeSchema),
  declaredDiet: DeclaredDietSchema.nullable(),
  diets: z.array(DishDietSchema),
  dietByAuthor: z.boolean(),
  ...allergenFields,
  rating: RatingSummarySchema,
  saveCount: z.number().int().min(0),
  saved: z.boolean(),
  /** The user reported it: "Denunciar" is not offered again (AC11). */
  reported: z.boolean(),
  publishedAt: datetime,
});
export type CommunityRecipe = z.infer<typeof CommunityRecipeSchema>;

export const CommunityRecipeResponseSchema = z.object({ recipe: CommunityRecipeSchema });
export type CommunityRecipeResponse = z.infer<typeof CommunityRecipeResponseSchema>;

export const CommunityRecipeQuerySchema = z.object({ locale: LocaleSchema.default('es') });
export const CommunityIdParamSchema = z.object({ id: z.uuid() });

/** `GET /dishes/:id` with the dish's stars (AC8, AC9). */
export const DishWithRatingResponseSchema = DishResponseSchema.extend({
  rating: RatingSummarySchema,
  saveCount: z.number().int().min(0),
});
export type DishWithRatingResponse = z.infer<typeof DishWithRatingResponseSchema>;

// ── Stars, reports, copies ────────────────────────────────────────────────────────────────────────

/** `PUT /community/recipes/:id/rating` and `PUT /dishes/:id/rating` (AC9). */
export const RatingRequestSchema = z.object({
  stars: z.number().int().min(COMMUNITY_LIMITS.starsMin).max(COMMUNITY_LIMITS.starsMax),
});
export type RatingRequest = z.infer<typeof RatingRequestSchema>;

export const RatingResponseSchema = z.object({ rating: RatingSummarySchema });
export type RatingResponse = z.infer<typeof RatingResponseSchema>;

/** `POST /community/recipes/:id/reports` (AC11). */
export const ReportRequestSchema = z.object({
  reason: ReportReasonSchema,
  note: z.string().trim().max(COMMUNITY_LIMITS.reportNoteMax).nullable(),
});
export type ReportRequest = z.infer<typeof ReportRequestSchema>;

/** `POST /community/recipes/:id/copy`: the copy's id comes from the device. */
export const CopyRecipeRequestSchema = z.object({
  newId: z.uuid(),
  locale: LocaleSchema.default('es'),
});
export type CopyRecipeRequest = z.infer<typeof CopyRecipeRequestSchema>;

// ── Export (AC16) ─────────────────────────────────────────────────────────────────────────────────

export const CommunityExportSchema = z.object({
  alias: z.string().nullable(),
  aliasChangedAt: datetime.nullable(),
  publications: z.array(
    PublicationSchema.omit({ rating: true, saveCount: true }).extend({
      recipeId: z.uuid(),
      /** Withdrawn by the user (decision D14). */
      withdrawnAt: datetime.nullable(),
    }),
  ),
  /** The stars the user gave. */
  ratings: z.array(
    z.object({
      foodId: z.uuid().nullable(),
      dishId: z.uuid().nullable(),
      stars: z.number().int(),
      updatedAt: datetime,
    }),
  ),
  /** The reports the user made. */
  reports: z.array(
    z.object({
      foodId: z.uuid(),
      reason: ReportReasonSchema,
      note: z.string().nullable(),
      createdAt: datetime,
      resolvedAt: datetime.nullable(),
      resolution: ReportResolutionSchema.nullable(),
    }),
  ),
});
export type CommunityExport = z.infer<typeof CommunityExportSchema>;
