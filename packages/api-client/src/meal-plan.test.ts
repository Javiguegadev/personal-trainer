import type { Food, Recipe } from '@pt/contracts';
import { describe, expect, it } from 'vitest';
import {
  mealPlanSourcesState,
  ownRecipeOf,
  recipeIdsOf,
  type MealPlanQueries,
  type SourceQuery,
} from './meal-plan';
import { mockDishList } from './mock/dishes';
import { meBody } from './test/fixtures';

const TODAY = '2026-11-11';

const ready = <T>(data: T): SourceQuery<T> => ({ data, isError: false, fetchStatus: 'idle' });
const fetching = <T>(): SourceQuery<T> => ({
  data: undefined,
  isError: false,
  fetchStatus: 'fetching',
});
const paused = <T>(): SourceQuery<T> => ({
  data: undefined,
  isError: false,
  fetchStatus: 'paused',
});
const failed = <T>(): SourceQuery<T> => ({ data: undefined, isError: true, fetchStatus: 'idle' });

const dishes = mockDishList('es');

const recipe = (id: string, name: string, ingredients: string[]): Recipe => ({
  food: { ...dishes.dishes[0]!.variants[0]!.food, id, name, origin: 'recipe', source: 'user' },
  servings: 2,
  totalQuantity: null,
  ingredients: ingredients.map((label, i) => ({
    ...dishes.dishes[0]!.variants[0]!.ingredients[0]!,
    id: `${id.slice(0, -1)}${i}`,
    label,
  })),
  stale: false,
});

const queries = (over: Partial<MealPlanQueries> = {}): MealPlanQueries => ({
  me: ready(meBody),
  dishes: ready(dishes),
  foodLog: ready([]),
  plan: ready({ mealItems: [], workouts: [] }),
  weights: ready([]),
  ownRecipes: null,
  ...over,
});

describe('mealPlanSourcesState (spec 025 AC4, AC5)', () => {
  it('is ready with every piece, from /me, the dishes, the log, the plan and the weights', () => {
    const state = mealPlanSourcesState(TODAY, queries());
    expect(state).toEqual({
      status: 'ready',
      sources: {
        today: TODAY,
        profile: meBody.profile,
        dietaryPrefs: meBody.dietaryPrefs,
        targets: meBody.targets,
        weights: [],
        dishes: dishes.dishes,
        ownRecipes: [],
        logged: [],
        planned: [],
      },
    });
  });

  it('waits while a piece loads, and says why it cannot start', () => {
    expect(mealPlanSourcesState(TODAY, queries({ dishes: fetching() })).status).toBe('loading');
    expect(mealPlanSourcesState(TODAY, queries({ plan: failed() })).status).toBe('error');
    // Never fetched and no connection: the screen says to connect once.
    expect(mealPlanSourcesState(TODAY, queries({ dishes: paused() })).status).toBe('offline');
  });

  it('serves the cached pieces while a refresh fails or waits for a connection', () => {
    const stale = { ...ready(dishes), isError: true };
    expect(mealPlanSourcesState(TODAY, queries({ dishes: stale })).status).toBe('ready');
    const waiting = { ...ready(dishes), fetchStatus: 'paused' as const };
    expect(mealPlanSourcesState(TODAY, queries({ dishes: waiting })).status).toBe('ready');
  });

  it('adds the recipes it could read, and leaves out the ones it could not (D4)', () => {
    const lentils = recipe('a1000000-0000-4000-8000-000000000001', 'Lentejas', ['lentejas']);
    const state = mealPlanSourcesState(
      TODAY,
      queries({
        ownRecipes: {
          customFoods: ready([lentils.food]),
          recipes: [ready(lentils), failed(), paused()],
        },
      }),
    );
    expect(state.status === 'ready' && state.sources.ownRecipes).toEqual([
      { food: lentils.food, ingredientNames: ['lentejas'] },
    ]);
    const loadingRecipe = mealPlanSourcesState(
      TODAY,
      queries({ ownRecipes: { customFoods: ready([lentils.food]), recipes: [fetching()] } }),
    );
    expect(loadingRecipe.status).toBe('loading');
  });

  it('reads the recipe ids among the own foods, and a recipe as an own recipe', () => {
    const own: Food = { ...dishes.dishes[1]!.variants[0]!.food, origin: 'manual' };
    const lentils = recipe('a1000000-0000-4000-8000-000000000002', 'Lentejas', ['lentejas', 'ajo']);
    expect(recipeIdsOf([own, lentils.food])).toEqual([lentils.food.id]);
    expect(recipeIdsOf(undefined)).toEqual([]);
    expect(ownRecipeOf(lentils).ingredientNames).toEqual(['lentejas', 'ajo']);
  });
});
