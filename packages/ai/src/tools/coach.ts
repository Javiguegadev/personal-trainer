import type Anthropic from '@anthropic-ai/sdk';
import {
  COACH_LIMITS,
  COACH_STATS_RULES,
  CoachNutrientSchema,
  CoachSearchExercisesInputSchema,
  CoachSearchFoodsInputSchema,
  CoachStatsTopicSchema,
  GetUserStatsInputSchema,
  MuscleGroupSchema,
  type AssistantContext,
  type CoachSearchExercisesInput,
  type CoachSearchFoodsInput,
  type CoachStep,
  type GetUserStatsInput,
  type Nutrients,
  type SafetyFlag,
  type UserStats,
} from '@pt/contracts';
import {
  coachPassageAllowed,
  roundTo,
  type CoachExercise,
  type CoachExerciseResults,
  type CoachFood,
  type CoachFoodResults,
  type CoachReads,
} from '@pt/core';
import type { z } from 'zod';
import { GET_GUIDELINE_TOOL, answerGetGuideline } from './get-guideline';

/**
 * The coach's four read-only tools (spec 033). The model writes the inputs, checked with Zod; everything
 * about the person (their logs, flags, preferences, equipment) comes from the caller's `CoachSources`,
 * never from the model (AC10). What each call returned is kept in `reads`, so `@pt/core` can refuse a
 * citation of anything else (AC12).
 */

const GET_USER_STATS_TOOL: Anthropic.Tool = {
  name: 'get_user_stats',
  description: `Reads the person's own logs as one row per week (oldest first, at most ${COACH_STATS_RULES.weeksMax} weeks), with the first and the last block of weeks compared and their difference already computed: \`first\` and \`last\` are averages of \`blockWeeks\` weeks each and \`weeksApart\` is the time between them. Sets per muscle count a main muscle as one and a secondary one as half; a week with no workout logged counts as zero. Topics: \`food\` (days logged in full, average kcal, protein, carbohydrates, fat and fibre, today's targets), \`weight\` (weekly average), \`training\` (workouts, minutes, mean effort, sets per muscle and week, and \`topExercises\`: the names of the exercises logged most, to ask for with \`exercise\`), \`sleep\` (average minutes, days with little sleep, days with high stress) and \`exercise\` (one exercise, named in \`exercise\` as the person says it: sessions, best set, estimated one-rep max, record). Call it for any question about how the last weeks went. \`status\`: \`ok\`; \`not_enough\` (too few logged weeks to compare); \`not_available\` (the app does not show it to this person, or the exercise is not in their log).`,
  input_schema: {
    type: 'object',
    properties: {
      topic: { type: 'string', enum: [...CoachStatsTopicSchema.options] },
      weeks: {
        type: 'integer',
        minimum: 1,
        maximum: COACH_STATS_RULES.weeksMax,
        description: `How many weeks back; leave it out for all ${COACH_STATS_RULES.weeksMax}.`,
      },
      exercise: { type: 'string', description: 'Only for the topic `exercise`: its name.' },
    },
    required: ['topic'],
    additionalProperties: false,
  },
};

const SEARCH_FOODS_TOOL: Anthropic.Tool = {
  name: 'search_foods',
  description:
    "Finds foods of the app's catalog that fit the person's diet, allergies and dislikes: by name (`query`, a food or a kind of food in the language of the answer), the best sources of a nutrient (`nutrient`), or both. Returns at most 8, one per row: ref | name | values per 100 g or ml | a usual serving with its values. Only a food it returned may be suggested, by its ref.",
  input_schema: {
    type: 'object',
    properties: {
      query: { type: 'string', description: 'One food or kind of food, such as "legumbres".' },
      nutrient: { type: 'string', enum: [...CoachNutrientSchema.options] },
    },
    additionalProperties: false,
  },
};

const SEARCH_EXERCISES_TOOL: Anthropic.Tool = {
  name: 'search_exercises',
  description:
    "Finds exercises of the app's catalog that fit the person's equipment and load no injured area: by name (`query`), by main muscle (`muscle`), or others for the same muscles as one they name (`alternativeTo`). Returns at most 8, one per row: ref | name | main muscles | other muscles | equipment. Only an exercise it returned may be suggested, by its ref.",
  input_schema: {
    type: 'object',
    properties: {
      query: { type: 'string', description: 'An exercise name.' },
      muscle: { type: 'string', enum: [...MuscleGroupSchema.options] },
      alternativeTo: { type: 'string', description: 'The exercise to replace.' },
    },
    additionalProperties: false,
  },
};

/** The same list for every user: it is part of the cached prefix. */
export const COACH_TOOLS: Anthropic.Tool[] = [
  GET_USER_STATS_TOOL,
  GET_GUIDELINE_TOOL,
  SEARCH_FOODS_TOOL,
  SEARCH_EXERCISES_TOOL,
];

/** What the screen says while each tool runs (AC15). */
export const COACH_TOOL_STEPS: Readonly<Record<string, CoachStep>> = {
  get_user_stats: 'stats',
  get_guideline: 'guidelines',
  search_foods: 'foods',
  search_exercises: 'exercises',
};

