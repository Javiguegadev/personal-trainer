import {
  AiUnavailableError,
  createCoachToolbox,
  type AiUsage,
  type CoachSources,
  type CoachStreamResult,
  type StreamCoach,
} from '@pt/ai';
import type {
  AssistantAskRequest,
  AssistantContext,
  CoachStep,
  GetUserStatsInput,
  Locale,
  PlanId,
  Profile,
} from '@pt/contracts';
import {
  adaptationOffered,
  assistantSafetySignals,
  buildExerciseStats,
  canUse,
  coachContext,
  coachExerciseSearch,
  coachFoodSearch,
  coachReplyStart,
  coachStats,
  coachStatsFrom,
  coachStreamedReply,
  createCoachReleaser,
  mealPlanAvailability,
  workoutProgramAiOffered,
  type AnswerRefusal,
  type AnswerReleaser,
  type CoachDietaryPrefs,
  type CoachFoodEntry,
  type CoachReadingHeader,
  type CoachReplyResult,
  type CoachReplyStart,
  type CoachScreens,
  type CoachStatsInput,
} from '@pt/core';
import type { CatalogFood, Deps, MeRecord } from '../deps';
import type { Catalog } from './foods';
import { hasLinkedTrainer } from './professional';
import type { ExerciseCatalog } from './training';

/** A question the coach answered (spec 033), before the API adds the counts and the flag change. */
export interface CoachAnswer extends CoachReplyResult {
  /** Null when no model was called. */
  usage: AiUsage | null;
  /** Milliseconds from the call to the first sentence; null when no sentence was sent. */
  firstSentenceMs: number | null;
}

/** Everything about the person one question needs, read on the server: never from the model or the app. */
export interface CoachPerson extends CoachSources {
  prefs: CoachDietaryPrefs | null;
  screens: CoachScreens;
}

export interface CoachEvents {
  onStep: (step: CoachStep) => void;
  /** One checked sentence to append. */
  onSentence: (sentence: string) => void;
}

/**
 * The coach's pipeline, streamed (spec 033 AC10–AC14), as `streamAssistantQuestion`: the tools run over
 * the person's data; once the reading's facts are complete, `coachReplyStart` decides every fixed and
 * safety reply and stops the model; an answer is released sentence by sentence, each one checked. The
 * caller has already handled a question whose own safety terms skip the model (AC11). Throws
 * `AiUnavailableError` only when nothing was shown, so the assistant can still answer (AC3). The eval runs
 * this same function.
 */
export async function streamCoachQuestion(
  stream: StreamCoach,
  person: CoachPerson,
  request: Pick<AssistantAskRequest, 'question' | 'history' | 'topic'>,
  events: CoachEvents,
  now: () => number = Date.now,
): Promise<CoachAnswer> {
  const { flags, prefs, screens } = person;
  const context = coachContext(person.context);
  const toolbox = createCoachToolbox({ ...person, context });
  const checks = {
    questionSignals: assistantSafetySignals(request.question),
    context,
    flags,
    prefs,
    screens,
    reads: toolbox.reads,
  };
  const startedAt = now();
  const controller = new AbortController();
  const state: {
    header: CoachReadingHeader | null;
    start: CoachReplyStart | null;
    releaser: AnswerReleaser | null;
    refusal: AnswerRefusal | null;
    firstSentenceMs: number | null;
  } = { header: null, start: null, releaser: null, refusal: null, firstSentenceMs: null };

  const begin = (header: CoachReadingHeader) => {
    state.header = header;
    state.start = coachReplyStart({ ...checks, header });
    if (state.start.stream) state.releaser = createCoachReleaser(checks, state.start.cited);
    else controller.abort();
  };
  const release = (text: string, final: boolean) => {
    if (!state.releaser || state.refusal) return;
    const out = state.releaser.push(text, final);
    for (const sentence of out.sentences) {
      state.firstSentenceMs ??= now() - startedAt;
      events.onSentence(sentence);
    }
    if (out.refusal) {
      state.refusal = out.refusal;
      controller.abort();
    }
  };
  const finish = (usage: AiUsage, refusal: AnswerRefusal | null): CoachAnswer => {
    const { header, start, releaser, firstSentenceMs } = state;
    if (!header || !start) throw new Error('streamCoachQuestion: no reading');
    if (!start.stream) return { ...start.result, usage, firstSentenceMs };
    const shown = releaser?.shown ?? '';
    const reply = coachStreamedReply({ ...checks, header, cited: start.cited, shown, refusal });
    return { ...reply, usage, firstSentenceMs };
  };

  let result: CoachStreamResult;
  try {
    result = await stream(
      {
        context,
        history: request.history,
        topic: request.topic,
        question: request.question,
        screens,
      },
      toolbox,
      {
        signal: controller.signal,
        onStep: events.onStep,
        onPartial: (partial) => {
          if (!state.start && partial.header) begin(partial.header);
          release(partial.text, partial.textDone);
        },
      },
    );
  } catch (failure) {
    // Some sentences are on the screen: they stay, and the answer ends as incomplete (AC3).
    if (failure instanceof AiUnavailableError && state.releaser?.shown) {
      return finish(failure.usage, 'model_failed');
    }
    throw failure;
  }

  if (result.reading) {
    // The facts came after the text, or all at once: the whole reading decides now, never unchecked.
    const { reading } = result;
    if (!state.start) begin(reading);
    release(reading.text, true);
  }
  return finish(result.usage, state.refusal);
}

