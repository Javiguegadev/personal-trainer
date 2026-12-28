import { z } from 'zod';
import { FoodSchema, ImageUploadSchema, PortionSchema } from './food';
import { LocaleSchema } from './profile';

/** Limits of the plate photo and sentence shortcuts (spec 007). */
export const MEAL_DRAFT_LIMITS = {
  textMin: 3,
  textMax: 300,
  /** Items of one draft; more are dropped (AC4, AC5). */
  itemsMax: 15,
  /** The words an item came from, as shown in the draft. */
  mentionMax: 80,
  /** Abuse guard per user and UTC day, one counter per shortcut (AC12). */
  photosPerDay: 20,
  textsPerDay: 40,
  /** "Corregir" (spec 038 AC16). */
  correctionsPerDay: 20,
  /** "Raciones": how many times the plate was eaten (spec 038 AC11). */
  rationsMin: 0.5,
  rationsMax: 5,
  rationsStep: 0.5,
  /** The whole draft, tool rounds included (AC11). */
  timeoutMs: 20_000,
  /** Tool rounds before the draft fails as `ai_unavailable` (AC11). */
  toolRoundsMax: 2,
  /** One `search_foods` call: queries, and foods returned per query. */
  toolQueriesMax: 15,
  toolResultsPerQuery: 5,
} as const;

/** `POST /me/food-log/drafts/text`: a typed or dictated sentence (AC2, AC4). */
export const MealTextDraftRequestSchema = z.object({
  text: z.string().trim().min(MEAL_DRAFT_LIMITS.textMin).max(MEAL_DRAFT_LIMITS.textMax),
  locale: LocaleSchema.default('es'),
});
export type MealTextDraftRequest = z.infer<typeof MealTextDraftRequestSchema>;

/** `POST /me/food-log/drafts/photo`: a photo of the plate, resized on the device (AC3, AC5). */
export const MealPhotoDraftRequestSchema = z.object({
  image: ImageUploadSchema,
  locale: LocaleSchema.default('es'),
});
export type MealPhotoDraftRequest = z.infer<typeof MealPhotoDraftRequestSchema>;

/** How sure the model is of a portion estimated from a photo (AC5). A sentence gives `high`. */
export const DraftConfidenceSchema = z.enum(['high', 'medium', 'low']);
export type DraftConfidence = z.infer<typeof DraftConfidenceSchema>;

/** Why a photo or a sentence gave no draft (AC10). */
export const MealUnreadableReasonSchema = z.enum(['not_food', 'blurry', 'unclear']);
export type MealUnreadableReason = z.infer<typeof MealUnreadableReasonSchema>;

/**
 * One food of the model's reading. The ids are the ones the `search_foods` tool returned; `core`
 * (`mealDraft`) drops any other id and checks the portion (AC9). A serving count or grams, not both;
 * neither means "no quantity was said".
 */
export const MealReadingItemSchema = z.object({
  /** The words of the sentence, or a short name of what the photo shows. */
  mention: z.string(),
  foodId: z.string().nullable(),
  servingId: z.string().nullable(),
  servings: z.number().nullable(),
  grams: z.number().nullable(),
  confidence: DraftConfidenceSchema,
  /** No quantity was said: the draft shows "cantidad supuesta" (AC4). */
  quantityAssumed: z.boolean(),
  /** Not seen but likely, such as the oil of a fried dish: the draft shows "Probable" (AC5). */
  inferred: z.boolean(),
});
export type MealReadingItem = z.infer<typeof MealReadingItemSchema>;

/** What the model returns for a photo or a sentence (structured output). */
export const MealReadingSchema = z.object({
  status: z.enum(['ok', 'not_food', 'blurry', 'unclear']),
  /** Empty for any status other than `ok`. */
  items: z.array(MealReadingItemSchema),
});
export type MealReading = z.infer<typeof MealReadingSchema>;

/** One editable item of a draft (AC4, AC5, AC7). Nothing is logged until the user saves the draft. */
export const DraftItemSchema = z.object({
  food: FoodSchema,
  portion: PortionSchema,
  mention: z.string(),
  confidence: DraftConfidenceSchema,
  quantityAssumed: z.boolean(),
  inferred: z.boolean(),
});
export type DraftItem = z.infer<typeof DraftItemSchema>;

