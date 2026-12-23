import type {
  AssistantTopic,
  CoachReading,
  CoachSearchExercisesInput,
  CoachSearchFoodsInput,
  CoachStep,
  GetUserStatsInput,
  Locale,
  UserStats,
} from '@pt/contracts';
import {
  assistantSafetySignals,
  coachContext,
  coachReplyStart,
  coachStreamedReply,
  createCoachReleaser,
  normalizeAssistantText,
  type CoachCheckInput,
  type CoachExercise,
  type CoachExerciseResults,
  type CoachFood,
  type CoachFoodEntry,
  type CoachFoodResults,
  type CoachReplyResult,
  type CoachScreens,
} from '@pt/core';
import { mockAssistantReading } from './assistant';
import type { MockCatalogFood } from './foods';

/**
 * The mock's stand-in for the coach model (spec 033): no AI, a few rules over the question that call the
 * same `@pt/core` tools over the mock's own data, and the same checks of the answer as the API.
 *
 * - "[coach 503]": the coach fails and the assistant answers (AC3).
 * - "[presupuesto]" / "[budget]": the premium share of the budget is spent (AC2).
 * - "[lento]" / "[slow]": each step stays 1.5 s on the screen (AC15).
 * - a menu, a program: `out_of_scope` with the button to its screen (AC14).
 * - creatine: an answer with the supplement notice (AC13).
 * - an exercise to replace ("alternativa a …", "alternative to …"): `search_exercises`.
 * - muscles, then progress or weeks: `get_user_stats`.
 * - foods, dinner or protein: `search_foods`.
 * - anything else: the assistant's scripted answer (spec 015), as the coach.
 */

export const isMockCoachFailure = (question: string): boolean => /\[coach 503\]/i.test(question);

export const isMockCoachBudgetSpent = (question: string): boolean =>
  /\[(presupuesto|budget)\]/i.test(question);

const SLOW_STEP_MS = 1500;

/** How long each step of a question stays on the screen. */
export const mockCoachStepMs = (question: string, stepMs: number): number =>
  /\[(lento|slow)\]/i.test(question) ? SLOW_STEP_MS : stepMs;

/** The person as the API reads them: the checks' input and the tools over their own data. */
export interface MockCoachPerson extends Omit<CoachCheckInput, 'reads'> {
  screens: CoachScreens;
  stats: (request: GetUserStatsInput) => UserStats;
  foods: (request: CoachSearchFoodsInput) => CoachFoodResults;
  exercises: (request: CoachSearchExercisesInput) => CoachExerciseResults;
}

/** A mock food as the coach's search reads it: its tags are not curated, so a diet or an allergy gets none. */
export const mockCoachFoodEntry = (food: MockCatalogFood, locale: Locale): CoachFoodEntry => ({
  id: food.id,
  origin: 'catalog',
  nameEs: food.nameEs,
  nameEn: food.nameEn,
  synonymsEs: food.synonymsEs ?? [],
  popularity: food.popularity,
  per100g: food.per100g,
  unit: food.unit,
  servings: food.servings.map((s) => ({
    label: locale === 'en' ? s.labelEn : s.labelEs,
    grams: s.grams,
  })),
  allergens: [],
  allergensCurated: false,
  dietOrigin: null,
  containsAlcohol: false,
});

const reading = (over: Partial<CoachReading>): CoachReading => ({
  kind: 'answer',
  signals: [],
  dataEntry: null,
  goTo: null,
  passageIds: [],
  contextRefs: [],
  foodRefs: [],
  exerciseRefs: [],
  text: '',
  language: 'es',
  ...over,
});

