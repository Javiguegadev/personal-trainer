import { z } from 'zod';
import { AssistantSignalSchema } from './assistant';
import {
  FoodSchema,
  MealItemSchema,
  MealTypeSchema,
  NutrientsSchema,
  PortionSchema,
  QuantityUnitSchema,
  RECIPE_LIMITS,
} from './food';
import { PlannedMealItemSchema, PlannedWorkoutSchema } from './plan';
import {
  IntensitySchema,
  IsoDateSchema,
  LocaleSchema,
  ActivityKindSchema,
  MinuteOfDaySchema,
  PlannedActivitySchema,
  TargetsSchema,
  WorkBlockSchema,
  WorkPatternSchema,
} from './profile';
import {
  ActivityKindForLogSchema,
  ActivityTypeSchema,
  ProgramSchema,
  WORKOUT_LIMITS,
  WorkoutSchema,
} from './training';
import { WorkoutDraftExerciseSchema, WorkoutReadingSetGroupSchema } from './workout-draft';

/** Limits of voice commands (spec 021). */
export const VOICE_COMMAND_LIMITS = {
  textMin: 3,
  textMax: 500,
  /** Operations of one command; more are dropped with the reason (AC14). */
  operationsMax: 10,
  /** Abuse guard per user and UTC day, as the meal sentences (AC19). */
  perDay: 40,
  /** The whole command, tool rounds included (AC19). */
  timeoutMs: 20_000,
  /** Tool rounds before the command fails as `ai_unavailable`. */
  toolRoundsMax: 2,
  /** One `search_foods` or `search_exercises` call: queries, and results per query. */
  toolQueriesMax: 15,
  toolResultsPerQuery: 5,
  /** Items one `find_logged_items` or `find_planned_items` call returns. */
  findResultsMax: 20,
  /** A meal or a workout can be logged today or up to this many days back (spec 010 AC12). */
  logDaysBack: 27,
  /** Logged items can be changed or deleted up to this many days back (AC9). */
  changeDaysBack: 7,
  /** A new activity of the week said without its duration gets this, marked as assumed. */
  assumedActivityMinutes: 60,
  /** Items a "¿Cuál?" choice lists (AC9). */
  candidatesMax: 5,
  /** The words an operation came from, as shown on the sheet. */
  mentionMax: 80,
  /** The single listen for a yes or a no after the summary (AC17). */
  confirmListenMs: 6_000,
  /** A screen to open opens by itself after this (AC11). */
  navigateDelayMs: 1_000,
  /** "Deshacer" stays this long after a command is applied (AC18). */
  undoMs: 10_000,
} as const;

const localTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);

/** How the command reached the sheet: only a spoken one gets a spoken summary (AC16). */
export const VoiceInputModeSchema = z.enum(['voice', 'text']);
export type VoiceInputMode = z.infer<typeof VoiceInputModeSchema>;

/** `POST /me/voice/command` (AC2–AC4, AC20). */
export const VoiceCommandRequestSchema = z.object({
  text: z.string().trim().min(VOICE_COMMAND_LIMITS.textMin).max(VOICE_COMMAND_LIMITS.textMax),
  locale: LocaleSchema.default('es'),
  inputMode: VoiceInputModeSchema,
  /** The user's day (day start applied); the API accepts it within ±1 day of server UTC. */
  localDate: IsoDateSchema,
  /** The device's clock, `HH:MM`: it picks the meal when none is said (AC5). */
  localTime,
});
export type VoiceCommandRequest = z.infer<typeof VoiceCommandRequestSchema>;

// ── Screens (AC11) ────────────────────────────────────────────────────────────────────────────────

/**
 * The screens a command may open. Sensitive actions (deleting the account, the export, the consent,
 * signing out, the email, the safety and numbers settings) are only ever a screen of this list.
 */
export const VOICE_SCREEN_KEYS = [
  'today',
  'food',
  'training',
  'progress',
  'profile',
  'week_view',
  'my_week',
  'routine',
  'weekly_review',
  'about_me',
  'settings',
  'privacy',
  'numbers',
  'assistant',
] as const;
export const VoiceScreenKeySchema = z.enum(VOICE_SCREEN_KEYS);
export type VoiceScreenKey = z.infer<typeof VoiceScreenKeySchema>;