/** A stored catalog food as the coach's search reads it. */
export const coachFoodEntry = (food: CatalogFood, locale: Locale): CoachFoodEntry => ({
  id: food.id,
  origin: food.origin,
  nameEs: food.nameEs,
  nameEn: food.nameEn,
  synonymsEs: food.synonymsEs,
  popularity: food.popularity,
  per100g: food.per100g,
  unit: food.unit,
  servings: food.servings.map((s) => ({
    label: locale === 'en' ? s.labelEn : s.labelEs,
    grams: s.grams,
  })),
  allergens: [...food.allergens, ...food.traces],
  allergensCurated: food.allergensCurated ?? false,
  dietOrigin: food.dietOrigin ?? null,
  containsAlcohol: food.containsAlcohol ?? false,
});

/** The catalogs the coach's searches read, cached by the route. */
export interface CoachCatalogSources {
  getFoodCatalog: () => Promise<Catalog>;
  getExerciseCatalog: () => Promise<ExerciseCatalog>;
}

/** The logs one topic reads; the others stay empty, so a question loads only what it asks about. */
type TopicLogs = Partial<
  Pick<CoachStatsInput, 'mealItems' | 'workouts' | 'weights' | 'checkins' | 'catalog' | 'bests'>
>;

/**
 * The person of one question (AC6–AC9): the flags, preferences and screens, and the tools over their own
 * rows. The logs are read only when the model asks for their topic.
 */
export async function loadCoachPerson(
  deps: Pick<Deps, 'store'>,
  sources: CoachCatalogSources,
  input: {
    userId: string;
    plan: PlanId;
    me: Pick<MeRecord, 'dietaryPrefs' | 'targets'>;
    profile: Profile;
    context: AssistantContext;
    today: string;
    locale: Locale;
  },
): Promise<CoachPerson> {
  const { store } = deps;
  const { userId, plan, me, profile, context, today, locale } = input;
  const flags = profile.safetyFlags;
  const prefs = me.dietaryPrefs;
  const from = coachStatsFrom(today);
  const linkedTrainer = await hasLinkedTrainer(store, userId);

  /** The catalog with the user's own exercises, which their log may name. */
  const exercises = async () => {
    const [catalog, own] = await Promise.all([
      sources.getExerciseCatalog(),
      store.listCustomExercises(userId),
    ]);
    return [...catalog.exercises, ...own];
  };
  const logsOf = async (topic: GetUserStatsInput['topic']): Promise<TopicLogs> => {
    switch (topic) {
      case 'food':
        return { mealItems: await store.listMealItems(userId, from, today) };
      case 'weight':
        return { weights: await store.listWeights(userId, from, today) };
      case 'sleep':
        return { checkins: await store.listCheckins(userId, from, today) };
      case 'training': {
        const [workouts, catalog] = await Promise.all([
          store.listWorkouts(userId, from, today),
          exercises(),
        ]);
        return { workouts, catalog };
      }
      case 'exercise': {
        const [workouts, catalog, rows] = await Promise.all([
          store.listWorkouts(userId, from, today),
          exercises(),
          store.listExerciseSetRows(userId),
        ]);
        return { workouts, catalog, bests: buildExerciseStats(rows) };
      }
    }
  };

  return {
    context,
    flags,
    prefs,
    screens: {
      menu: mealPlanAvailability(flags, me.targets !== null) === 'ok',
      program: canUse(plan, 'workout_program', 0).allowed && workoutProgramAiOffered(flags),
      adaptation: canUse(plan, 'training_adaptation', 0).allowed && adaptationOffered(flags),
      linkedTrainer,
    },
    stats: async (request) =>
      coachStats(request, {
        today,
        locale,
        units: profile.units,
        flags,
        mealItems: [],
        workouts: [],
        weights: [],
        checkins: [],
        catalog: [],
        bests: [],
        targets: me.targets,
        ...(await logsOf(request.topic)),
      }),
    foods: async (request) =>
      coachFoodSearch(request, {
        catalog: (await sources.getFoodCatalog()).foods.map((food) => coachFoodEntry(food, locale)),
        prefs,
        flags,
        locale,
      }),
    exercises: async (request) =>
      coachExerciseSearch(request, {
        catalog: await exercises(),
        flags,
        injuryAreas: profile.injuryAreas,
        equipmentAccess: profile.equipmentAccess,
        linkedTrainer,
        locale,
      }),
  };
}
