import {
  AssistantContextSchema,
  type Nutrients,
  type SafetyFlag,
  type UserStats,
} from '@pt/contracts';
import type { CoachExercise, CoachFood } from '@pt/core';
import { describe, expect, it } from 'vitest';
import { INPUT } from '../prompts/coach/test-fixtures';
import { COACH_TOOLS, COACH_TOOL_STEPS, createCoachToolbox, type CoachSources } from './coach';

const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
const nutrients: Nutrients = { kcal: 116, proteinG: 9.02, carbsG: 16.1, fatG: 0.7, fiberG: null };
const food = (n: number, name: string): CoachFood => ({
  id: id(n),
  name,
  unit: 'g',
  per100: nutrients,
  serving: { label: '1 plato', quantity: 250, nutrients: { ...nutrients, proteinG: 22.55 } },
});
const exercise = (n: number, name: string): CoachExercise => ({
  id: id(n),
  name,
  primaryMuscles: ['chest'],
  secondaryMuscles: [],
  equipment: ['dumbbell'],
});
const SLEEP: UserStats = { topic: 'sleep', status: 'not_enough', weeks: [], comparison: null };

const sources = (over: Partial<CoachSources> = {}): CoachSources => ({
  context: INPUT.context,
  flags: [],
  stats: async () => SLEEP,
  foods: async () => ({
    status: 'ok',
    unchecked: false,
    foods: [food(1, 'Lentejas cocidas'), food(2, 'Tofu')],
  }),
  exercises: async () => ({ status: 'ok', exercises: [exercise(3, 'Press inclinado')] }),
  ...over,
});

describe('the coach tools (spec 033 AC10)', () => {
  it('takes nothing about the person in any input', () => {
    const fields = COACH_TOOLS.flatMap((tool) =>
      Object.keys((tool.input_schema as { properties: Record<string, unknown> }).properties),
    );
    expect(fields.join()).not.toMatch(/user|flag|allerg|diet|injur|equipment/i);
    expect(Object.keys(COACH_TOOL_STEPS).sort()).toEqual(COACH_TOOLS.map((t) => t.name).sort());
  });

  it('keeps what each call returned, with one ref per option', async () => {
    const box = createCoachToolbox(
      sources({
        foods: async ({ query }) => ({
          status: 'ok',
          unchecked: false,
          foods: query === 'tofu' ? [food(2, 'Tofu'), food(4, 'Tempeh')] : [food(2, 'Tofu')],
        }),
      }),
    );
    await box.run('search_foods', { nutrient: 'protein', query: null });
    const rows = await box.run('search_foods', { query: 'tofu' });
    expect(rows).toContain('f1 | Tofu | ');
    expect(rows).toContain('f2 | Tempeh | ');
    await box.run('search_exercises', { muscle: 'chest' });
    await box.run('get_user_stats', { topic: 'sleep' });
    await box.run('get_guideline', { ids: ['g-volume-01'] });
    expect([...box.reads.foods.keys()]).toEqual(['f1', 'f2']);
    expect([...box.reads.exercises.keys()]).toEqual(['e1']);
    expect(box.reads.stats).toEqual([SLEEP]);
    expect([...box.reads.passageIds]).toEqual(['g-volume-01']);
  });

  it('writes the values as the sentence check accepts them', async () => {
    const rows = await createCoachToolbox(sources()).run('search_foods', { nutrient: 'protein' });
    expect(rows).toContain('per 100 g: 116 kcal, protein 9 g, carbohydrates 16.1 g, fat 0.7 g |');
    expect(rows).toContain('1 plato (250 g): 116 kcal, protein 23 g');
  });

  it('answers an invalid input and an unknown tool with an error text', async () => {
    const box = createCoachToolbox(sources());
    for (const [name, input] of [
      ['get_user_stats', { topic: 'exercise' }],
      ['get_user_stats', { topic: 'food', weeks: 40 }],
      ['search_foods', {}],
      ['search_exercises', { muscle: 'neck' }],
      ['get_guideline', { query: 'a' }],
      ['delete_log', {}],
    ] as const) {
      expect(await box.run(name, input)).toMatch(/^Error: /);
    }
    expect(box.reads.stats).toEqual([]);
  });

  it('says when nothing may be offered, and when a food was checked by name only', async () => {
    const none = createCoachToolbox(
      sources({
        foods: async () => ({ status: 'not_available', unchecked: false, foods: [] }),
        exercises: async () => ({ status: 'not_available', exercises: [] }),
      }),
    );
    expect(await none.run('search_foods', { query: 'pan' })).toMatch(/^Not available/);
    expect(await none.run('search_exercises', { query: 'press' })).toMatch(/^Not available/);
    const byName = createCoachToolbox(
      sources({
        foods: async () => ({ status: 'ok', unchecked: true, foods: [food(1, 'Lentejas')] }),
      }),
    );
    expect(await byName.run('search_foods', { query: 'lentejas' })).toContain('by name only');
  });

  it('withholds the passages the person may not get, and never records them (AC13)', async () => {
    const minor = (flags: SafetyFlag[]) =>
      createCoachToolbox(
        sources({
          flags,
          context: AssistantContextSchema.parse({
            ...INPUT.context,
            profile: { ...INPUT.context.profile, ageYears: 16, limits: ['minor'] },
          }),
        }),
      );
    const box = minor(['teen_limited']);
    expect(await box.run('get_guideline', { topic: 'supplements' })).toContain('No passage found');
    const byId = await box.run('get_guideline', { ids: ['g-volume-04', 'g-sleep-01'] });
    expect(byId).toContain('Not available: g-volume-04, g-sleep-01');
    expect(box.reads.passageIds.size).toBe(0);
  });
});
