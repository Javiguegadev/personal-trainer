import {
  MEAL_PLAN_AI_LIMITS,
  MEAL_PLAN_LIMITS,
  MealPlanAiResultSchema,
  MealPlanAiSliceSchema,
  type MealPlanAiOutput,
  type MealType,
} from '@pt/contracts';
import { describe, expect, it } from 'vitest';
import { DISHES, MONDAY, days, mealProfile, ownRecipe, planInput, targets } from './dish-fixtures';
import { acceptMealPlan, buildMealPlan, eligibleDishes, planFromPicks } from './meal-plan';
import {
  frequentFoodNames,
  mealPlanAiSlice,
  mealPlanFromAi,
  screenMealPlanReason,
} from './meal-plan-ai';
import { idSequence } from './test-fixtures';

const tastes = {
  locale: 'es' as const,
  preference: 'cenas rápidas entre semana',
  frequentFoods: ['Pechuga de pollo', 'Arroz blanco'],
  ratings: [] as { dishId: string; stars: number }[],
};

const dishByName = (name: string) => {
  const dish = DISHES.find((d) => d.name === name);
  if (!dish) throw new Error(name);
  return dish;
};

/** The slice's ref of a dish's variant. */
function refOf(
  slice: ReturnType<typeof mealPlanAiSlice>['slice'],
  name: string,
  variant = 'balanced',
) {
  const dish = slice.dishes.find((d) => d.name === name);
  const ref = dish?.variants.find((v) => v.variant === variant)?.ref;
  if (!ref) throw new Error(`${name} ${variant}`);
  return ref;
}

/** An answer of the model that picks, every day, the given dish for each meal. */
function answer(
  slice: ReturnType<typeof mealPlanAiSlice>['slice'],
  byMeal: Partial<Record<MealType, string>>,
  reason = 'Platos que repites a menudo',
): MealPlanAiOutput {
  return {
    days: slice.days.map((day) => ({
      date: day.date,
      reason,
      meals: day.meals.flatMap((m) => {
        const name = byMeal[m.mealType];
        return name ? [{ mealType: m.mealType, ref: refOf(slice, name) }] : [];
      }),
    })),
  };
}

const MENU = {
  breakfast: 'Tostadas con tomate y aceite',
  lunch: 'Pollo al curry con arroz',
  afternoon_snack: 'Fruta y frutos secos',
  dinner: 'Merluza con verduras y patata',
} satisfies Partial<Record<MealType, string>>;