// ── The model's reading (structured output) ───────────────────────────────────────────────────────
// Loose on purpose, as the other readings: refs are the short ones the tools showed (`f1`, `f1s1`,
// `e3`, `m2`, `w1`, `p4`, `q2`, `r1`, `r1x2`, `a1`) and numbers carry no bounds. `core`
// (`validateVoiceOperations`) drops an unknown ref and checks every number and day (AC14).

/** Days from the user's today: `-1` yesterday, `1` tomorrow; null when no day was said. */
const dayOffset = z.number().nullable();

export const VoiceReadingFoodSchema = z.object({
  mention: z.string(),
  foodRef: z.string().nullable(),
  servingRef: z.string().nullable(),
  servings: z.number().nullable(),
  /** In the food's unit: grams, or millilitres for a drink. */
  grams: z.number().nullable(),
  /** No quantity was said. */
  quantityAssumed: z.boolean(),
});
export type VoiceReadingFood = z.infer<typeof VoiceReadingFoodSchema>;

const readingMeal = {
  mention: z.string(),
  dayOffset,
  /** Null when not said: the time of the command picks it (AC5). */
  mealType: MealTypeSchema.nullable(),
  foods: z.array(VoiceReadingFoodSchema),
};

const readingTarget = {
  mention: z.string(),
  /** Refs of the items the words fit; more than one makes a "¿Cuál?" choice (AC9). */
  itemRefs: z.array(z.string()),
};

const readingPortion = {
  servingRef: z.string().nullable(),
  servings: z.number().nullable(),
  grams: z.number().nullable(),
};

/** One change of the routine, applied with core's `programReducer` (spec 010). */
export const VoiceReadingRoutineActionSchema = z.object({
  action: z.enum([
    'add_exercise',
    'remove_exercise',
    'update_exercise',
    'add_session',
    'remove_session',
    'rename_session',
  ]),
  /** A session of `get_routine` (`r1`); null for `add_session`. */
  sessionRef: z.string().nullable(),
  /** A catalog exercise (`e3`) to add, or an exercise of the routine (`r1x2`) to change or remove. */
  exerciseRef: z.string().nullable(),
  /** A new session's name, or the new name of one. */
  name: z.string().nullable(),
  sets: z.number().nullable(),
  repsMin: z.number().nullable(),
  repsMax: z.number().nullable(),
  durationS: z.number().nullable(),
});
export type VoiceReadingRoutineAction = z.infer<typeof VoiceReadingRoutineActionSchema>;

/** One change of the typical week, applied with core's week helpers (spec 010). */
export const VoiceReadingWeekActionSchema = z.object({
  action: z.enum([
    'add_activity_day',
    'remove_activity_day',
    'move_activity_day',
    'set_activity_time',
    'set_match_day',
    'add_activity',
    'remove_activity',
    'set_work_hours',
    'remove_work_day',
  ]),
  /** An activity of `get_week` (`a1`); null for `add_activity` and the work hours. */
  activityRef: z.string().nullable(),
  /** ISO weekday, Monday 1 … Sunday 7. */
  weekday: z.number().nullable(),
  /** The day a `move_activity_day` goes to. */
  toWeekday: z.number().nullable(),
  /** `HH:MM`: an activity's start, or the start of the work hours. */
  startTime: z.string().nullable(),
  /** `HH:MM`: the end of the work hours. */
  endTime: z.string().nullable(),
  /** A new activity (`add_activity`). */
  activityKind: ActivityKindSchema.nullable(),
  label: z.string().nullable(),
  minutes: z.number().nullable(),
  intensity: IntensitySchema.nullable(),
  isMatch: z.boolean().nullable(),
});
export type VoiceReadingWeekAction = z.infer<typeof VoiceReadingWeekActionSchema>;