/** Words the tool found no food for (AC6): the user searches or quick-adds them. */
export const UnresolvedMentionSchema = z.object({ mention: z.string() });
export type UnresolvedMention = z.infer<typeof UnresolvedMentionSchema>;

export const MealDraftResponseSchema = z.discriminatedUnion('status', [
  z.object({
    status: z.literal('ok'),
    /** In the order said or seen, at most `itemsMax`. */
    items: z.array(DraftItemSchema),
    unresolved: z.array(UnresolvedMentionSchema),
  }),
  z.object({ status: z.literal('unreadable'), reason: MealUnreadableReasonSchema }),
]);
export type MealDraftResponse = z.infer<typeof MealDraftResponseSchema>;

/** One food of the draft as the user has it now (spec 038 AC17). */
export const MealCorrectionRowSchema = z.object({
  /** The app's name for the row; the answer points to it. */
  key: z.string().min(1).max(40),
  foodId: z.uuid(),
  portion: PortionSchema,
  mention: z.string().max(MEAL_DRAFT_LIMITS.mentionMax),
  /** The marks of the row: a correction that gives no exact quantity keeps them. */
  quantityAssumed: z.boolean(),
  confidence: DraftItemSchema.shape.confidence,
});
export type MealCorrectionRow = z.infer<typeof MealCorrectionRowSchema>;

/** `POST /me/food-log/drafts/correct`: "eran dos huevos, sin pan" (spec 038 AC13). */
export const MealCorrectionRequestSchema = z.object({
  text: z.string().trim().min(MEAL_DRAFT_LIMITS.textMin).max(MEAL_DRAFT_LIMITS.textMax),
  rows: z
    .array(MealCorrectionRowSchema)
    .max(MEAL_DRAFT_LIMITS.itemsMax)
    .refine((rows) => new Set(rows.map((r) => r.key)).size === rows.length, {
      message: 'duplicate_key',
    }),
  locale: LocaleSchema.default('es'),
});
export type MealCorrectionRequest = z.infer<typeof MealCorrectionRequestSchema>;

/**
 * One change the sentence asks for, as the model returns it (spec 038 AC14). A quantity comes as a
 * serving count, as grams or as a factor ("el doble"), and `core` computes the portion.
 */
export const MealCorrectionOperationSchema = z.object({
  action: z.enum(['set_portion', 'swap', 'remove', 'add']),
  /** The row it changes; null for `add`. */
  row: z.string().nullable(),
  /** The words of the sentence it comes from. */
  mention: z.string(),
  /** The new food of a `swap` or an `add`; null when the search found none. */
  foodId: z.string().nullable(),
  servingId: z.string().nullable(),
  servings: z.number().nullable(),
  grams: z.number().nullable(),
  /** Times the current portion: 2 for "el doble", 0.5 for "la mitad". */
  factor: z.number().nullable(),
  /** The quantity is the model's guess ("menos arroz", "un chorro"), not what the user said. */
  estimated: z.boolean(),
});
export type MealCorrectionOperation = z.infer<typeof MealCorrectionOperationSchema>;

export const MealCorrectionReadingSchema = z.object({
  /** `no_change`: the sentence asks for no change of the meal (AC15). */
  status: z.enum(['ok', 'no_change']),
  operations: z.array(MealCorrectionOperationSchema),
});
export type MealCorrectionReading = z.infer<typeof MealCorrectionReadingSchema>;

/** A checked change of the draft, for the app to apply (and undo). */
export const MealCorrectionChangeSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('update'), key: z.string(), item: DraftItemSchema }),
  z.object({ kind: z.literal('remove'), key: z.string() }),
  z.object({ kind: z.literal('add'), item: DraftItemSchema }),
]);
export type MealCorrectionChange = z.infer<typeof MealCorrectionChangeSchema>;

export const MealCorrectionResponseSchema = z.discriminatedUnion('status', [
  z.object({
    status: z.literal('ok'),
    changes: z.array(MealCorrectionChangeSchema),
    /** `replaces`: the row it takes the place of once the user finds the food. */
    unresolved: z.array(UnresolvedMentionSchema.extend({ replaces: z.string().nullable() })),
  }),
  z.object({ status: z.literal('no_change') }),
]);
export type MealCorrectionResponse = z.infer<typeof MealCorrectionResponseSchema>;
