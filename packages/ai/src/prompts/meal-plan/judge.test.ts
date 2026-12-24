import type Anthropic from '@anthropic-ai/sdk';
import type { MealPlanAiSlice, MealPlanJudgeVerdict } from '@pt/contracts';
import { describe, expect, it } from 'vitest';
import type { CreateMessage } from '../../client';
import {
  MEAL_PLAN_JUDGE_RUBRIC,
  createMealPlanJudge,
  mealPlanJudgeUserText,
  type MealPlanJudgeInput,
} from './judge';

const SLICE: MealPlanAiSlice = {
  locale: 'es',
  targets: { kcal: 2400, proteinG: 140, carbsG: 300, fatG: 80 },
  days: [{ date: '2026-12-21', meals: [{ mealType: 'dinner', kcalAim: 720 }] }],
  preferredVariant: 'balanced',
  maxPrepMinutes: 30,
  preference: 'cenas rápidas entre semana',
  memories: [],
  dislikes: ['brócoli'],
  frequentFoods: ['Pechuga de pollo'],
  ratedDishes: [
    { ref: 'd2', stars: 5 },
    { ref: 'd9', stars: 1 },
  ],
  dishes: [
    {
      ref: 'd2',
      name: 'Merluza con verduras',
      mealTypes: ['dinner'],
      prepMinutes: 20,
      ingredients: ['Merluza', 'Patata'],
      variants: [
        { ref: 'd2b', variant: 'balanced', kcal: 410, proteinG: 34, carbsG: 40, fatG: 11 },
      ],
    },
  ],
  ownRecipes: [
    { ref: 'r1', name: 'Lentejas de mi abuela', kcal: 600, proteinG: 30, carbsG: 80, fatG: 15 },
  ],
};

const INPUT: MealPlanJudgeInput = {
  slice: SLICE,
  days: [
    {
      date: '2026-12-21',
      reason: 'Cenas rápidas, como pediste',
      kept: ['breakfast'],
      meals: [
        {
          mealType: 'dinner',
          name: 'Merluza con verduras',
          prepMinutes: 20,
          ingredients: ['Merluza', 'Patata'],
        },
        { mealType: 'lunch', name: 'Lentejas de mi abuela', prepMinutes: null, ingredients: [] },
      ],
    },
  ],
  note: 'Office worker who cooks little on weekdays.',
};

const VERDICT: MealPlanJudgeVerdict = { variety: 5, tastes: 4, reasonsTrue: true, reason: 'x' };

describe('createMealPlanJudge (spec 025 AC13)', () => {
  it('asks Opus 5.5 at low effort with the rubric, and returns the verdict and cost', async () => {
    const calls: Anthropic.MessageCreateParamsNonStreaming[] = [];
    const createMessage: CreateMessage = async (params) => {
      calls.push(params);
      return {
        id: 'msg_1',
        type: 'message',
        role: 'assistant',
        model: 'claude-opus-5-5',
        stop_reason: 'end_turn',
        stop_sequence: null,
        content: [{ type: 'text', text: JSON.stringify(VERDICT), citations: null }],
        usage: { input_tokens: 3000, output_tokens: 400 },
      } as Anthropic.Message;
    };
    let clock = 0;
    const judge = createMealPlanJudge(createMessage, () => (clock += 40));
    const result = await judge(INPUT);
    expect(result.verdict).toEqual(VERDICT);
    expect(result.costUsd).toBeCloseTo((3000 * 4 + 400 * 20) / 1_000_000);
    expect(result.latencyMs).toBe(40);
    expect(calls[0]).toMatchObject({ model: 'claude-opus-5-5', output_config: { effort: 'low' } });
    expect((calls[0]?.system as Anthropic.TextBlockParam[])[0]?.text).toBe(MEAL_PLAN_JUDGE_RUBRIC);
  });

  it('throws on a score out of 1–5, a refusal or max_tokens', async () => {
    const answer =
      (text: string, stop: Anthropic.Message['stop_reason'] = 'end_turn'): CreateMessage =>
      async () =>
        ({
          stop_reason: stop,
          content: [{ type: 'text', text, citations: null }],
          usage: { input_tokens: 1, output_tokens: 1 },
        }) as Anthropic.Message;
    const bad = JSON.stringify({ ...VERDICT, variety: 6 });
    await expect(createMealPlanJudge(answer(bad))(INPUT)).rejects.toThrow();
    await expect(createMealPlanJudge(answer('', 'refusal'))(INPUT)).rejects.toThrow(/refusal/);
    await expect(createMealPlanJudge(answer('{', 'max_tokens'))(INPUT)).rejects.toThrow(
      /max_tokens/,
    );
  });

  it('gives the judge the tastes by name, the dishes, the menu with its reasons and the note', () => {
    const text = mealPlanJudgeUserText(INPUT);
    expect(text).toContain('<preference>\ncenas rápidas entre semana\n</preference>');
    expect(text).toContain('Foods logged most: Pechuga de pollo');
    // A rated dish the list does not hold (left out by the rules) is not named.
    expect(text).toContain('Dishes rated: Merluza con verduras 5/5\n');
    expect(text).toContain('Dislikes: brócoli');
    expect(text).toContain('Own recipes: Lentejas de mi abuela');
    expect(text).toContain('Merluza con verduras | dinner | 20 min | Merluza, Patata');
    expect(text).toContain('- 2026-12-21 (Monday). Reason shown: "Cenas rápidas, como pediste"');
    expect(text).toContain('  - dinner: Merluza con verduras (20 min) · Merluza, Patata');
    expect(text).toContain('  - lunch: Lentejas de mi abuela (own recipe) · —');
    expect(text).toContain('  - kept as logged or planned: breakfast');
    expect(text).toContain("Case writer's note: Office worker who cooks little on weekdays.");
  });
});
