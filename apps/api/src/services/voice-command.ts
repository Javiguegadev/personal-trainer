import {
  AiUnavailableError,
  type AiUsage,
  type ReadVoiceCommand,
  type VoiceToolHandlers,
} from '@pt/ai';
import {
  VOICE_COMMAND_LIMITS,
  type ActivityType,
  type Exercise,
  type Food,
  type MealItem,
  type PlannedMealItem,
  type PlannedWorkout,
  type Program,
  type Profile,
  type VoiceCommandRequest,
  type VoiceCommandResponse,
  type VoiceFindItemsInput,
  type VoiceOperation,
  type VoiceProgram,
  type VoiceReading,
  type VoiceWeek,
  type WeightEntry,
  type Workout,
} from '@pt/contracts';
import {
  WEIGHT_TREND_RULES,
  addDays,
  daysBetween,
  evaluateStoredProfile,
  labelFor,
  normalizeSearchText,
  planHorizon,
  searchExercises,
  targetsOnly,
  validateVoiceOperations,
  voiceSafetyKind,
  voiceSafetyRaisesSoftStop,
  type VoiceRefs,
} from '@pt/core';
import type { Deps } from '../deps';
import { recordAiCall, recordAiFailure } from './ai-budget';
import { dailyCap } from './entitlements';
import { toFood, type Catalog } from './foods';
import { createFoodSearchTool, emptyFoodRefs } from './meal-draft';
import { raiseEdSoftStop } from './safety';
import type { ExerciseCatalog } from './training';
import { effectiveMe, type EffectiveMe } from './targets';

export type VoiceCommandResult =
  VoiceCommandResponse | 'no_profile' | 'cap_reached' | 'ai_unavailable';

// ── What the tools show (`find_*`, `get_*`) ───────────────────────────────────────────────────────