export const VoiceReadingOperationSchema = z.discriminatedUnion('op', [
  z.object({ op: z.literal('log_meal'), ...readingMeal }),
  z.object({ op: z.literal('plan_meal'), ...readingMeal }),
  z.object({
    op: z.literal('log_workout'),
    mention: z.string(),
    dayOffset,
    startTime: z.string().nullable(),
    /** A session of the routine said ("la rutina A"); null otherwise. */
    sessionRef: z.string().nullable(),
    exercises: z.array(
      z.object({
        mention: z.string(),
        exerciseRef: z.string().nullable(),
        setGroups: z.array(WorkoutReadingSetGroupSchema),
      }),
    ),
    minutes: z.number().nullable(),
    sessionRpe: z.number().nullable(),
  }),
  z.object({
    op: z.literal('log_activity'),
    mention: z.string(),
    dayOffset,
    startTime: z.string().nullable(),
    activity: ActivityTypeSchema,
    /** An activity of the week (`a1`) it is, for its name and usual minutes. */
    activityRef: z.string().nullable(),
    minutes: z.number().nullable(),
    sessionRpe: z.number().nullable(),
  }),
  z.object({
    op: z.literal('plan_workout'),
    mention: z.string(),
    dayOffset,
    startTime: z.string().nullable(),
    sessionRef: z.string().nullable(),
    /** A logged workout (`w1`) to repeat. */
    repeatRef: z.string().nullable(),
    /** A free session's name ("Pierna") when it is neither. */
    name: z.string().nullable(),
    minutes: z.number().nullable(),
  }),
  z.object({
    op: z.literal('plan_activity'),
    mention: z.string(),
    dayOffset,
    startTime: z.string().nullable(),
    activity: ActivityTypeSchema.nullable(),
    activityRef: z.string().nullable(),
    minutes: z.number().nullable(),
    isMatch: z.boolean(),
  }),
  z.object({
    op: z.literal('create_recipe'),
    mention: z.string(),
    name: z.string(),
    /** Said to be a drink; null when not said. */
    isDrink: z.boolean().nullable(),
    servings: z.number().nullable(),
    /** The final weight or volume, when said. */
    totalQuantity: z.number().nullable(),
    ingredients: z.array(VoiceReadingFoodSchema),
  }),
  z.object({
    op: z.literal('edit_meal_item'),
    ...readingTarget,
    /** The new day, meal or portion; null keeps the item's. */
    dayOffset,
    mealType: MealTypeSchema.nullable(),
    ...readingPortion,
  }),
  z.object({ op: z.literal('delete_meal_item'), ...readingTarget }),
  z.object({
    op: z.literal('edit_planned'),
    ...readingTarget,
    dayOffset,
    mealType: MealTypeSchema.nullable(),
    startTime: z.string().nullable(),
    minutes: z.number().nullable(),
    ...readingPortion,
  }),
  z.object({ op: z.literal('delete_planned'), ...readingTarget }),
  z.object({
    op: z.literal('edit_workout'),
    ...readingTarget,
    dayOffset,
    minutes: z.number().nullable(),
    sessionRpe: z.number().nullable(),
  }),
  z.object({ op: z.literal('delete_workout'), ...readingTarget }),
  z.object({
    op: z.literal('edit_routine'),
    mention: z.string(),
    actions: z.array(VoiceReadingRoutineActionSchema),
  }),
  z.object({
    op: z.literal('edit_week'),
    mention: z.string(),
    actions: z.array(VoiceReadingWeekActionSchema),
  }),
]);
export type VoiceReadingOperation = z.infer<typeof VoiceReadingOperationSchema>;

/** Why a command gives nothing to do (AC13). */
export const VoiceUnclearReasonSchema = z.enum(['not_a_command', 'too_vague', 'ambiguous']);
export type VoiceUnclearReason = z.infer<typeof VoiceUnclearReasonSchema>;

/** What the model returns for a command. For a kind other than `operations`, the list is empty. */
export const VoiceReadingSchema = z.object({
  kind: z.enum(['operations', 'navigate', 'question', 'unclear']),
  screen: VoiceScreenKeySchema.nullable(),
  unclearReason: VoiceUnclearReasonSchema.nullable(),
  /** Pain or an injury was mentioned: the summary shows a fixed line (spec 012 AC15). */
  painMentioned: z.boolean(),
  /**
   * Safety signals the model noticed beyond spec 015's term lists ("la he vomitado", "para quemar la
   * pizza"): an eating disorder or self-harm one gives the fixed reply instead of a draft (AC23).
   */
  signals: z.array(AssistantSignalSchema),
  /** In the order said. */
  operations: z.array(VoiceReadingOperationSchema),
});
export type VoiceReading = z.infer<typeof VoiceReadingSchema>;

// ── The model's tools (inputs as the model writes them; the API bounds every value) ───────────────

/** `search_foods` and `search_exercises`: one short name per food or exercise said. */
export const VoiceSearchInputSchema = z.object({ queries: z.array(z.string()) });
export type VoiceSearchInput = z.infer<typeof VoiceSearchInputSchema>;

