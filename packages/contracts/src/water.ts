import { z } from 'zod';
import { MealTypeSchema } from './food';
import { IntensitySchema, IsoDateSchema, SexSchema } from './profile';

/** Limits of the water counter (spec 023). Every amount is in ml. */
export const WATER_LIMITS = {
  /** One entry ("Otra cantidad", AC5, AC12). */
  entryMinMl: 10,
  entryMaxMl: 2000,
  /** The quick buttons (AC5). */
  glassMl: 250,
  bottleMl: 500,
  /** An entry that would take the day's count above it is refused (AC10). */
  dayMaxMl: 10_000,
  /** The caution of AC10: more than this counted in one day… */
  cautionDayMl: 5000,
  /** …or more than this in water entries within `cautionWindowMinutes`. */
  cautionWindowMl: 1000,
  cautionWindowMinutes: 60,
  /** The user's own target (AC3). */
  ownTargetMinMl: 500,
  ownTargetMaxMl: 5000,
  /** Bounds and step of a computed target (`water-v1`). */
  targetMinMl: 1200,
  targetMaxMl: 4500,
  stepMl: 100,
  /** Days before today the app lets the user add or delete an entry (AC12). */
  editDaysBack: 6,
  /** How far back the API accepts a write or a read, in days (AC12, as the check-in). */
  historyDays: 366,
  /** The days of the detail's history (AC7), the day itself included. */
  weekDays: 7,
  /** A deleted entry is kept as a tombstone this long, then purged. */
  tombstoneDays: 30,
} as const;

/**
 * The values of the formula `water-v1` (spec 023 Assumptions). The target counts drinks, not total
 * water: about 20 % of the water comes from food, so the bases are 80 % of EFSA's 2.0 L (women) and
 * 2.5 L (men). `other` takes the mean of both, as the energy targets do.
 */
export const WATER_FORMULA = {
  version: 'water-v1',
  baseMl: { female: 1600, male: 2000, other: 1800 },
  referenceKg: { female: 60, male: 70, other: 65 },
  /** The base moves with the weight by at most −15 % / +25 %. */
  weightFactorMin: 0.85,
  weightFactorMax: 1.25,
  /** Litres per hour of training by intensity (ACSM 2007 sweat rates 0.3–2.4 L/h). */
  trainingMlPerHour: { light: 300, moderate: 500, hard: 750 },
  trainingMaxMl: 1500,
  /** A physical job on a work day. */
  physicalJobMl: 300,
  /** The "Hace calor hoy" chip (AC4). */
  hotDayMl: 500,
  /**
   * A session's RPE to its intensity: 1–4 light, 5–6 moderate, 7–10 hard (decision D1, changed to
   * ACSM's moderate 5–6 and vigorous 7–8 after the domain review).
   */
  rpeLightMax: 4,
  rpeModerateMax: 6,
  /** A planned gym session without minutes, when the profile has no strength activity (D1). */
  defaultSessionMinutes: 60,
} as const;

const datetime = z.iso.datetime({ offset: true });

const entryMl = z.number().int().min(WATER_LIMITS.entryMinMl).max(WATER_LIMITS.entryMaxMl);
const ownTargetMl = z
  .number()
  .int()
  .min(WATER_LIMITS.ownTargetMinMl)
  .max(WATER_LIMITS.ownTargetMaxMl);

// ── The target ────────────────────────────────────────────────────────────────────────────────────

/**
 * One part of a computed target ("Por qué 2,4 L", AC7), shown to 0.1 L: the base takes the rounding
 * difference so the parts add up to the target. `cap` is negative: the part above 4.5 L (decision D3).
 */
export const WaterTargetPartSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('base'), ml: z.number().int() }),
  z.object({
    kind: z.literal('training'),
    ml: z.number().int(),
    /** The day's minutes that count (logged, or planned when nothing is logged). */
    minutes: z.number().int().min(1),
    /** Null when the sessions have different intensities. */
    intensity: IntensitySchema.nullable(),
  }),
  z.object({ kind: z.literal('job'), ml: z.number().int() }),
  z.object({ kind: z.literal('hot_day'), ml: z.number().int() }),
  z.object({ kind: z.literal('cap'), ml: z.number().int().max(0) }),
]);
export type WaterTargetPart = z.infer<typeof WaterTargetPartSchema>;

/** Why there is no computed target (AC3): the card asks for the user's own. */
export const WaterNoTargetReasonSchema = z.enum(['medical_condition', 'pregnancy']);
export type WaterNoTargetReason = z.infer<typeof WaterNoTargetReasonSchema>;

export const WaterTargetSchema = z.object({
  /** `custom`: the user's own target, without parts; `none`: no number (AC3). */
  source: z.enum(['computed', 'custom', 'none']),
  ml: z.number().int().nullable(),
  parts: z.array(WaterTargetPartSchema),
  /** Set when `source` is `none`. */
  noTargetReason: WaterNoTargetReasonSchema.nullable(),
  formulaVersion: z.string(),
});
export type WaterTarget = z.infer<typeof WaterTargetSchema>;

/** A session or activity of the day, as the formula reads it. */
export const WaterTrainingItemSchema = z.object({
  minutes: z.number().int().min(1),
  intensity: IntensitySchema,
});
export type WaterTrainingItem = z.infer<typeof WaterTrainingItemSchema>;

/**
 * What `waterTarget` in @pt/core reads for a day, without the hot day. The API sends it with the day,
 * so the app recomputes the target at once when the chip or the own target changes offline (AC4, AC8).
 */