const clock = (minute: number | null) =>
  minute === null
    ? null
    : `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;

/** Words an activity is called, so "la carrera" finds a run that has no name. */
const ACTIVITY_WORDS: Record<ActivityType, string> = {
  football: 'futbol partido football',
  padel: 'padel paddle',
  running: 'correr carrera running run',
  cycling: 'bici ciclismo cycling bike',
  swimming: 'nadar natacion piscina swimming swim',
  walking: 'andar caminar paseo walking walk',
  group_class: 'clase class',
  other: '',
};
const GYM_WORDS = 'gimnasio gym entreno entrenamiento pesas workout';

/** How many of the words said are the start of a word of the item (accents and case ignored). */
function score(words: string, text: string): number {
  const said = normalizeSearchText(words)
    .split(' ')
    .filter((w) => w.length >= 3);
  if (said.length === 0) return 0;
  const item = normalizeSearchText(text).split(' ');
  return said.filter((w) => item.some((i) => i.startsWith(w) || (w.startsWith(i) && i.length >= 4)))
    .length;
}

/** The items of the days and meal asked, the words' best matches first, at most `findResultsMax`. */
function pick<T>(
  items: readonly T[],
  input: VoiceFindItemsInput,
  today: string,
  bounds: { min: number; max: number },
  of: (item: T) => { localDate: string; mealType: string | null; food: boolean; text: string },
): T[] {
  const clamp = (n: number) =>
    Math.min(bounds.max, Math.max(bounds.min, Number.isFinite(n) ? Math.round(n) : 0));
  const [from, to] = [clamp(input.fromDayOffset), clamp(input.toDayOffset)].sort((a, b) => a - b);
  return items
    .map((item) => ({ item, facts: of(item) }))
    .filter(({ facts }) => {
      const offset = daysBetween(today, facts.localDate);
      if (offset < from! || offset > to!) return false;
      if (input.what === 'food' && !facts.food) return false;
      if (input.what === 'training' && facts.food) return false;
      return !facts.food || input.mealType === 'any' || facts.mealType === input.mealType;
    })
    .map(({ item, facts }, order) => ({ item, order, score: score(input.words, facts.text) }))
    .sort((a, b) => b.score - a.score || a.order - b.order)
    .slice(0, VOICE_COMMAND_LIMITS.findResultsMax)
    .map(({ item }) => item);
}

/** Hands out a short ref per item (`m1`, `w2`…), the same one each time the item is shown again. */
class RefBook<T extends { id: string }> {
  readonly byRef = new Map<string, T>();
  private readonly byId = new Map<string, string>();
  constructor(private readonly prefix: string) {}
  refer(item: T): string {
    const known = this.byId.get(item.id);
    if (known) return known;
    const ref = `${this.prefix}${this.byRef.size + 1}`;
    this.byRef.set(ref, item);
    this.byId.set(item.id, ref);
    return ref;
  }
}

const portionText = (item: MealItem | PlannedMealItem) =>
  item.servingLabel !== null && item.servings !== null
    ? `${item.servings} × ${item.servingLabel}`
    : item.grams !== null
      ? `${item.grams} ${item.unit}`
      : null;

function workoutText(workout: Workout | PlannedWorkout, exercises: readonly string[] = []): string {
  const activity = workout.activity ? ACTIVITY_WORDS[workout.activity] : '';
  const gym = workout.kind === 'gym' ? GYM_WORDS : '';
  return [workout.name ?? '', workout.activity ?? '', activity, gym, ...exercises].join(' ');
}

// ── The request ───────────────────────────────────────────────────────────────────────────────────

interface Loaded {
  today: string;
  locale: VoiceCommandRequest['locale'];
  me: EffectiveMe;
  profile: Profile;
}

/**
 * The tools of one command and the refs they handed out (spec 021). Each source is read once, on the
 * first call that needs it, so a command about a meal never reads the routine. The model sees short
 * refs instead of ids, and only the labels, portions and names it asked for (AC20).
 */
async function createTools(
  deps: Pick<Deps, 'store' | 'now'>,
  sources: {
    getFoodCatalog: () => Promise<Catalog>;
    getExerciseCatalog: () => Promise<ExerciseCatalog>;
  },
  userId: string,
  loaded: Loaded,
) {
  const { today, locale, profile } = loaded;
  const foodRefs = emptyFoodRefs();
  const searchFoodsTool = await createFoodSearchTool(
    deps,
    sources.getFoodCatalog,
    userId,
    locale,
    foodRefs,
  );
  const exercises = new RefBook<Exercise>('e');
  const mealItems = new RefBook<MealItem>('m');
  const workouts = new RefBook<Workout>('w');
  const plannedMeals = new RefBook<PlannedMealItem>('p');
  const plannedWorkouts = new RefBook<PlannedWorkout>('q');
  const itemFoods = new Map<string, Food>();

  const once = <T>(load: () => Promise<T>) => {
    let promise: Promise<T> | null = null;
    return () => (promise ??= load());
  };
  const horizon = planHorizon(today);
  const changeFrom = addDays(today, -VOICE_COMMAND_LIMITS.changeDaysBack);
  const logged = once(async () => {
    const [items, done] = await Promise.all([
      deps.store.listMealItems(userId, changeFrom, today),
      deps.store.listWorkouts(userId, changeFrom, today),
    ]);
    return { items, done };
  });
  const planned = once(() => deps.store.listPlan(userId, today, horizon.to));
  const program = once(() => deps.store.getProgram(userId));
  const ownExercises = once(() => deps.store.listCustomExercises(userId));

  /** The foods of the items shown, for a new portion (`m1s1`). */
  async function loadItemFoods(items: readonly (MealItem | PlannedMealItem)[]) {
    const ids = [
      ...new Set(items.flatMap((i) => (i.foodId && !itemFoods.has(i.foodId) ? [i.foodId] : []))),
    ];
    if (ids.length === 0) return;
    for (const food of await deps.store.getFoods(userId, ids)) {
      itemFoods.set(food.id, toFood(food, locale));
    }
  }

  const foodLine = (ref: string, item: MealItem | PlannedMealItem) => ({
    ref,
    dayOffset: daysBetween(today, item.localDate),
    date: item.localDate,
    meal: item.mealType,
    food: item.label,
    portion: portionText(item),
    servings: (item.foodId ? (itemFoods.get(item.foodId)?.servings ?? []) : []).map((s, i) => ({
      ref: `${ref}s${i + 1}`,
      label: s.label,
      grams: s.grams,
    })),
  });

  const handlers: VoiceToolHandlers = {
    searchFoods: searchFoodsTool,

    async searchExercises(queries) {
      const [catalog, mine, recent] = await Promise.all([
        sources.getExerciseCatalog(),
        ownExercises(),
        logged(),
      ]);
      const all = [...mine, ...catalog.exercises];
      const byId = new Map(all.map((e) => [e.id, e]));
      const preferred = new Set(
        recent.done.flatMap((w) =>
          w.exercises.flatMap((e) => (e.exerciseId ? [e.exerciseId] : [])),
        ),
      );
      const results = queries
        .map((query) => query.trim())
        .filter((query) => query.length >= 2)
        .slice(0, VOICE_COMMAND_LIMITS.toolQueriesMax)
        .map((query) => ({
          query,
          exercises: searchExercises(
            all,
            query,
            locale,
            VOICE_COMMAND_LIMITS.toolResultsPerQuery,
            preferred,
          ).flatMap((id) => {
            const exercise = byId.get(id);
            if (!exercise) return [];
            return [
              {
                ref: exercises.refer(exercise),
                name: labelFor(exercise, locale),
                tracking: exercise.tracking,
              },
            ];
          }),
        }));
      return JSON.stringify({ results });
    },

    async findLoggedItems(input) {
      const { items, done } = await logged();
      const bounds = { min: -VOICE_COMMAND_LIMITS.changeDaysBack, max: 0 };
      const food = pick(items, input, today, bounds, (i) => ({
        localDate: i.localDate,
        mealType: i.mealType,
        food: true,
        text: i.label,
      }));
      const training = pick(done, input, today, bounds, (w) => ({
        localDate: w.localDate,
        mealType: null,
        food: false,
        text: workoutText(
          w,
          w.exercises.map((e) => e.label),
        ),
      }));
      await loadItemFoods(food);
      const shown = {
        food: food.map((item) => foodLine(mealItems.refer(item), item)),
        training: training.map((w) => ({
          ref: workouts.refer(w),
          dayOffset: daysBetween(today, w.localDate),
          date: w.localDate,
          kind: w.kind,
          activity: w.activity,
          name: w.name,
          minutes: w.minutes,
          effort: w.sessionRpe,
          exercises: w.exercises.map((e) => e.label),
        })),
      };
      return JSON.stringify(
        shown.food.length + shown.training.length > 0
          ? shown
          : { ...shown, note: 'Nothing logged on those days fits.' },
      );
    },

    async findPlannedItems(input) {
      const plan = await planned();
      const bounds = { min: 0, max: daysBetween(today, horizon.to) };
      const food = pick(plan.mealItems, input, today, bounds, (i) => ({
        localDate: i.localDate,
        mealType: i.mealType,
        food: true,
        text: i.label,
      }));
      const training = pick(plan.workouts, input, today, bounds, (w) => ({
        localDate: w.localDate,
        mealType: null,
        food: false,
        text: workoutText(w),
      }));
      await loadItemFoods(food);
      const shown = {
        food: food.map((item) => foodLine(plannedMeals.refer(item), item)),
        training: training.map((w) => ({
          ref: plannedWorkouts.refer(w),
          dayOffset: daysBetween(today, w.localDate),
          date: w.localDate,
          kind: w.kind,
          activity: w.activity,
          name: w.name,
          startTime: clock(w.startMinute),
          minutes: w.minutes,
          isMatch: w.isMatch,
        })),
      };
      return JSON.stringify(
        shown.food.length + shown.training.length > 0
          ? shown
          : { ...shown, note: 'Nothing planned on those days fits.' },
      );
    },

    async getRoutine() {
      const routine = await program();
      if (!routine) return JSON.stringify({ routine: null, note: 'The user has no routine.' });
      return JSON.stringify({
        name: routine.name,
        sessions: routine.sessions.map((session, s) => ({
          ref: `r${s + 1}`,
          name: session.name,
          exercises: session.exercises.map((e, x) => ({
            ref: `r${s + 1}x${x + 1}`,
            name: e.label,
            sets: e.sets,
            reps:
              e.repsMin === null
                ? null
                : e.repsMin === e.repsMax
                  ? e.repsMin
                  : `${e.repsMin}-${e.repsMax}`,
            seconds: e.durationS,
          })),
        })),
      });
    },

    async getWeek() {
      const activities = profile.plannedActivities;
      const { workPattern, workBlocks } = profile.week;
      return JSON.stringify({
        workPattern,
        workHours: workBlocks.map((b) => ({
          weekday: b.weekday,
          start: clock(b.startMinute),
          end: clock(b.endMinute),
        })),
        activities: activities.map((a, i) => ({
          ref: `a${i + 1}`,
          kind: a.kind,
          name: a.label,
          minutes: a.minutesPerSession,
          intensity: a.intensity,
          days: (a.days ?? []).map((d) => ({
            weekday: d.weekday,
            startTime: clock(d.startMinute),
            isMatch: d.isMatch,
          })),
        })),
        ...(activities.length === 0 ? { note: 'The user has no usual activities.' } : {}),
      });
    },
  };

  /** What core needs from this command: the refs handed out, the routine and the week. */
  async function refs(): Promise<{ refs: VoiceRefs; program: VoiceProgram | null }> {
    const routine = await program();
    return {
      refs: {
        foods: foodRefs.foods,
        exercises: exercises.byRef,
        mealItems: mealItems.byRef,
        workouts: workouts.byRef,
        plannedMeals: plannedMeals.byRef,
        plannedWorkouts: plannedWorkouts.byRef,
        itemFoods,
      },
      program: routine && voiceProgram(routine),
    };
  }

  return { handlers, refs };
}

/** The routine as core changes it: without its write time (`programToRequest` adds a new one). */
function voiceProgram(program: Program): VoiceProgram {
  return {
    id: program.id,
    name: program.name,
    origin: program.origin,
    templateKey: program.templateKey,
    aiJobId: program.aiJobId,
    sessions: program.sessions,
  };
}

/**
 * The typical week as "Mi semana" saves it; null until the user answers the work pattern there, as
 * a week cannot be saved without one (a week change then goes to its screen).
 */
function weekOf(profile: Profile): VoiceWeek | null {
  const { workPattern } = profile.week;
  if (workPattern === null) return null;
  return {
    workPattern,
    workBlocks: profile.week.workBlocks,
    dayStartMinute: profile.week.dayStartMinute,
    plannedActivities: profile.plannedActivities.map((a) => ({ ...a, days: a.days ?? [] })),
  };
}

/**
 * The heaviest weight ever lifted of each exercise a logged workout of the reading holds (spec 009
 * Safety): only those are read.
 */
async function heaviestOf(
  deps: Pick<Deps, 'store'>,
  userId: string,
  reading: VoiceReading,
  refs: VoiceRefs,
): Promise<Map<string, number>> {
  const ids = [
    ...new Set(
      reading.operations.flatMap((op) =>
        op.op === 'log_workout'
          ? op.exercises.flatMap((e) => {
              const exercise = e.exerciseRef ? refs.exercises.get(e.exerciseRef.trim()) : undefined;
              return exercise ? [exercise.id] : [];
            })
          : [],
      ),
    ),
  ];
  const heaviest = new Map<string, number>();
  await Promise.all(
    ids.map(async (id) => {
      const rows = await deps.store.listExerciseSetRows(userId, id);
      const best = Math.max(0, ...rows.map((r) => r.set.weightKg ?? 0));
      if (best > 0) heaviest.set(id, best);
    }),
  );
  return heaviest;
}

/**
 * The targets before and after a week change that changes the training load (AC10, D6), as "Mi semana"
 * would compute them; none under `ed_soft_stop` (D7, AC22). A week whose targets would be blocked is
 * dropped as against the rules, as its save would be.
 */
async function withWeekTargets(
  deps: Pick<Deps, 'store'>,
  userId: string,
  loaded: Loaded,
  response: Extract<VoiceCommandResponse, { status: 'draft' }>,
): Promise<Extract<VoiceCommandResponse, { status: 'draft' }>> {
  const { profile, me, today } = loaded;
  const changes = response.operations.filter(
    (op): op is Extract<VoiceOperation, { kind: 'edit_week' }> =>
      op.kind === 'edit_week' && op.targetsChange,
  );
  if (changes.length === 0 || profile.jobActivity === null) return response;
  const hidden = profile.safetyFlags.includes('ed_soft_stop');
  const context = await deps.store.getSafetyContext(userId, addDays(today, -6));
  // Under the nutritionist's targets (spec 022 AC17) the week does not change the targets in use.
  const before = me.targets && !me.overrideApplied ? targetsOnly(me.targets) : null;
  const dropped = [...response.dropped];
  const operations = response.operations.flatMap((op): VoiceOperation[] => {
    if (op.kind !== 'edit_week' || !op.targetsChange) return [op];
    const evaluation = evaluateStoredProfile(
      {
        ...profile,
        jobActivity: profile.jobActivity!,
        plannedActivities: op.after.plannedActivities,
      },
      profile.weightKg,
      today,
      context.weights,
    );
    if (evaluation.kind === 'blocked') {
      dropped.push({ mention: op.mention, reason: 'rules' });
      return [];
    }
    const after = evaluation.targets ? targetsOnly(evaluation.targets) : null;
    return [{ ...op, targets: !hidden && before && after ? { before, after } : null }];
  });
  return { ...response, operations, dropped };
}

/**
 * `POST /me/voice/command` (spec 021 AC4–AC14, AC19–AC23). A safety term (eating disorder, self-harm,
 * pregnancy) gives the assistant's fixed reply without a model call or a count, and raises the flag as
 * spec 015 does (D8); so does a signal the model noticed. Otherwise the cap of 40 a day, then the model
 * with its six tools, then core, which keeps only what the write rules accept and computes every
 * number. Nothing is stored but the `ai_usage` row (and a raised flag): the app writes on "Confirmar".
 */
export function createVoiceCommander(
  deps: Pick<Deps, 'store' | 'now' | 'monitor' | 'aiDailyBudgetUsd'> & {
    readVoiceCommand: ReadVoiceCommand;
  },
  sources: {
    getFoodCatalog: () => Promise<Catalog>;
    getExerciseCatalog: () => Promise<ExerciseCatalog>;
  },
) {
  return async function runVoiceCommand(
    userId: string,
    request: VoiceCommandRequest,
  ): Promise<VoiceCommandResult> {
    const me = await effectiveMe(deps, userId);
    const profile = me.profile;
    if (!profile) return 'no_profile';
    const today = request.localDate;

    let weights: WeightEntry[] | null = null;
    const raise = async () => {
      weights ??= await deps.store.listWeights(
        userId,
        addDays(today, -(2 * WEIGHT_TREND_RULES.windowDays - 1)),
        today,
      );
      return raiseEdSoftStop(deps, userId, today, weights);
    };

    const termKind = voiceSafetyKind(request.text);
    if (termKind) {
      const flagsChanged = voiceSafetyRaisesSoftStop(termKind) ? await raise() : false;
      return { status: 'safety', kind: termKind, flagsChanged };
    }

    const cap = await dailyCap(deps, userId, 'voice_command');
    if (!cap.allowed) return 'cap_reached';

    const loaded: Loaded = { today, locale: request.locale, me, profile };
    const tools = await createTools(deps, sources, userId, loaded);
    let usage: AiUsage;
    let reading;
    try {
      ({ reading, usage } = await deps.readVoiceCommand(
        { text: request.text, today, localTime: request.localTime, locale: request.locale },
        tools.handlers,
      ));
    } catch (failure) {
      if (!(failure instanceof AiUnavailableError)) throw failure;
      await recordAiFailure(deps, userId, failure);
      return 'ai_unavailable';
    }
    await recordAiCall(deps, userId, usage);

    const { refs, program } = await tools.refs();
    const response = validateVoiceOperations({
      reading,
      text: request.text,
      today,
      localTime: request.localTime,
      locale: request.locale,
      refs,
      program,
      week: weekOf(profile),
      heaviestKg: await heaviestOf(deps, userId, reading, refs),
      newId: () => crypto.randomUUID(),
    });
    if (response.status === 'safety') {
      const flagsChanged = voiceSafetyRaisesSoftStop(response.kind) ? await raise() : false;
      return { ...response, flagsChanged };
    }
    if (response.status === 'draft') return withWeekTargets(deps, userId, loaded, response);
    return response;
  };
}
