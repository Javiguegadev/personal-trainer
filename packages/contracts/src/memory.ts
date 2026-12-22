import { z } from 'zod';
import { MealTypeSchema } from './food';
import { IsoDateSchema, LocaleSchema, WeekdaySchema } from './profile';

/**
 * The AI's memory (spec 032): short facts the user has confirmed, so the assistant, the AI menu and the
 * AI program do not ask twice. Nothing reaches a prompt before the user confirms it, and no safety rule
 * depends on one: allergies, injuries, dislikes and the week keep their own fields.
 */
export const MEMORY_LIMITS = {
  /** A memory's text, in characters. */
  textMax: 120,
  /** Active memories per user (AC11). */
  activeMax: 30,
  /** Proposals waiting for an answer at the same time. */
  proposedMax: 10,
  /** Days an unanswered proposal waits before the daily cron deletes it. */
  proposedDays: 30,
  /** Candidates taken from one sentence. */
  perSentenceMax: 2,
  /** The sentence sent to the extraction: a question (500) or a preference (200). */
  sentenceMax: 500,
  /** Extraction calls per user and UTC day, on every plan. Never shown to the user. */
  perDay: 25,
  /** Days of logs the patterns read (AC5). */
  patternDays: 28,
} as const;

const datetime = z.iso.datetime({ offset: true });

export const MemoryCategorySchema = z.enum(['food', 'training', 'schedule', 'other']);
export type MemoryCategory = z.infer<typeof MemoryCategorySchema>;

/** Where a memory came from: the user's sentence in a feature, or a pattern of the logs. */
export const MemorySourceSchema = z.enum(['assistant', 'meal_plan', 'workout_program', 'pattern']);
export type MemorySource = z.infer<typeof MemorySourceSchema>;

/** `dismissed` ("No recordar") keeps a hash and no text, so the same proposal does not return. */
export const MemoryStatusSchema = z.enum(['proposed', 'active', 'dismissed']);
export type MemoryStatus = z.infer<typeof MemoryStatusSchema>;

/** One line of plain text: a line break could pass for structure inside a prompt. */
export const MemoryTextSchema = z
  .string()
  .trim()
  .min(1)
  .max(MEMORY_LIMITS.textMax)
  .regex(/^[^\r\n]*$/);

/** A memory with its text, as the app lists it: waiting (`proposed`) or `active`. */
export const MemorySchema = z.object({
  id: z.uuid(),
  category: MemoryCategorySchema,
  text: MemoryTextSchema,
  source: MemorySourceSchema,
  status: z.enum(['proposed', 'active']),
  /** The user changed the wording. */
  edited: z.boolean(),
  createdAt: datetime,
  decidedAt: datetime.nullable(),
});
export type Memory = z.infer<typeof MemorySchema>;

/** What a prompt receives of an active memory (AC14). */
export const MemoryNoteSchema = MemorySchema.pick({ category: true, text: true });
export type MemoryNote = z.infer<typeof MemoryNoteSchema>;

/** A memory in "Descargar mis datos" (AC18): a dismissed one has no text left. */
export const ExportedMemorySchema = MemorySchema.extend({
  text: MemoryTextSchema.nullable(),
  status: MemoryStatusSchema,
});
export type ExportedMemory = z.infer<typeof ExportedMemorySchema>;

/** Why `memoryScreen` in @pt/core refuses a text (AC4, AC10); `fields.text` of `memory_not_allowed`. */
export const MemoryRefusalSchema = z.enum([
  'health',
  'body',
  'amounts',
  'restriction',
  'safety',
  'personal',
  'instructions',
  // A diet: "Tus datos" has its field, which every menu obeys
  'field',
]);
export type MemoryRefusal = z.infer<typeof MemoryRefusalSchema>;

/** The screen whose field holds a fact, instead of the memory (AC4). */
export const MemoryPointerTargetSchema = z.enum(['dislikes', 'profile', 'week']);
export type MemoryPointerTarget = z.infer<typeof MemoryPointerTargetSchema>;

/**
 * "Esto se guarda en…": a button to the screen; nothing is written by itself. It carries no text of
 * the user's, so a health fact is not repeated.
 */
export const MemoryPointerSchema = z.object({ target: MemoryPointerTargetSchema });
export type MemoryPointer = z.infer<typeof MemoryPointerSchema>;

// ── Patterns of the logs (AC5), computed by `memoryPatterns` in @pt/core ──────────────────────────

export const DayPartSchema = z.enum(['morning', 'afternoon', 'evening']);
export type DayPart = z.infer<typeof DayPartSchema>;

/** `usual_food:breakfast:<food id>`, `training_time:evening`, `training_days:1-3-5`. */
export const MemoryPatternKeySchema = z.string().min(1).max(80);