/** The person's side of the tools: `coachStats`, `coachFoodSearch` and `coachExerciseSearch` over their data. */
export interface CoachSources {
  context: AssistantContext;
  flags: readonly SafetyFlag[];
  stats: (request: GetUserStatsInput) => Promise<UserStats>;
  foods: (request: CoachSearchFoodsInput) => Promise<CoachFoodResults>;
  exercises: (request: CoachSearchExercisesInput) => Promise<CoachExerciseResults>;
}

export interface CoachToolbox {
  /** What the tools returned so far in this request. */
  reads: CoachReads;
  /** The text answer of one call; an invalid input gets an error text the model can act on. */
  run: (name: string, input: unknown) => Promise<string>;
}

/**
 * A food's value as the sentence check accepts it (`checkCoachSentence`): as it is, or rounded to a whole
 * number, so the model never copies a decimal the check would refuse.
 */
const value = (n: number) => (roundTo(n, 1) === n ? n : Math.round(n));

const nutrientsText = (n: Nutrients) =>
  [
    `${value(n.kcal)} kcal`,
    `protein ${value(n.proteinG)} g`,
    `carbohydrates ${value(n.carbsG)} g`,
    `fat ${value(n.fatG)} g`,
    ...(n.fiberG === null ? [] : [`fibre ${value(n.fiberG)} g`]),
  ].join(', ');

const foodRow = (ref: string, food: CoachFood) =>
  [
    ref,
    food.name,
    `per 100 ${food.unit}: ${nutrientsText(food.per100)}`,
    food.serving
      ? `${food.serving.label} (${value(food.serving.quantity)} ${food.unit}): ${nutrientsText(food.serving.nutrients)}`
      : '-',
  ].join(' | ');

const exerciseRow = (ref: string, exercise: CoachExercise) =>
  [
    ref,
    exercise.name,
    exercise.primaryMuscles.join(', ') || '-',
    exercise.secondaryMuscles.join(', ') || '-',
    exercise.equipment.join(', ') || '-',
  ].join(' | ');

const NAME_AT_MOST = `Name at most ${COACH_LIMITS.optionsMax}.`;

/** The tools of one request, over one person's data. */
export function createCoachToolbox(sources: CoachSources): CoachToolbox {
  const passageIds = new Set<string>();
  const stats: UserStats[] = [];
  const foods = new Map<string, CoachFood>();
  const exercises = new Map<string, CoachExercise>();

  /** The short ref of an option: the one it already has, or the next (`f1`, `e1`). */
  const refOf = <T extends { id: string }>(map: Map<string, T>, letter: string, option: T) => {
    for (const [ref, known] of map) if (known.id === option.id) return ref;
    const ref = `${letter}${map.size + 1}`;
    map.set(ref, option);
    return ref;
  };

  const parsed = async <T>(
    schema: z.ZodType<T>,
    input: unknown,
    answer: (request: T) => Promise<string>,
  ) => {
    const request = schema.safeParse(input);
    if (request.success) return answer(request.data);
    const issues = request.error.issues
      .map((issue) => `${issue.path.join('.') || 'input'}: ${issue.message}`)
      .join('; ');
    return `Error: invalid input (${issues}).`;
  };

  const run = async (name: string, input: unknown): Promise<string> => {
    switch (name) {
      case 'get_user_stats':
        return parsed(GetUserStatsInputSchema, input, async (request) => {
          const result = await sources.stats(request);
          stats.push(result);
          return JSON.stringify(result);
        });
      case 'get_guideline':
        return answerGetGuideline(input, sources.flags, {
          allow: (passage) => coachPassageAllowed(passage, sources),
          onGiven: (given) => given.forEach((passage) => passageIds.add(passage.id)),
        });
      case 'search_foods':
        return parsed(CoachSearchFoodsInputSchema, input, async (request) => {
          const found = await sources.foods(request);
          if (found.status === 'not_available') {
            return 'Not available for this person: suggest no food.';
          }
          if (found.foods.length === 0) return 'No food found that fits the person.';
          return [
            'ref | name | values | usual serving',
            ...found.foods.map((food) => foodRow(refOf(foods, 'f', food), food)),
            NAME_AT_MOST,
            ...(found.unchecked
              ? [
                  'Something the person avoids was checked by name only: tell them to check the food fits them.',
                ]
              : []),
          ].join('\n');
        });
      case 'search_exercises':
        return parsed(CoachSearchExercisesInputSchema, input, async (request) => {
          const found = await sources.exercises(request);
          if (found.status === 'not_available') {
            return 'Not available for this person: suggest no exercise.';
          }
          if (found.status === 'not_found') return 'The exercise to replace is not in the catalog.';
          if (found.exercises.length === 0) return 'No exercise found that fits the person.';
          return [
            'ref | name | main muscles | other muscles | equipment',
            ...found.exercises.map((e) => exerciseRow(refOf(exercises, 'e', e), e)),
            NAME_AT_MOST,
          ].join('\n');
        });
      default:
        return 'Error: unknown tool.';
    }
  };

  return { reads: { passageIds, stats, foods, exercises }, run };
}