describe('mealPlanAiSlice (spec 025 AC10: the minimal slice)', () => {
  it('lists only the dishes and variants the hard rules allow, with refs to their foods', () => {
    const input = planInput({
      prefs: { dietType: 'vegetarian', allergies: ['lactosa'], dislikes: ['garbanzos'] },
      request: { maxPrepMinutes: 30 },
    });
    const { slice, refs } = mealPlanAiSlice(input, tastes);
    expect(MealPlanAiSliceSchema.parse(slice)).toEqual(slice);
    const eligible = eligibleDishes(input).map((d) => d.dish.name);
    expect(slice.dishes.map((d) => d.name).sort()).toEqual([...eligible].sort());
    for (const dish of slice.dishes) {
      const source = dishByName(dish.name);
      expect(source.diets).toContain('vegetarian');
      expect(source.allergens).not.toContain('en:milk');
      expect(source.prepMinutes).toBeLessThanOrEqual(30);
      expect(dish.name.toLowerCase()).not.toContain('garbanzos');
      for (const variant of dish.variants) {
        const food = source.variants.find((v) => v.variant === variant.variant)?.food;
        expect(refs.get(variant.ref)).toBe(food?.id);
        expect(variant.ref.startsWith(dish.ref)).toBe(true);
      }
    }
    const all = slice.dishes.flatMap((d) => [d.ref, ...d.variants.map((v) => v.ref)]);
    expect(new Set(all).size).toBe(all.length);
  });

  it('never sends the name, email, age, weight, allergies or safety flags', () => {
    const input = planInput({
      profile: mealProfile({ flags: ['medical_condition'] }),
      prefs: { allergies: ['kiwi', 'cacahuete'] },
    });
    const { slice } = mealPlanAiSlice(input, tastes);
    const text = JSON.stringify(slice);
    expect(text).not.toMatch(/kiwi|cacahuete|medical_condition|allerg/i);
    expect(Object.keys(slice).sort()).toEqual(
      [
        'locale',
        'targets',
        'days',
        'preferredVariant',
        'maxPrepMinutes',
        'preference',
        'dislikes',
        'frequentFoods',
        'ratedDishes',
        'dishes',
        'ownRecipes',
      ].sort(),
    );
  });

  it('leaves out the variants the profile may not have (D6) and keeps the meals of the plan', () => {
    const teen = mealPlanAiSlice(
      planInput({ profile: mealProfile({ flags: ['teen_limited'] }), request: { mealsPerDay: 3 } }),
      tastes,
    ).slice;
    expect(teen.dishes.flatMap((d) => d.variants.map((v) => v.variant))).not.toContain('light');
    expect(teen.preferredVariant).toBe('balanced');
    for (const dish of teen.dishes) {
      expect(dish.mealTypes.every((m) => ['breakfast', 'lunch', 'dinner'].includes(m))).toBe(true);
    }
    expect(teen.dishes.map((d) => d.name)).not.toContain('Hummus con zanahoria');

    const medical = mealPlanAiSlice(
      planInput({ profile: mealProfile({ flags: ['medical_condition'] }) }),
      tastes,
    ).slice;
    expect(medical.dishes.flatMap((d) => d.variants.map((v) => v.variant))).not.toContain(
      'high_protein',
    );
  });

  it('gives each open meal its share of the day, and leaves out the meals already kept', () => {
    const input = planInput({
      request: { days: days(2) },
      existing: [
        {
          localDate: MONDAY,
          mealType: 'breakfast',
          nutrients: { kcal: 600, proteinG: 30, carbsG: 70, fatG: 20 },
        },
      ],
    });
    const { slice } = mealPlanAiSlice(input, tastes);
    const [monday, tuesday] = slice.days;
    expect(monday?.meals.map((m) => m.mealType)).toEqual(['lunch', 'afternoon_snack', 'dinner']);
    const left = input.targets.kcal - 600;
    const sum = monday?.meals.reduce((s, m) => s + m.kcalAim, 0) ?? 0;
    expect(Math.abs(sum - left)).toBeLessThanOrEqual(2);
    expect(tuesday?.meals.map((m) => m.mealType)).toEqual([
      'breakfast',
      'lunch',
      'afternoon_snack',
      'dinner',
    ]);
    expect(slice.targets).toEqual(input.targets);
  });

  it('carries the tastes: preference, dislikes, frequent foods and rated dishes by ref', () => {
    const curry = dishByName('Pollo al curry con arroz');
    const input = planInput({ prefs: { dislikes: ['brócoli'] } });
    const foods = Array.from({ length: 20 }, (_, i) => `Alimento ${i}`);
    const ratings = [
      { dishId: curry.id, stars: 5 },
      { dishId: '00000000-0000-4000-8000-999999999999', stars: 1 },
      ...DISHES.slice(0, 25).map((d) => ({ dishId: d.id, stars: 3 })),
    ];
    const { slice } = mealPlanAiSlice(input, {
      ...tastes,
      preference: '  cenas rápidas  ',
      frequentFoods: foods,
      ratings,
    });
    expect(slice.preference).toBe('cenas rápidas');
    expect(slice.dislikes).toEqual(['brócoli']);
    expect(slice.frequentFoods).toEqual(foods.slice(0, MEAL_PLAN_AI_LIMITS.frequentFoods));
    expect(slice.ratedDishes.length).toBeLessThanOrEqual(MEAL_PLAN_AI_LIMITS.ratedDishes);
    const curryRef = slice.dishes.find((d) => d.name === curry.name)?.ref;
    expect(slice.ratedDishes[0]).toEqual({ ref: curryRef, stars: 5 });
    const refs = new Set(slice.dishes.map((d) => d.ref));
    for (const rated of slice.ratedDishes) expect(refs.has(rated.ref)).toBe(true);
  });

  it('offers the own recipes only when the form asks for them, checked by name', () => {
    const recipes = [
      ownRecipe('Lentejas de mi abuela', [30, 80, 15], ['Lentejas', 'Chorizo']),
      ownRecipe('Batido de kiwi', [10, 40, 5], ['Kiwi', 'Leche']),
    ];
    const off = mealPlanAiSlice(planInput({ ownRecipes: recipes }), tastes).slice;
    expect(off.ownRecipes).toEqual([]);
    const on = mealPlanAiSlice(
      planInput({
        ownRecipes: recipes,
        request: { useOwnRecipes: true },
        prefs: { allergies: ['kiwi'] },
      }),
      tastes,
    );
    expect(on.slice.ownRecipes.map((r) => r.name)).toEqual(['Lentejas de mi abuela']);
    expect(on.refs.get('r1')).toBe(recipes[0]?.food.id);
  });
});

