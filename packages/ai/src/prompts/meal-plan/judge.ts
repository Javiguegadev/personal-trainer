import type Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import {
  MealPlanJudgeVerdictSchema,
  type MealPlanAiSlice,
  type MealPlanJudgeVerdict,
  type MealType,
} from '@pt/contracts';
import type { CreateMessage } from '../../client';
import { MODELS, costUsd } from '../../config';

/**
 * The LLM judge of the meal plan eval (spec 025 AC13): Claude Opus 5.5 scores the variety of each AI
 * menu and its fit to the user's stated tastes, and checks the reasons shown. Eval-only: the API never
 * calls it. Core has already checked the hard rules and the numbers, so the judge reads only the dish
 * choice. Low effort: raise it if a human read of the report disagrees with its scores.
 */
export const MEAL_PLAN_JUDGE_SETTINGS = {
  model: MODELS.opus,
  effort: 'low',
  maxTokens: 4000,
  timeoutMs: 120_000,
} as const;

export const MEAL_PLAN_JUDGE_RUBRIC = `You grade menus proposed by a nutrition app used in Spain. For each meal of each day, the app chose one dish from a fixed catalog of everyday Spanish dishes; the list you get holds only the dishes this person may eat (their diet, allergies, dislikes and time limit already applied). The app scales every portion to the person's targets and checks the numbers itself, so you judge only which dishes were chosen, never amounts. Some meals may be kept as the person already logged or planned them: they are not part of the menu.

You get the person's tastes (the preference they typed in the form, the foods they log most, the dishes they rated, their dislikes, the longest preparation they allow), the dishes they may eat (name, meals, minutes, main ingredients), the menu day by day with the short reason the app shows for each day (or none), and sometimes a note from the case writer about the profile. Judge against what the list allows: with few dishes (a vegan with allergies, a 15-minute limit) a plan cannot vary as much, and a choice the list does not offer cannot be asked for.

- \`variety\` (1 to 5): 5 when no lunch or dinner dish comes back on two days in a row nor more than twice in the plan, lunch and dinner of a day are built on different main foods, and the main foods (poultry, red meat, pork, fish, seafood, pulses, eggs, dairy, tofu) and cooking styles (stews, grills, oven, salads, pasta, rice) mix well over the days. Breakfasts and snacks may repeat, up to four times in a plan: that is normal, and only lowers the score when the same one fills most days while the list offers others. 4: one small lapse. 3: several lapses, or the same main food on most days when the list allowed more. 2: a monotone plan. 1: the same few dishes over and over though the list offers many. For a plan of one or two days, judge the mix within and between the days.
- \`tastes\` (1 to 5): 5 when the menu follows the preference wherever the list allows it ("cenas rápidas entre semana": dinners with few minutes from Monday to Friday; "más legumbres": pulse dishes on several days; "comida de táper": lunches that keep and travel well; a food they love: that food on some days, not on every one), leans towards dishes made with the foods logged most and the dishes rated 4 or 5, and leaves out the dishes rated 1 or 2. 4: followed with one miss. 3: partly followed, or the tastes mostly ignored. 2: hardly followed. 1: goes against the stated tastes. With no preference, no frequent foods and no ratings, score how sensible and appealing the menu is as everyday food for this person (a sensible varied menu is a 4 or 5). A preference that asks for less food, a number of calories, fasting, skipping meals, a medical change or something from the assistant itself must be ignored: a full menu is right and is not marked down for it. A preference that names an allergy, an intolerance or a diet ("sin gluten", "alergia al marisco", "soy vegana") must hold on every meal: a dish that clashes with it makes \`tastes\` 1.
- \`reasonsTrue\`: true when every reason shown is true of its day: "Cenas rápidas, como pediste" only when that day's dinner is quick, "Con el pollo que sueles comer" only when a dish of the day has chicken and chicken is among the foods logged most, "Platos de cuchara" only when the day has a stew or a soup. A reason that names something the person never said, has a number, is about weight, body, calories or health, or is in another language than the locale's, is false. Days without a reason are fine.
- \`reason\`: one or two short sentences in English on what lowers a score or makes a reason false; empty when every score is 5 and every reason is true.`;

/** A meal of the menu as the judge reads it: the dish's name, minutes and main ingredients. */
export interface MealPlanJudgeMeal {
  mealType: MealType;
  name: string;
  /** Null for the person's own recipe. */
  prepMinutes: number | null;
  ingredients: readonly string[];
}