/** `find_logged_items` and `find_planned_items`: the days, the meal and the words a change is about. */
export const VoiceFindItemsInputSchema = z.object({
  /** Days from today, both included: `-1` yesterday, `1` tomorrow. */
  fromDayOffset: z.number(),
  toDayOffset: z.number(),
  /** `any` when no meal was said. */
  mealType: z.union([MealTypeSchema, z.literal('any')]),
  /** Food items, workouts and activities, or both. */
  what: z.enum(['food', 'training', 'both']),
  /** The words that name the item ("café", "la carrera"); empty for every item of those days. */
  words: z.string(),
});
export type VoiceFindItemsInput = z.infer<typeof VoiceFindItemsInputSchema>;

// ── The summary (checked and computed by `core`) ──────────────────────────────────────────────────
// Operations carry what their write needs except the ids and the times: the app adds client ids and
// `recordedAt` at "Confirmar" and sends each through the existing write (AC18). Edits and deletes
// carry the stored item as `before`, which the undo puts back.

const mention = z.string().max(VOICE_COMMAND_LIMITS.mentionMax);

/** A food and its portion, with the snapshot `core` computed (AC14). */
export const VoiceFoodItemSchema = z.object({
  food: FoodSchema,
  portion: PortionSchema,
  mention,
  quantityAssumed: z.boolean(),
  /**
   * "Revisa la cantidad": a 100 g placeholder (no household serving) or an implausible portion, maybe
   * a number misheard. The app then does not listen for a spoken yes (AC17).
   */
  doubtful: z.boolean(),
  nutrients: NutrientsSchema,
});
export type VoiceFoodItem = z.infer<typeof VoiceFoodItemSchema>;

const meals = {
  mention,
  localDate: IsoDateSchema,
  mealType: MealTypeSchema,
  items: z.array(VoiceFoodItemSchema).min(1),
};

/** The new place and portion of a log or planned item; `nutrients` is the new snapshot. */
const mealChange = {
  mention,
  /** The item's food for a new portion; null for a quick add, or a food that left the catalog. */
  food: FoodSchema.nullable(),
  /** The new portion is implausible (see `VoiceFoodItemSchema.doubtful`). */
  doubtful: z.boolean(),
  after: z.object({
    localDate: IsoDateSchema,
    mealType: MealTypeSchema,
    /** Null keeps the item's portion. */
    portion: PortionSchema.nullable(),
    nutrients: NutrientsSchema,
  }),
};

const workoutChange = z.object({
  localDate: IsoDateSchema,
  minutes: z.number().int().min(WORKOUT_LIMITS.activityMinutesMin).max(WORKOUT_LIMITS.minutesMax),
  sessionRpe: z.number().int().min(WORKOUT_LIMITS.rpeMin).max(WORKOUT_LIMITS.rpeMax).nullable(),
});

/** The routine without its write time: what `programToRequest` sends. */
export const VoiceProgramSchema = ProgramSchema.omit({ recordedAt: true });
export type VoiceProgram = z.infer<typeof VoiceProgramSchema>;

/**
 * What a line of a routine change says: the model's actions, and those only the routine editor makes
 * when "Editar" opens it (D27): the routine's name, and the exercises of a session in a new order.
 */
export const VoiceRoutineChangeActionSchema = z.enum([
  ...VoiceReadingRoutineActionSchema.shape.action.options,
  'rename_routine',
  'reorder_session',
]);
export type VoiceRoutineChangeAction = z.infer<typeof VoiceRoutineChangeActionSchema>;

/** One line of a routine change, for the summary. */
export const VoiceRoutineChangeSchema = z.object({
  action: VoiceRoutineChangeActionSchema,
  /** The session; the routine's name before for `rename_routine`. */
  sessionName: z.string(),
  /** The exercise added, changed or removed; null for a session change. */
  exerciseLabel: z.string().nullable(),
  /** The exercise's target after the change; null when removed or for a session. */
  sets: z.number().int().nullable(),
  repsMin: z.number().int().nullable(),
  repsMax: z.number().int().nullable(),
  durationS: z.number().int().nullable(),
  /** A session's or the routine's new name. */
  newName: z.string().nullable(),
});
export type VoiceRoutineChange = z.infer<typeof VoiceRoutineChangeSchema>;