describe('mealPlanFromAi (AC11: the AI chooses, core computes)', () => {
  const input = planInput({ request: { days: days(3) } });
  const { slice, refs } = mealPlanAiSlice(input, tastes);

  it('keeps valid picks, scales every portion and gives the result of the job', () => {
    const output = answer(slice, MENU);
    const result = mealPlanFromAi(input, output, refs);
    expect(MealPlanAiResultSchema.parse(result)).toEqual(result);
    expect(result.request).toEqual(input.request);
    expect(result.replaced).toBe(0);
    for (const day of result.plan.days) {
      expect(day.slots.map((s) => s.mealType)).toEqual([
        'breakfast',
        'lunch',
        'afternoon_snack',
        'dinner',
      ]);
      for (const slot of day.slots) {
        expect(DISHES.find((d) => d.id === slot.dishId)?.name).toBe(
          MENU[slot.mealType as keyof typeof MENU],
        );
        expect(slot.servings).toBeGreaterThanOrEqual(MEAL_PLAN_LIMITS.servingsMin);
        expect(slot.servings).toBeLessThanOrEqual(MEAL_PLAN_LIMITS.servingsMax);
        expect((slot.servings / MEAL_PLAN_LIMITS.servingsStep) % 1).toBe(0);
      }
    }
    expect(result.reasons.map((r) => r.localDate)).toEqual(input.request.days);
  });

  it('replaces an unknown ref, a dish of another meal and a missing meal with the free plan', () => {
    const output = answer(slice, MENU);
    const [first, second, third] = output.days;
    if (!first || !second || !third) throw new Error('days');
    first.meals = first.meals.map((m) => (m.mealType === 'lunch' ? { ...m, ref: 'd999b' } : m));
    second.meals = second.meals.map((m) =>
      m.mealType === 'dinner' ? { ...m, ref: refOf(slice, MENU.breakfast) } : m,
    );
    third.meals = third.meals.filter((m) => m.mealType !== 'afternoon_snack');
    const result = mealPlanFromAi(input, output, refs);
    expect(result.replaced).toBe(3);
    const free = buildMealPlan(input);
    const slotOf = (plan: typeof free, date: string, meal: MealType) =>
      plan.days.find((d) => d.localDate === date)?.slots.find((s) => s.mealType === meal)?.dishId;
    expect(slotOf(result.plan, first.date, 'lunch')).toBe(slotOf(free, first.date, 'lunch'));
    expect(slotOf(result.plan, second.date, 'dinner')).not.toBe(dishByName(MENU.breakfast).id);
    expect(slotOf(result.plan, third.date, 'afternoon_snack')).toBeDefined();
  });

  it('never keeps a pick that breaks a hard rule, whatever the model sends', () => {
    const allergic = planInput({ prefs: { allergies: ['gluten'], dislikes: ['merluza'] } });
    const milkFree = mealPlanAiSlice(allergic, tastes);
    const toast = dishByName('Tostadas con tomate y aceite');
    const hake = dishByName('Merluza con verduras y patata');
    expect(toast.allergens).toContain('en:gluten');
    const picks = allergic.request.days.flatMap((localDate) => [
      { localDate, mealType: 'breakfast' as const, foodId: toast.variants[0]?.food.id ?? '' },
      { localDate, mealType: 'dinner' as const, foodId: hake.variants[0]?.food.id ?? '' },
    ]);
    const { plan, replaced } = planFromPicks(allergic, picks);
    expect(replaced).toBeGreaterThanOrEqual(picks.length);
    const used = plan.days.flatMap((d) => d.slots.map((s) => s.dishId));
    expect(used).not.toContain(toast.id);
    expect(used).not.toContain(hake.id);
    expect(milkFree.slice.dishes.map((d) => d.name)).not.toContain(toast.name);
  });

  it('never a dish twice on one day: the second one is replaced', () => {
    const output = answer(slice, { ...MENU, dinner: MENU.lunch });
    const result = mealPlanFromAi(input, output, refs);
    expect(result.replaced).toBe(3);
    for (const day of result.plan.days) {
      const ids = day.slots.map((s) => s.dishId);
      expect(new Set(ids).size).toBe(ids.length);
    }
  });

  it('keeps the meals already logged or planned, and ignores days and meals not asked', () => {
    const kept = planInput({
      request: { days: days(2) },
      existing: [
        {
          localDate: MONDAY,
          mealType: 'lunch',
          nutrients: { kcal: 800, proteinG: 40, carbsG: 90, fatG: 25 },
        },
      ],
    });
    const k = mealPlanAiSlice(kept, tastes);
    const output = answer(k.slice, MENU);
    output.days[0]?.meals.push({ mealType: 'lunch', ref: refOf(k.slice, MENU.lunch) });
    output.days.push({ date: '2027-01-01', reason: 'Otro día', meals: [] });
    const result = mealPlanFromAi(kept, output, k.refs);
    const monday = result.plan.days.find((d) => d.localDate === MONDAY);
    expect(monday?.keptMealTypes).toEqual(['lunch']);
    expect(monday?.slots.map((s) => s.mealType)).not.toContain('lunch');
    expect(monday?.totals.kcal).toBeGreaterThanOrEqual(800);
    expect(result.plan.days.map((d) => d.localDate)).toEqual(days(2));
    expect(result.reasons.map((r) => r.localDate)).toEqual(days(2));
  });

  it('switches a dish to another of its variants when that brings the day within (Assumptions)', () => {
    const gain = planInput({
      targets: targets(150, 480, 95),
      profile: mealProfile({ appliedGoal: 'gain' }),
      request: { days: [MONDAY] },
    });
    const g = mealPlanAiSlice(gain, tastes);
    const output: MealPlanAiOutput = {
      days: [
        {
          date: MONDAY,
          reason: 'Platos con más energía',
          meals:
            g.slice.days[0]?.meals.map((m) => {
              const name = MENU[m.mealType as keyof typeof MENU];
              const dish = g.slice.dishes.find((d) => d.name === name);
              const light = dish?.variants.find((v) => v.variant === 'light') ?? dish?.variants[0];
              return { mealType: m.mealType, ref: light?.ref ?? '' };
            }) ?? [],
        },
      ],
    };
    const result = mealPlanFromAi(gain, output, g.refs);
    const day = result.plan.days[0];
    expect(result.replaced).toBe(0);
    expect(day?.slots.map((s) => DISHES.find((d) => d.id === s.dishId)?.name)).toEqual(
      Object.values(MENU),
    );
    expect(day?.slots.some((s) => s.variant !== 'light')).toBe(true);
    expect(day?.misses).toEqual([]);
  });

  it('keeps every day at or above the calorie floor and the fat minimum when it can (AC16)', () => {
    const lose = planInput({
      targets: targets(130, 170, 55),
      profile: mealProfile({ appliedGoal: 'lose', floorKcal: 1600, fatMinG: 50 }),
    });
    const l = mealPlanAiSlice(lose, tastes);
    const result = mealPlanFromAi(lose, answer(l.slice, MENU), l.refs);
    for (const day of result.plan.days) {
      if (day.misses.length > 0) continue;
      expect(day.totals.kcal).toBeGreaterThanOrEqual(
        Math.floor(Math.max(lose.targets.kcal * 0.95, 1600)),
      );
      expect(day.totals.fatG).toBeGreaterThanOrEqual(50);
    }
  });

  it('gives the same plan for the same input and answer', () => {
    const output = answer(slice, MENU);
    expect(mealPlanFromAi(input, output, refs)).toEqual(mealPlanFromAi(input, output, refs));
  });

  it('gives no plan with ed_soft_stop or pregnancy (AC14, AC15)', () => {
    for (const flag of ['ed_soft_stop', 'pregnancy'] as const) {
      const flagged = planInput({ profile: mealProfile({ flags: [flag] }) });
      const result = mealPlanFromAi(flagged, answer(slice, MENU), refs);
      expect(result.plan.days).toEqual([]);
    }
  });
});