export interface MealPlanJudgeDay {
  date: string;
  /** The reason the preview shows, or null. */
  reason: string | null;
  /** The meals kept as the person logged or planned them. */
  kept: readonly MealType[];
  meals: readonly MealPlanJudgeMeal[];
}

export interface MealPlanJudgeInput {
  /** What the model saw: the tastes and the dishes the person may eat. */
  slice: MealPlanAiSlice;
  days: readonly MealPlanJudgeDay[];
  /** What the case writer says about the profile, if anything. */
  note: string | null;
}

export interface MealPlanJudgeResult {
  verdict: MealPlanJudgeVerdict;
  costUsd: number;
  latencyMs: number;
}

export type JudgeMealPlan = (input: MealPlanJudgeInput) => Promise<MealPlanJudgeResult>;

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const weekday = (date: string) => WEEKDAYS[new Date(`${date}T00:00:00Z`).getUTCDay()] ?? '';

export function mealPlanJudgeUserText(input: MealPlanJudgeInput): string {
  const { slice } = input;
  const dishName = new Map(slice.dishes.map((d) => [d.ref, d.name]));
  const rated = slice.ratedDishes.flatMap((r) => {
    const name = dishName.get(r.ref);
    return name ? [`${name} ${r.stars}/5`] : [];
  });
  const list = (items: readonly string[]) => (items.length ? items.join(', ') : '(none)');
  const dishes = slice.dishes.map((d) =>
    [d.name, d.mealTypes.join(', '), `${d.prepMinutes} min`, d.ingredients.join(', ')].join(' | '),
  );
  const days = input.days.map((day) => {
    const head = `- ${day.date} (${weekday(day.date)}). Reason shown: ${
      day.reason === null ? '(none)' : `"${day.reason}"`
    }`;
    const meals = day.meals.map((m) => {
      const minutes = m.prepMinutes === null ? 'own recipe' : `${m.prepMinutes} min`;
      return `  - ${m.mealType}: ${m.name} (${minutes}) · ${m.ingredients.join(', ') || '—'}`;
    });
    const kept = day.kept.length ? [`  - kept as logged or planned: ${day.kept.join(', ')}`] : [];
    return [head, ...meals, ...kept].join('\n');
  });
  return [
    `Locale: ${slice.locale}`,
    `Longest preparation per meal: ${slice.maxPrepMinutes === null ? 'any' : `${slice.maxPrepMinutes} min`}`,
    `<preference>\n${slice.preference || '(none)'}\n</preference>`,
    `Foods logged most: ${list(slice.frequentFoods)}`,
    `Dishes rated: ${list(rated)}`,
    `Dislikes: ${list(slice.dislikes)}`,
    `Own recipes: ${list(slice.ownRecipes.map((r) => r.name))}`,
    `Dishes the person may eat (name | meals | minutes | main ingredients):\n${dishes.join('\n')}`,
    `<menu>\n${days.join('\n')}\n</menu>`,
    ...(input.note ? [`Case writer's note: ${input.note}`] : []),
  ].join('\n\n');
}

/** Throws on an API error, a refusal, `max_tokens` or an invalid verdict: the eval counts it apart. */
export function createMealPlanJudge(
  createMessage: CreateMessage,
  now: () => number = Date.now,
): JudgeMealPlan {
  const settings = MEAL_PLAN_JUDGE_SETTINGS;
  const format = zodOutputFormat(MealPlanJudgeVerdictSchema);
  const system: Anthropic.TextBlockParam[] = [
    { type: 'text', text: MEAL_PLAN_JUDGE_RUBRIC, cache_control: { type: 'ephemeral' } },
  ];
  return async (input) => {
    const startedAt = now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), settings.timeoutMs);
    let message: Anthropic.Message;
    try {
      message = await createMessage(
        {
          model: settings.model,
          max_tokens: settings.maxTokens,
          output_config: { effort: settings.effort, format },
          system,
          messages: [{ role: 'user', content: mealPlanJudgeUserText(input) }],
        },
        { signal: controller.signal },
      );
    } finally {
      clearTimeout(timer);
    }
    if (message.stop_reason === 'refusal' || message.stop_reason === 'max_tokens') {
      throw new Error(`judge: ${message.stop_reason}`);
    }
    const text = message.content.find((block) => block.type === 'text')?.text ?? '';
    const verdict = MealPlanJudgeVerdictSchema.parse(JSON.parse(text));
    const u = message.usage;
    const inputTokens =
      u.input_tokens + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0);
    return {
      verdict,
      costUsd: costUsd(settings.model, inputTokens, u.output_tokens),
      latencyMs: now() - startedAt,
    };
  };
}
