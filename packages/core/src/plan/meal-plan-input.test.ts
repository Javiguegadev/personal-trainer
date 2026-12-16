import type { MealPlanRequest } from '@pt/contracts';
import { describe, expect, it } from 'vitest';
import { profile } from '../assistant/test-fixtures';
import { DISHES, MONDAY, days, ownRecipe } from './dish-fixtures';
import { mealPlanProfile } from './meal-plan';
import { mealPlanExisting, mealPlanInputFrom, type MealPlanSources } from './meal-plan-input';
import { loggedItem, plannedItem, uuid } from './test-fixtures';

const request = (over: Partial<MealPlanRequest> = {}): MealPlanRequest => ({
  days: days(3),
  mealsPerDay: 4,
  maxPrepMinutes: null,
  useOwnRecipes: false,
  seed: 7,
  ...over,
});

const TARGETS = { kcal: 2200, proteinG: 150, carbsG: 240, fatG: 70 };

const sources = (over: Partial<MealPlanSources> = {}): MealPlanSources => ({
  today: MONDAY,
  profile: profile({ requestedGoal: 'maintain', goal: 'maintain' }),
  dietaryPrefs: {
    dietType: 'vegetarian',
    allergies: ['kiwi'],
    dislikes: ['setas'],
    restrictions: [],
  },
  targets: TARGETS,
  weights: [],
  dishes: DISHES,
  ownRecipes: [ownRecipe('Lentejas de la abuela', [20, 50, 10], ['lentejas', 'zanahoria'])],
  logged: [],
  planned: [],
  ...over,
});

describe('mealPlanExisting (Assumptions: a day keeps its food)', () => {
  const tuesday = days(2)[1] as string;

  it('counts the logged items and the planned items no log points at, of the plan days only', () => {
    const logged = [
      loggedItem({
        id: uuid(1),
        localDate: MONDAY,
        mealType: 'breakfast',
        plannedItemId: uuid(10),
      }),
      loggedItem({ id: uuid(2), localDate: '2026-12-01', mealType: 'lunch' }),
    ];
    const planned = [
      // Done by the breakfast log: counted once, as the log.
      plannedItem({ id: uuid(10), localDate: MONDAY, mealType: 'breakfast' }),
      plannedItem({ id: uuid(11), localDate: tuesday, mealType: 'dinner' }),
      plannedItem({ id: uuid(12), localDate: '2026-12-25', mealType: 'dinner' }),
    ];
    const existing = mealPlanExisting([MONDAY, tuesday], logged, planned);
    expect(existing.map((i) => [i.localDate, i.mealType])).toEqual([
      [MONDAY, 'breakfast'],
      [tuesday, 'dinner'],
    ]);
    expect(existing[0]?.nutrients).toEqual({
      kcal: logged[0]?.nutrients.kcal,
      proteinG: logged[0]?.nutrients.proteinG,
      carbsG: logged[0]?.nutrients.carbsG,
      fatG: logged[0]?.nutrients.fatG,
    });
  });
});

describe('mealPlanInputFrom', () => {
  it('builds the input from the cached profile, targets, dishes and food', () => {
    const start = mealPlanInputFrom(request(), sources());
    expect(start.ok).toBe(true);
    if (!start.ok) return;
    const { input } = start;
    expect(input.targets).toEqual(TARGETS);
    expect(input.profile).toEqual(
      mealPlanProfile(profile({ requestedGoal: 'maintain', goal: 'maintain' }), MONDAY),
    );
    expect(input.prefs).toEqual({
      dietType: 'vegetarian',
      allergies: ['kiwi'],
      dislikes: ['setas'],
      restrictions: [],
    });
    expect(input.dishes).toBe(DISHES);
    expect(input.existing).toEqual([]);
  });

  it('passes the own recipes only when the form asks for them (AC4)', () => {
    const without = mealPlanInputFrom(request(), sources());
    const withThem = mealPlanInputFrom(request({ useOwnRecipes: true }), sources());
    expect(without.ok && without.input.ownRecipes).toEqual([]);
    expect(withThem.ok && withThem.input.ownRecipes.length).toBe(1);
  });

  it('reads a profile without preferences as an omnivore with no allergies', () => {
    const start = mealPlanInputFrom(request(), sources({ dietaryPrefs: null }));
    expect(start.ok && start.input.prefs).toEqual({
      dietType: 'omnivore',
      allergies: [],
      dislikes: [],
      restrictions: [],
    });
  });

  it('offers no plan with ed_soft_stop or pregnancy, nor without targets (AC14, AC15)', () => {
    const flagged = (flag: 'ed_soft_stop' | 'pregnancy') =>
      mealPlanInputFrom(
        request(),
        sources({ profile: profile({ sex: 'female', safetyFlags: [flag] }) }),
      );
    expect(flagged('ed_soft_stop')).toEqual({ ok: false, reason: 'ed_soft_stop' });
    expect(flagged('pregnancy')).toEqual({ ok: false, reason: 'pregnancy' });
    expect(mealPlanInputFrom(request(), sources({ targets: null }))).toEqual({
      ok: false,
      reason: 'no_targets',
    });
    expect(mealPlanInputFrom(request(), sources({ profile: null }))).toEqual({
      ok: false,
      reason: 'no_targets',
    });
    expect(
      mealPlanInputFrom(request(), sources({ profile: profile({ jobActivity: null }) })),
    ).toEqual({ ok: false, reason: 'no_targets' });
  });
});