describe('screenMealPlanReason (AC10, AC16)', () => {
  it('keeps a short reason, tidied', () => {
    expect(screenMealPlanReason('  Platos que repites   a menudo ')).toBe(
      'Platos que repites a menudo',
    );
  });

  it('drops numbers, weight-loss promises and empty text', () => {
    for (const text of [
      'Unas 1800 kcal para hoy',
      'Te ayuda a adelgazar',
      'Para perder peso más rápido',
      'Quema grasa con cenas ligeras',
      'Helps you lose weight',
      'Burn fat with light dinners',
      '   ',
    ]) {
      expect(screenMealPlanReason(text)).toBeNull();
    }
  });

  it('cuts a long reason at a word', () => {
    const long = 'Cenas rápidas y platos de cuchara que sueles registrar '.repeat(5);
    const cut = screenMealPlanReason(long);
    expect(cut?.length).toBeLessThanOrEqual(MEAL_PLAN_AI_LIMITS.reasonMax);
    expect(long.startsWith(cut ?? 'x')).toBe(true);
    expect(cut?.endsWith(' ')).toBe(false);
  });
});

describe('accepting an AI plan (spec 028 AC14)', () => {
  it('writes a container of origin ai with its job, and its items say so', () => {
    const input = planInput({ request: { days: days(2) } });
    const { slice, refs } = mealPlanAiSlice(input, tastes);
    const { plan } = mealPlanFromAi(input, answer(slice, MENU), refs);
    const job = '00000000-0000-4000-8000-000000000777';
    const result = acceptMealPlan(plan, input, idSequence(), '2026-12-14T09:00:00.000Z', job);
    expect(result.container).toMatchObject({ origin: 'ai', aiJobId: job });
    expect(result.items.length).toBe(8);
    for (const item of result.items) {
      expect(item).toMatchObject({ origin: 'ai', containerId: result.container.id });
    }
    const free = acceptMealPlan(plan, input, idSequence(), '2026-12-14T09:00:00.000Z');
    expect(free.container).toMatchObject({ origin: 'menu', aiJobId: null });
  });
});

describe('frequentFoodNames (AC10: the foods the user logs most)', () => {
  const item = (foodId: string | null, label: string, localDate = '2026-12-10') => ({
    foodId,
    label,
    localDate,
  });

  it('counts by food, most logged first, ties by the most recent, without quick adds', () => {
    const names = frequentFoodNames([
      item('a', 'Arroz'),
      item('b', 'Pollo', '2026-12-11'),
      item('a', 'Arroz blanco', '2026-12-12'),
      item(null, 'Comida rápida'),
      item(null, 'Comida rápida'),
      item(null, 'Comida rápida'),
      item('c', 'Yogur', '2026-12-12'),
    ]);
    expect(names).toEqual(['Arroz blanco', 'Yogur', 'Pollo']);
  });

  it('keeps at most the limit', () => {
    const items = Array.from({ length: 30 }, (_, i) => item(`f${i}`, `Alimento ${i}`));
    expect(frequentFoodNames(items)).toHaveLength(MEAL_PLAN_AI_LIMITS.frequentFoods);
  });
});