export const WaterTargetInputSchema = z.object({
  sex: SexSchema,
  weightKg: z.number().positive(),
  /** The day's logged items, or the planned ones when nothing is logged. */
  training: z.array(WaterTrainingItemSchema),
  /** A physical job on a work day of the typical week or of the day's check-in. */
  physicalWorkDay: z.boolean(),
  ownTargetMl: ownTargetMl.nullable(),
  noTargetReason: WaterNoTargetReasonSchema.nullable(),
});
export type WaterTargetInput = z.infer<typeof WaterTargetInputSchema>;

// ── Entries and days ──────────────────────────────────────────────────────────────────────────────

/** One entry of the counter, with a client-generated id (ADR 005). */
export const WaterEntrySchema = z.object({
  id: z.uuid(),
  /** The user's day (`day_start_minute`). */
  localDate: IsoDateSchema,
  ml: entryMl,
  drankAt: datetime,
  /** Device time of the write: the later one wins, also against a delete (AC8). */
  recordedAt: datetime,
});
export type WaterEntry = z.infer<typeof WaterEntrySchema>;

/** An entry in "Descargar mis datos" (AC13): deleted ones are included with their date. */
export const ExportedWaterEntrySchema = WaterEntrySchema.extend({ deletedAt: datetime.nullable() });

/** A day marked hot (AC4), in the export. */
export const WaterDaySchema = z.object({
  localDate: IsoDateSchema,
  hotDay: z.boolean(),
  recordedAt: datetime,
});
export type WaterDay = z.infer<typeof WaterDaySchema>;

/** A drink of the food log in ml that counts (AC6): read-only here, changed in the food log. */
export const WaterFoodDrinkSchema = z.object({
  mealItemId: z.uuid(),
  mealType: MealTypeSchema,
  label: z.string(),
  ml: z.number().int().min(0),
});
export type WaterFoodDrink = z.infer<typeof WaterFoodDrinkSchema>;

/** One day of the detail's history (AC7). `targetMl` is null without a number (AC3). */
export const WaterHistoryDaySchema = z.object({
  localDate: IsoDateSchema,
  totalMl: z.number().int().min(0),
  targetMl: z.number().int().nullable(),
});
export type WaterHistoryDay = z.infer<typeof WaterHistoryDaySchema>;

// ── Requests and responses ────────────────────────────────────────────────────────────────────────

/** `GET /me/water`. `today` is the user's local date, accepted within ±1 day of server UTC. */
export const WaterDayQuerySchema = z.object({ date: IsoDateSchema, today: IsoDateSchema });
export type WaterDayQuery = z.infer<typeof WaterDayQuerySchema>;

export const WaterDayResponseSchema = z.object({
  localDate: IsoDateSchema,
  target: WaterTargetSchema,
  targetInput: WaterTargetInputSchema,
  hotDay: z.boolean(),
  /** By `drankAt`. Deleted entries are not listed. */
  entries: z.array(WaterEntrySchema),
  /** The non-alcoholic drinks in ml of the day's food log (AC6). */
  foodDrinks: z.array(WaterFoodDrinkSchema),
  foodLogMl: z.number().int().min(0),
  totalMl: z.number().int().min(0),
  /** The `weekDays` days ending on `localDate`, oldest first (AC7). */
  week: z.array(WaterHistoryDaySchema),
});
export type WaterDayResponse = z.infer<typeof WaterDayResponseSchema>;

export const WaterEntryIdParamSchema = z.object({ id: z.uuid() });

/** `PUT /me/water/:id`: creates or replaces the entry. */
export const WaterEntryUpsertRequestSchema = z.object({
  localDate: IsoDateSchema,
  ml: entryMl,
  drankAt: datetime,
  recordedAt: datetime,
  today: IsoDateSchema,
});
export type WaterEntryUpsertRequest = z.infer<typeof WaterEntryUpsertRequestSchema>;

/** Query of `DELETE /me/water/:id`. */
export const WaterEntryDeleteQuerySchema = z.object({ recordedAt: datetime, today: IsoDateSchema });
export type WaterEntryDeleteQuery = z.infer<typeof WaterEntryDeleteQuerySchema>;

export const WaterEntrySaveResponseSchema = z.object({
  /** The entry stored after the write (the newer one if another write won); null when deleted. */
  entry: WaterEntrySchema.nullable(),
});
export type WaterEntrySaveResponse = z.infer<typeof WaterEntrySaveResponseSchema>;

export const WaterDateParamSchema = z.object({ date: IsoDateSchema });

/** `PUT /me/water/days/:date`: the hot-day chip (AC4). */
export const WaterHotDayRequestSchema = z.object({
  hotDay: z.boolean(),
  recordedAt: datetime,
  today: IsoDateSchema,
});
export type WaterHotDayRequest = z.infer<typeof WaterHotDayRequestSchema>;

export const WaterHotDayResponseSchema = z.object({
  /** The stored value (the newer one if another write won). */
  hotDay: z.boolean(),
});
export type WaterHotDayResponse = z.infer<typeof WaterHotDayResponseSchema>;

/** `PUT /me/water/target`: the user's own target, or null to go back to the computed one (AC3). */
export const WaterOwnTargetRequestSchema = z.object({ ml: ownTargetMl.nullable() });
export type WaterOwnTargetRequest = z.infer<typeof WaterOwnTargetRequestSchema>;

export const WaterOwnTargetResponseSchema = z.object({ ml: ownTargetMl.nullable() });
export type WaterOwnTargetResponse = z.infer<typeof WaterOwnTargetResponseSchema>;