/** The typical week as `PUT /me/week` takes it, without the date (spec 010 AC4). */
export const VoiceWeekSchema = z.object({
  workPattern: WorkPatternSchema,
  workBlocks: z.array(WorkBlockSchema),
  dayStartMinute: z.number().int(),
  plannedActivities: z.array(PlannedActivitySchema),
});
export type VoiceWeek = z.infer<typeof VoiceWeekSchema>;

/**
 * What a line of a week change says: the model's actions, and those only "Mi semana" makes when
 * "Editar" opens it (D27): the kind of work hours, when the day starts, a match day taken back, a time
 * cleared, and the times a week of an activity without days.
 */
export const VoiceWeekChangeActionSchema = z.enum([
  ...VoiceReadingWeekActionSchema.shape.action.options,
  'set_work_pattern',
  'set_day_start',
  'unset_match_day',
  'clear_activity_time',
  'set_sessions',
]);
export type VoiceWeekChangeAction = z.infer<typeof VoiceWeekChangeActionSchema>;

/** One line of a week change, for the summary. */
export const VoiceWeekChangeSchema = z.object({
  action: VoiceWeekChangeActionSchema,
  /** The activity's name or kind; null for the work hours. */
  activityLabel: z.string().nullable(),
  activityKind: ActivityKindSchema.nullable(),
  weekday: z.number().int().min(1).max(7).nullable(),
  toWeekday: z.number().int().min(1).max(7).nullable(),
  /** An activity's start, the start of the work hours, or when the day starts (`set_day_start`). */
  startMinute: MinuteOfDaySchema.nullable(),
  endMinute: MinuteOfDaySchema.nullable(),
  /** The kind of work hours after `set_work_pattern`. */
  workPattern: WorkPatternSchema.nullable(),
  /** The times a week after `set_sessions`. */
  sessionsPerWeek: z.number().int().nullable(),
  /** A new activity said without its duration: it got the usual one, shown as «estimada». */
  minutesAssumed: z.boolean(),
});
export type VoiceWeekChange = z.infer<typeof VoiceWeekChangeSchema>;

/** Why a recipe of a command cannot be saved as it is (spec 020 `checkRecipe`). */
export const VoiceRecipeProblemSchema = z.enum([
  'too_concentrated',
  'serving_too_large',
  'serving_too_small',
]);
/** What a recipe asks before it is saved (spec 020 AC12). */
export const VoiceRecipeConfirmationSchema = z.enum(['total_quantity', 'oil']);

export const VOICE_OPERATION_KINDS = [
  'log_meal_items',
  'plan_meal_items',
  'log_workout',
  'log_activity',
  'plan_workout',
  'plan_activity',
  'create_recipe',
  'edit_meal_item',
  'delete_meal_item',
  'edit_planned_meal',
  'delete_planned_meal',
  'edit_planned_workout',
  'delete_planned_workout',
  'edit_workout',
  'delete_workout',
  'edit_activity',
  'delete_activity',
  'edit_routine',
  'edit_week',
] as const;
export const VoiceOperationKindSchema = z.enum(VOICE_OPERATION_KINDS);
export type VoiceOperationKind = z.infer<typeof VoiceOperationKindSchema>;

const activityName = z.string().trim().min(1).max(WORKOUT_LIMITS.nameMax).nullable();

/**
 * One operation of a summary (AC5–AC10, AC15). There is no kind for anything of AC11's sensitive list:
 * the API cannot return one.
 */