/** Worded by the app from i18n; `training_days` is a pointer to "Mi semana", never a memory. */
export const MemoryPatternSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('usual_food'),
    key: MemoryPatternKeySchema,
    mealType: MealTypeSchema,
    foodName: z.string().min(1),
  }),
  z.object({
    kind: z.literal('training_time'),
    key: MemoryPatternKeySchema,
    part: DayPartSchema,
  }),
  z.object({
    kind: z.literal('training_days'),
    key: MemoryPatternKeySchema,
    weekdays: z.array(WeekdaySchema).min(1).max(7),
  }),
]);
export type MemoryPattern = z.infer<typeof MemoryPatternSchema>;

// ── Requests and responses ───────────────────────────────────────────────────────────────────────

/** An IANA zone, to read the hour a session started at. */
export const TimeZoneSchema = z
  .string()
  .min(1)
  .max(64)
  .refine((timeZone) => {
    try {
      new Intl.DateTimeFormat('en', { timeZone });
      return true;
    } catch {
      return false;
    }
  }, 'invalid_time_zone');

/** Query of `GET /me/memories`. */
export const MemoryListQuerySchema = z.object({
  /** The user's local date. The API accepts it only within ±1 day of server UTC. */
  today: IsoDateSchema,
  timeZone: TimeZoneSchema,
});
export type MemoryListQuery = z.infer<typeof MemoryListQuerySchema>;

/** `GET /me/memories` (AC7, AC12). */
export const MemoryListResponseSchema = z.object({
  /** "Usar lo que recuerdo". Off: no prompt reads a memory and there are no patterns. */
  enabled: z.boolean(),
  /** Waiting for an answer, newest first. */
  proposals: z.array(MemorySchema),
  /** Patterns not decided yet. */
  patterns: z.array(MemoryPatternSchema),
  /** Newest first. */
  active: z.array(MemorySchema),
});
export type MemoryListResponse = z.infer<typeof MemoryListResponseSchema>;

/** `POST /me/memories/propose`: the user's own sentence, never the AI's answer. It is not stored. */
export const MemoryProposeRequestSchema = z.object({
  text: z.string().trim().min(1).max(MEMORY_LIMITS.sentenceMax),
  source: MemorySourceSchema.exclude(['pattern']),
  locale: LocaleSchema,
});
export type MemoryProposeRequest = z.infer<typeof MemoryProposeRequestSchema>;

/** Both lists are empty on any refusal, the cap, a spent budget or an AI failure (AC2). */
export const MemoryProposeResponseSchema = z.object({
  proposals: z.array(MemorySchema).max(MEMORY_LIMITS.perSentenceMax),
  pointers: z.array(MemoryPointerSchema).max(MEMORY_LIMITS.perSentenceMax),
});
export type MemoryProposeResponse = z.infer<typeof MemoryProposeResponseSchema>;

/** `POST /me/memories/{id}/decision` (AC8): "Recordar", with the text when it was edited first. */
export const MemoryDecisionSchema = z.discriminatedUnion('decision', [
  z.object({ decision: z.literal('remember'), text: MemoryTextSchema.optional() }),
  z.object({ decision: z.literal('dismiss') }),
]);
export type MemoryDecision = z.infer<typeof MemoryDecisionSchema>;

const patternDecision = {
  patternKey: MemoryPatternKeySchema,
  today: IsoDateSchema,
  timeZone: TimeZoneSchema,
};

/**
 * `POST /me/memories/patterns/decision`: the server computes the patterns again and answers 404 when
 * this one is not among them. The app words a pattern, so it sends the text it showed.
 */
export const MemoryPatternDecisionSchema = z.discriminatedUnion('decision', [
  z.object({ decision: z.literal('remember'), text: MemoryTextSchema, ...patternDecision }),
  z.object({ decision: z.literal('dismiss'), ...patternDecision }),
]);
export type MemoryPatternDecision = z.infer<typeof MemoryPatternDecisionSchema>;

/** `PATCH /me/memories/{id}` (AC9). */
export const MemoryUpdateSchema = z.object({ text: MemoryTextSchema });
export type MemoryUpdate = z.infer<typeof MemoryUpdateSchema>;

/** A decision or an edit: the memory as stored; null once dismissed. */
export const MemorySaveResponseSchema = z.object({ memory: MemorySchema.nullable() });
export type MemorySaveResponse = z.infer<typeof MemorySaveResponseSchema>;

/** `PUT /me/memories/settings` (AC12), the request and the response. */
export const MemorySettingsSchema = z.object({ enabled: z.boolean() });
export type MemorySettings = z.infer<typeof MemorySettingsSchema>;

// ── The model's reading (structured output) ───────────────────────────────────────────────────────

/** A category to remember, or the field that already holds that fact. */
export const MemoryReadingKindSchema = z.enum([
  ...MemoryCategorySchema.options,
  ...MemoryPointerTargetSchema.options,
]);
export type MemoryReadingKind = z.infer<typeof MemoryReadingKindSchema>;

/** Loose on purpose (no lengths): `memoryScreen` in @pt/core checks every candidate (AC4). */
export const MemoryReadingSchema = z.object({
  items: z.array(z.object({ kind: MemoryReadingKindSchema, text: z.string() })),
});
export type MemoryReading = z.infer<typeof MemoryReadingSchema>;