/** Answers one question; `at` reports each step. `unavailable` is a model that failed with nothing shown. */
export async function mockCoachReply(
  question: string,
  topic: AssistantTopic | null,
  person: MockCoachPerson,
  at: (step: CoachStep) => Promise<void>,
): Promise<CoachReplyResult | 'unavailable'> {
  const { flags, prefs, screens } = person;
  const context = coachContext(person.context);
  const { locale } = context;
  const passageIds = new Set<string>();
  const stats: UserStats[] = [];
  const foods = new Map<string, CoachFood>();
  const exercises = new Map<string, CoachExercise>();
  const say = (es: string, en: string) => (locale === 'en' ? en : es);
  const amount = (value: number) =>
    Math.round(value).toLocaleString(locale === 'en' ? 'en' : 'es', { useGrouping: false });

  const readStats = async (request: GetUserStatsInput) => {
    await at('stats');
    const result = person.stats(request);
    stats.push(result);
    return result;
  };
  const fewWeeks = () =>
    say(
      'Todavía no hay semanas suficientes registradas para comparar. Cuando registres un poco más, lo miramos juntos.',
      'There are not enough logged weeks to compare yet. Once you log a little more, we can look at it together.',
    );

  const read = async (): Promise<CoachReading | 'unavailable'> => {
    const q = normalizeAssistantText(question);
    if (/\bmenus?\b|plan de comidas|meal plan/.test(q)) {
      return reading({ kind: 'out_of_scope', goTo: 'menu' });
    }
    if (/hazme una rutina|hazme un programa|make me a program|workout program/.test(q)) {
      return reading({ kind: 'out_of_scope', goTo: 'program' });
    }
    if (/creatin/.test(q)) {
      await at('guidelines');
      passageIds.add('g-supplements-01');
      return reading({
        passageIds: ['g-supplements-01'],
        text: say(
          'La creatina es uno de los suplementos más estudiados: ayuda a ganar fuerza cuando se combina con entrenamiento de fuerza.',
          'Creatine is one of the most studied supplements: it helps build strength when combined with strength training.',
        ),
      });
    }
    const replace = /(?:alternativas? (?:a|al|a la)|alternatives? to) (.+)/.exec(q)?.[1];
    if (replace) {
      await at('exercises');
      const found = person.exercises({ alternativeTo: replace }).exercises.slice(0, 2);
      if (found.length === 0) return reading({ kind: 'no_source' });
      found.forEach((exercise, i) => exercises.set(`e${i + 1}`, exercise));
      return reading({
        exerciseRefs: [...exercises.keys()],
        goTo: 'routine',
        text: say(
          `Trabajan el mismo músculo: ${found.map((e) => e.name).join(' y ')}. Puedes cambiarlo en tu rutina.`,
          `They work the same muscle: ${found.map((e) => e.name).join(' and ')}. You can swap it in your routine.`,
        ),
      });
    }
    if (/musculo|muscle/.test(q)) {
      const training = await readStats({ topic: 'training' });
      return reading({
        contextRefs: ['history'],
        goTo: 'routine',
        text:
          training.status === 'ok'
            ? say(
                'Tus series se reparten entre varios músculos. Algunos tienen menos que otros: en tu rutina ves cuáles.',
                'Your sets are spread over several muscles. Some have fewer than others: your routine shows which.',
              )
            : fewWeeks(),
      });
    }
    if (/progres|semanas|weeks|mejorad|improv/.test(q)) {
      const training = await readStats({ topic: 'training' });
      const change = training.topic === 'training' ? training.comparison : null;
      return reading({
        contextRefs: ['history'],
        text: change
          ? say(
              `Has pasado de ${change.first.minutes} a ${change.last.minutes} minutos de entreno por semana. Es un cambio que ya se nota en tu registro.`,
              `You went from ${change.first.minutes} to ${change.last.minutes} minutes of training a week. Your log already shows the change.`,
            )
          : fewWeeks(),
      });
    }
    if (/alimento|cenar|ceno|comer|comida|foods?\b|dinner|\beat\b/.test(q)) {
      await at('foods');
      for (const query of locale === 'en' ? ['lentils', 'egg'] : ['lentejas', 'huevo']) {
        const [food] = person.foods({ query, nutrient: 'protein' }).foods;
        if (food) foods.set(`f${foods.size + 1}`, food);
      }
      const named = [...foods.values()];
      if (named.length === 0) return reading({ kind: 'no_source' });
      const list = named
        .map((food) =>
          say(
            `${food.name} (${amount(food.per100.proteinG)} g de proteína por 100 g)`,
            `${food.name} (${amount(food.per100.proteinG)} g of protein per 100 g)`,
          ),
        )
        .join(say(' y ', ' and '));
      return reading({
        foodRefs: [...foods.keys()],
        goTo: 'menu',
        text: say(
          `Con buena proteína tienes: ${list}. Elige la que más te guste.`,
          `With good protein you have: ${list}. Pick the one you like best.`,
        ),
      });
    }
    const plain = mockAssistantReading(question, topic, context);
    if (plain === 'unavailable') return plain;
    if (plain.passageIds.length > 0) await at('guidelines');
    plain.passageIds.forEach((id) => passageIds.add(id));
    return reading(plain);
  };

  await at('reading');
  if (isMockCoachFailure(question)) return 'unavailable';
  const answer = await read();
  if (answer === 'unavailable') return answer;
  await at('writing');

  const { text, ...header } = answer;
  const input = {
    questionSignals: assistantSafetySignals(question),
    context,
    flags,
    prefs,
    screens,
    reads: { passageIds, stats, foods, exercises },
    header,
  };
  const start = coachReplyStart(input);
  if (!start.stream) return start.result;
  const releaser = createCoachReleaser(input, start.cited);
  const { refusal } = releaser.push(text, true);
  return coachStreamedReply({ ...input, cited: start.cited, shown: releaser.shown, refusal });
}