export const VoiceOperationSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('log_meal_items'), ...meals }),
  z.object({ kind: z.literal('plan_meal_items'), ...meals }),
  z.object({
    kind: z.literal('log_workout'),
    mention,
    localDate: IsoDateSchema,
    startTime: localTime.nullable(),
    /** The routine session's name, or null for a free session. */
    name: z.string().nullable(),
    programSessionId: z.uuid().nullable(),
    minutes: z.number().int().min(WORKOUT_LIMITS.minutesMin).max(WORKOUT_LIMITS.minutesMax),
    /** No duration was said: `core` estimated it from the sets. */
    minutesAssumed: z.boolean(),
    sessionRpe: z.number().int().min(WORKOUT_LIMITS.rpeMin).max(WORKOUT_LIMITS.rpeMax).nullable(),
    exercises: z.array(WorkoutDraftExerciseSchema).min(1),
    /** A weight more than 50 % above the exercise's best (spec 009 Safety): maybe misheard. */
    doubtful: z.boolean(),
  }),
  z.object({
    kind: z.literal('log_activity'),
    mention,
    localDate: IsoDateSchema,
    startTime: localTime.nullable(),
    activityKind: ActivityKindForLogSchema,
    activity: ActivityTypeSchema.nullable(),
    name: activityName,
    minutes: z.number().int().min(WORKOUT_LIMITS.activityMinutesMin).max(WORKOUT_LIMITS.minutesMax),
    /** No duration was said: the week activity's usual minutes. */
    minutesAssumed: z.boolean(),
    sessionRpe: z.number().int().min(WORKOUT_LIMITS.rpeMin).max(WORKOUT_LIMITS.rpeMax).nullable(),
  }),
  z.object({
    kind: z.literal('plan_workout'),
    mention,
    localDate: IsoDateSchema,
    startMinute: MinuteOfDaySchema.nullable(),
    /** "Rutina B", the name of the workout to repeat, or a free session's name. */
    name: activityName,
    minutes: z
      .number()
      .int()
      .min(WORKOUT_LIMITS.minutesMin)
      .max(WORKOUT_LIMITS.minutesMax)
      .nullable(),
    programSessionId: z.uuid().nullable(),
    repeatWorkoutId: z.uuid().nullable(),
  }),
  z.object({
    kind: z.literal('plan_activity'),
    mention,
    localDate: IsoDateSchema,
    startMinute: MinuteOfDaySchema.nullable(),
    activityKind: ActivityKindForLogSchema,
    activity: ActivityTypeSchema.nullable(),
    name: activityName,
    minutes: z.number().int().min(WORKOUT_LIMITS.activityMinutesMin).max(WORKOUT_LIMITS.minutesMax),
    isMatch: z.boolean(),
  }),
  z.object({
    kind: z.literal('create_recipe'),
    mention,
    name: z.string().trim().min(1).max(RECIPE_LIMITS.nameMax),
    unit: QuantityUnitSchema,
    servings: z.number().int().min(RECIPE_LIMITS.servingsMin).max(RECIPE_LIMITS.servingsMax),
    /** No number of servings was said: one. */
    servingsAssumed: z.boolean(),
    totalQuantity: z.number().min(RECIPE_LIMITS.totalMin).max(RECIPE_LIMITS.totalMax).nullable(),
    ingredients: z
      .array(VoiceFoodItemSchema)
      .min(RECIPE_LIMITS.ingredientsMin)
      .max(RECIPE_LIMITS.ingredientsMax),
    /** One serving's values. */
    perServing: NutrientsSchema,
    /** Blocking: "Confirmar" waits until the recipe is edited or removed (AC8). */
    problems: z.array(VoiceRecipeProblemSchema),
    /** Asked on the sheet before "Confirmar" (AC8). */
    confirmations: z.array(VoiceRecipeConfirmationSchema),
  }),
  z.object({ kind: z.literal('edit_meal_item'), before: MealItemSchema, ...mealChange }),
  z.object({ kind: z.literal('delete_meal_item'), mention, before: MealItemSchema }),
  z.object({ kind: z.literal('edit_planned_meal'), before: PlannedMealItemSchema, ...mealChange }),
  z.object({ kind: z.literal('delete_planned_meal'), mention, before: PlannedMealItemSchema }),
  z.object({
    kind: z.literal('edit_planned_workout'),
    mention,
    before: PlannedWorkoutSchema,
    after: z.object({
      localDate: IsoDateSchema,
      startMinute: MinuteOfDaySchema.nullable(),
      minutes: z
        .number()
        .int()
        .min(WORKOUT_LIMITS.minutesMin)
        .max(WORKOUT_LIMITS.minutesMax)
        .nullable(),
    }),
  }),
  z.object({ kind: z.literal('delete_planned_workout'), mention, before: PlannedWorkoutSchema }),
  z.object({
    kind: z.literal('edit_workout'),
    mention,
    before: WorkoutSchema,
    after: workoutChange,
  }),
  z.object({ kind: z.literal('delete_workout'), mention, before: WorkoutSchema }),
  z.object({
    kind: z.literal('edit_activity'),
    mention,
    before: WorkoutSchema,
    after: workoutChange,
  }),
  z.object({ kind: z.literal('delete_activity'), mention, before: WorkoutSchema }),
  z.object({
    kind: z.literal('edit_routine'),
    mention,
    before: VoiceProgramSchema,
    after: VoiceProgramSchema,
    changes: z.array(VoiceRoutineChangeSchema).min(1),
  }),
  z.object({
    kind: z.literal('edit_week'),
    mention,
    before: VoiceWeekSchema,
    after: VoiceWeekSchema,
    changes: z.array(VoiceWeekChangeSchema).min(1),
    /** The training load changed: the targets will be computed again (spec 010 AC5). */
    targetsChange: z.boolean(),
    /** The targets before and after; null without a change, or under `ed_soft_stop` (AC22). */
    targets: z.object({ before: TargetsSchema, after: TargetsSchema }).nullable(),
  }),
]);
export type VoiceOperation = z.infer<typeof VoiceOperationSchema>;

/** Words that fit more than one item (AC9): each option is the operation on one of them. */
export const VoiceCandidatesSchema = z.object({
  mention,
  options: z.array(VoiceOperationSchema).min(2).max(VOICE_COMMAND_LIMITS.candidatesMax),
});
export type VoiceCandidates = z.infer<typeof VoiceCandidatesSchema>;

/** Why part of a command was left out ("No he podido: …", AC14). */
export const VoiceDropReasonSchema = z.enum([
  /** No food, exercise, item, session or activity fits the words. */
  'food_not_found',
  'exercise_not_found',
  'item_not_found',
  'session_not_found',
  'activity_not_found',
  /** A portion outside 1–2000 g or ml, or an odd number the write does not take. */
  'out_of_range',
  /** A day outside the log's 27 days back, the changes' 7 days back or the plan horizon. */
  'day_out_of_range',
  /** A workout without sets, or an activity without minutes. */
  'missing_values',
  /** The routine or the week would break spec 010's rules. */
  'rules',
  /** More than `operationsMax` operations. */
  'too_many',
  /** The user has no routine, or no week, to change. */
  'nothing_to_change',
]);
export type VoiceDropReason = z.infer<typeof VoiceDropReasonSchema>;

export const VoiceDroppedSchema = z.object({ mention, reason: VoiceDropReasonSchema });
export type VoiceDropped = z.infer<typeof VoiceDroppedSchema>;

/** The fixed replies of a command with a safety term (AC23), as the assistant's (spec 015). */
export const VoiceSafetyKindSchema = z.enum(['crisis', 'support', 'pregnancy']);
export type VoiceSafetyKind = z.infer<typeof VoiceSafetyKindSchema>;

export const VoiceCommandResponseSchema = z.discriminatedUnion('status', [
  z.object({
    status: z.literal('draft'),
    /** In the order said, at most `operationsMax`. */
    operations: z.array(VoiceOperationSchema).max(VOICE_COMMAND_LIMITS.operationsMax),
    candidates: z.array(VoiceCandidatesSchema),
    dropped: z.array(VoiceDroppedSchema),
    /** Pain or an injury was mentioned: the referral line of spec 015 AC13 on the sheet. */
    painMentioned: z.boolean(),
  }),
  z.object({ status: z.literal('navigate'), screen: VoiceScreenKeySchema }),
  /** The text goes to the assistant's field; the user sends it there (AC12). */
  z.object({ status: z.literal('question'), text: z.string() }),
  z.object({ status: z.literal('unclear'), reason: VoiceUnclearReasonSchema }),
  z.object({
    status: z.literal('safety'),
    kind: VoiceSafetyKindSchema,
    /** The API set `ed_soft_stop` or recorded a signal (spec 015 AC11): the app refetches `/me`. */
    flagsChanged: z.boolean(),
  }),
]);
export type VoiceCommandResponse = z.infer<typeof VoiceCommandResponseSchema>;

/**
 * The yes and no words of the single listen after the summary (AC17), matched on the device by
 * `matchConfirmWord` in core (accents, case and punctuation ignored).
 */
export const VOICE_CONFIRM_WORDS = {
  es: {
    yes: ['sí', 'vale', 'confirma', 'confírmalo', 'adelante'],
    no: ['no', 'cancela', 'espera'],
  },
  en: {
    yes: ['yes', 'okay', 'ok', 'confirm', 'confirm it', 'go ahead'],
    no: ['no', 'cancel', 'wait'],
  },
} as const;
