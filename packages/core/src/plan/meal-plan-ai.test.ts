import {
  MEAL_PLAN_AI_LIMITS,
  MEAL_PLAN_LIMITS,
  MealPlanAiResultSchema,
  MealPlanAiSliceSchema,
  type MealPlanAiOutput,
  type MealPlanAiSlice,
  type MealType,
  type SafetyFlag,
} from '@pt/contracts';
import { describe, expect, it } from 'vitest';
import { DISHES, MONDAY, days, mealProfile, ownRecipe, planInput, targets } from './dish-fixtures';
import {
  acceptMealPlan,
  buildMealPlan,
  eligibleDishes,
  planFromPicks,
  type MealPlanInput,
  type MealPlanPick,
} from './meal-plan';
import {
  frequentFoodNames,
  mealPlanAiSlice,
  mealPlanFromAi,
  screenMealPlanReason,
  type MealPlanAiPreferenceRead,
  type MealPlanAiRefs,
} from './meal-plan-ai';
import { idSequence } from './test-fixtures';

const tastes = {
  locale: 'es' as const,
  preference: 'cenas rápidas entre semana',
  frequentFoods: ['Pechuga de pollo', 'Arroz blanco'],
  ratings: [] as { dishId: string; stars: number }[],
};

const NO_RULES: MealPlanAiPreferenceRead = {
  rules: { allergies: [], dietType: null },
  restrictionAsked: false,
};

const dishByName = (name: string) => {
  const dish = DISHES.find((d) => d.name === name);
  if (!dish) throw new Error(name);
  return dish;
};

/** The slice and refs of an input whose menus are offered. */
function sliceOf(input: MealPlanInput, t = tastes) {
  const result = mealPlanAiSlice(input, t);
  if (!result) throw new Error('menus not offered');
  return result;
}

/** The job's result of an answer, which must be valid. */
function fromAi(
  input: MealPlanInput,
  output: MealPlanAiOutput,
  refs: MealPlanAiRefs,
  preference = NO_RULES,
) {
  const result = mealPlanFromAi(input, output, refs, preference);
  if (!result) throw new Error('invalid output');
  return result;
}

/** The slice's ref of a dish's variant. */
function refOf(slice: MealPlanAiSlice, name: string, variant = 'balanced') {
  const dish = slice.dishes.find((d) => d.name === name);
  const ref = dish?.variants.find((v) => v.variant === variant)?.ref;
  if (!ref) throw new Error(`${name} ${variant}`);
  return ref;
}

/** An answer of the model that picks, every day, the given dish for each meal. */
function answer(
  slice: MealPlanAiSlice,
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

/** The day's totals checked against the floors no plan may break (AC16, D6, D13). */
function expectFloors(input: MealPlanInput, plan: ReturnType<typeof buildMealPlan>) {
  const { kcal, proteinG } = input.targets;
  const noDeficit = input.profile.flags.some((f) =>
    (['teen_limited', 'low_bmi', 'low_target_bmi'] as SafetyFlag[]).includes(f),
  );
  const kcalFloor = Math.max(kcal * (noDeficit ? 1 : 0.95), input.profile.floorKcal);
  const fatFloor = Math.max(input.targets.fatG * 0.8, input.profile.fatMinG);
  for (const day of plan.days) {
    expect(day.totals.kcal).toBeGreaterThanOrEqual(Math.floor(kcalFloor) - 1);
    expect(day.totals.fatG).toBeGreaterThanOrEqual(Math.floor(fatFloor) - 1);
    if (input.profile.flags.includes('medical_condition')) {
      expect(day.totals.proteinG).toBeLessThanOrEqual(Math.ceil(proteinG * 1.1) + 1);
    }
    for (const miss of day.misses) {
      if (miss.nutrient === 'kcal' || miss.nutrient === 'fat') expect(miss.by).toBeGreaterThan(0);
    }
  }
}

describe('mealPlanAiSlice (spec 025 AC10: the minimal slice)', () => {
  it('lists only the dishes and variants the hard rules allow, with refs to their foods', () => {
    const input = planInput({
      prefs: { dietType: 'vegetarian', allergies: ['lactosa'], dislikes: ['garbanzos'] },
      request: { maxPrepMinutes: 30 },
    });
    const { slice, refs } = sliceOf(input);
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

  it('carries only the food and schedule memories (spec 032 AC14)', () => {
    const memories = [
      { category: 'food' as const, text: 'Le gusta el picante' },
      { category: 'training' as const, text: 'Prefiere mancuernas' },
      { category: 'schedule' as const, text: 'Cena con sus hijos' },
    ];
    const slice = mealPlanAiSlice(planInput(), { ...tastes, memories })?.slice;
    expect(slice?.memories).toEqual([memories[0], memories[2]]);
  });

  it('never sends the name, email, age, weight, allergies or safety flags', () => {
    const input = planInput({
      profile: mealProfile({ flags: ['medical_condition'] }),
      prefs: { allergies: ['kiwi', 'cacahuete'] },
    });
    const { slice } = sliceOf(input);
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
        'memories',
        'dislikes',
        'frequentFoods',
        'ratedDishes',
        'dishes',
        'ownRecipes',
      ].sort(),
    );
  });

  it('is null with ed_soft_stop or pregnancy: nothing leaves for the model (D14)', () => {
    for (const flag of ['ed_soft_stop', 'pregnancy'] as const) {
      expect(mealPlanAiSlice(planInput({ profile: mealProfile({ flags: [flag] }) }), tastes)).toBe(
        null,
      );
    }
  });

  it('leaves out the variants the profile may not have (D6) and keeps the meals of the plan', () => {
    const teen = sliceOf(
      planInput({ profile: mealProfile({ flags: ['teen_limited'] }), request: { mealsPerDay: 3 } }),
    ).slice;
    expect(teen.dishes.flatMap((d) => d.variants.map((v) => v.variant))).not.toContain('light');
    expect(teen.preferredVariant).toBe('balanced');
    for (const dish of teen.dishes) {
      expect(dish.mealTypes.every((m) => ['breakfast', 'lunch', 'dinner'].includes(m))).toBe(true);
    }
    expect(teen.dishes.map((d) => d.name)).not.toContain('Hummus con zanahoria');

    const medical = sliceOf(
      planInput({ profile: mealProfile({ flags: ['medical_condition'] }) }),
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
    const { slice } = sliceOf(input);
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
    const input = planInput({ prefs: { dislikes: ['brócoli', 'lactosa, me sienta mal'] } });
    const foods = Array.from({ length: 20 }, (_, i) => `Alimento ${i}`);
    const ratings = [
      { dishId: curry.id, stars: 5 },
      { dishId: '00000000-0000-4000-8000-999999999999', stars: 1 },
      ...DISHES.slice(0, 25).map((d) => ({ dishId: d.id, stars: 3 })),
    ];
    const { slice } = sliceOf(input, {
      ...tastes,
      preference: '  cenas rápidas  ',
      frequentFoods: foods,
      ratings,
    });
    expect(slice.preference).toBe('cenas rápidas');
    // A dislike that names an allergen is health data, and already a rule (D39).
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
    const off = sliceOf(planInput({ ownRecipes: recipes })).slice;
    expect(off.ownRecipes).toEqual([]);
    const on = sliceOf(
      planInput({
        ownRecipes: recipes,
        request: { useOwnRecipes: true },
        prefs: { allergies: ['kiwi'] },
      }),
    );
    expect(on.slice.ownRecipes.map((r) => r.name)).toEqual(['Lentejas de mi abuela']);
    expect(on.refs.get('r1')).toBe(recipes[0]?.food.id);
  });

  it('leaves out the own recipes of a disliked group (D50)', () => {
    const recipes = [
      ownRecipe('Merluza en salsa verde', [30, 10, 12], ['Merluza', 'Perejil']),
      ownRecipe('Lentejas de mi abuela', [30, 80, 15], ['Lentejas', 'Zanahoria']),
      ownRecipe('Arroz con verduras', [8, 70, 10], ['Arroz', 'Calabacín']),
    ];
    const ownNames = (dislikes: string[]) =>
      sliceOf(
        planInput({ ownRecipes: recipes, request: { useOwnRecipes: true }, prefs: { dislikes } }),
      ).slice.ownRecipes.map((r) => r.name);
    expect(ownNames(['pescado'])).toEqual(['Lentejas de mi abuela', 'Arroz con verduras']);
    expect(ownNames(['legumbres'])).toEqual(['Merluza en salsa verde', 'Arroz con verduras']);
  });

  it('never offers an own recipe with alcohol, for anyone (D34)', () => {
    const marked = ownRecipe('Ponche de la casa', [2, 30, 0], ['Zumo', 'Canela']);
    const recipes = [
      ownRecipe('Sangría casera', [1, 40, 0], ['Vino tinto', 'Melocotón']),
      ownRecipe('Pollo a la cerveza', [40, 20, 15], ['Pollo', 'Cerveza']),
      ownRecipe('Ensalada con vinagre de vino', [5, 10, 12], ['Lechuga', 'Vinagre de vino']),
      { ...marked, containsAlcohol: true },
    ];
    const { slice } = sliceOf(planInput({ ownRecipes: recipes, request: { useOwnRecipes: true } }));
    expect(slice.ownRecipes.map((r) => r.name)).toEqual(['Ensalada con vinagre de vino']);
  });
});

describe('mealPlanFromAi (AC11: the AI chooses, core computes)', () => {
  const input = planInput({ request: { days: days(2) } });
  const { slice, refs } = sliceOf(input);

  it('keeps valid picks, scales every portion and gives the result of the job', () => {
    const output = answer(slice, MENU);
    const result = fromAi(input, output, refs, {
      rules: { allergies: ['gluten'], dietType: null },
      restrictionAsked: true,
    });
    expect(MealPlanAiResultSchema.parse(result)).toEqual(result);
    expect(result.request).toEqual(input.request);
    expect(result.replaced).toBe(0);
    expect(result.preferenceRules).toEqual({ allergies: ['gluten'], dietType: null });
    expect(result.restrictionAsked).toBe(true);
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
    const [first, second] = output.days;
    if (!first || !second) throw new Error('days');
    first.meals = first.meals
      .map((m) => (m.mealType === 'lunch' ? { ...m, ref: 'd999b' } : m))
      .filter((m) => m.mealType !== 'afternoon_snack');
    second.meals = second.meals.map((m) =>
      m.mealType === 'dinner' ? { ...m, ref: refOf(slice, MENU.breakfast) } : m,
    );
    const result = fromAi(input, output, refs);
    expect(result.replaced).toBe(3);
    const free = buildMealPlan(input);
    const slotOf = (plan: typeof free, date: string, meal: MealType) =>
      plan.days.find((d) => d.localDate === date)?.slots.find((s) => s.mealType === meal)?.dishId;
    expect(slotOf(result.plan, first.date, 'lunch')).toBe(slotOf(free, first.date, 'lunch'));
    expect(slotOf(result.plan, first.date, 'afternoon_snack')).toBeDefined();
    expect(slotOf(result.plan, second.date, 'dinner')).not.toBe(dishByName(MENU.breakfast).id);
    // A changed day's reason may speak of the dish that left: it is dropped (D38).
    expect(result.reasons).toEqual([]);
  });

  it('is an invalid answer when more than half the open meals had no usable pick (D38)', () => {
    const output = answer(slice, { breakfast: MENU.breakfast, lunch: MENU.lunch });
    output.days[0]!.meals = output.days[0]!.meals.map((m) => ({ ...m, ref: 'x1' }));
    expect(mealPlanFromAi(input, output, refs, NO_RULES)).toBeNull();
    const half = answer(slice, { breakfast: MENU.breakfast, lunch: MENU.lunch });
    expect(mealPlanFromAi(input, half, refs, NO_RULES)).not.toBeNull();
  });

  it('never keeps a pick that breaks a hard rule, whatever the model sends', () => {
    const allergic = planInput({ prefs: { allergies: ['gluten'], dislikes: ['merluza'] } });
    const glutenFree = sliceOf(allergic);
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
    expect(glutenFree.slice.dishes.map((d) => d.name)).not.toContain(toast.name);
  });

  it('never a dish twice on one day: the second one is replaced', () => {
    const output = answer(slice, { ...MENU, dinner: MENU.lunch });
    const result = fromAi(input, output, refs);
    expect(result.replaced).toBe(2);
    for (const day of result.plan.days) {
      const ids = day.slots.map((s) => s.dishId);
      expect(new Set(ids).size).toBe(ids.length);
    }
  });

  it('keeps the free plan’s repeats per plan: a main dish twice, a breakfast four times (D35)', () => {
    const week = planInput({ request: { days: days(7) } });
    const w = sliceOf(week);
    const result = fromAi(week, answer(w.slice, MENU), w.refs);
    const count = (name: string) =>
      result.plan.days.flatMap((d) => d.slots).filter((s) => s.dishId === dishByName(name).id)
        .length;
    expect(count(MENU.lunch)).toBeLessThanOrEqual(MEAL_PLAN_LIMITS.dishMaxPerPlan);
    expect(count(MENU.dinner)).toBeLessThanOrEqual(MEAL_PLAN_LIMITS.dishMaxPerPlan);
    expect(count(MENU.breakfast)).toBeLessThanOrEqual(MEAL_PLAN_LIMITS.repeatableMaxPerPlan);
    expect(count(MENU.breakfast)).toBeGreaterThanOrEqual(3);
    expect(result.replaced).toBeGreaterThanOrEqual(7 * 2 - 4);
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
    const k = sliceOf(kept);
    const output = answer(k.slice, MENU);
    output.days[0]?.meals.push({ mealType: 'lunch', ref: refOf(k.slice, MENU.lunch) });
    output.days.push({ date: '2027-01-01', reason: 'Otro día', meals: [] });
    const result = fromAi(kept, output, k.refs);
    const monday = result.plan.days.find((d) => d.localDate === MONDAY);
    expect(monday?.keptMealTypes).toEqual(['lunch']);
    expect(monday?.slots.map((s) => s.mealType)).not.toContain('lunch');
    expect(monday?.totals.kcal).toBeGreaterThanOrEqual(800);
    expect(result.plan.days.map((d) => d.localDate)).toEqual(days(2));
  });

  it('switches a dish to another of its variants when that brings the day within (Assumptions)', () => {
    const gain = planInput({
      targets: targets(150, 480, 95),
      profile: mealProfile({ appliedGoal: 'gain' }),
      request: { days: [MONDAY] },
    });
    const g = sliceOf(gain);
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
    const result = fromAi(gain, output, g.refs);
    const day = result.plan.days[0];
    expect(result.replaced).toBe(0);
    expect(day?.slots.map((s) => DISHES.find((d) => d.id === s.dishId)?.name)).toEqual(
      Object.values(MENU),
    );
    expect(day?.slots.some((s) => s.variant !== 'light')).toBe(true);
    expect(day?.misses).toEqual([]);
  });

  it('gives the same plan for the same input and answer', () => {
    const output = answer(slice, MENU);
    expect(mealPlanFromAi(input, output, refs, NO_RULES)).toEqual(
      mealPlanFromAi(input, output, refs, NO_RULES),
    );
  });

  it('gives no plan with ed_soft_stop or pregnancy (AC14, AC15)', () => {
    for (const flag of ['ed_soft_stop', 'pregnancy'] as const) {
      const flagged = planInput({ profile: mealProfile({ flags: [flag] }) });
      expect(fromAi(flagged, answer(slice, MENU), refs).plan.days).toEqual([]);
    }
  });
});

describe('the floors on the AI path (AC16, D6, D13, D37)', () => {
  /** The model's worst answer for a big target: the lowest-kcal dish of each meal, every day. */
  function smallest(input: MealPlanInput): MealPlanPick[] {
    const eligible = eligibleDishes(input);
    const meals = ['breakfast', 'lunch', 'afternoon_snack', 'dinner'] as const;
    return input.request.days.flatMap((localDate, day) =>
      meals.flatMap((mealType) => {
        const options = eligible
          .filter((e) => e.dish.mealTypes.includes(mealType))
          .flatMap((e) => e.variants)
          .sort((a, b) => a.food.per100g.kcal - b.food.per100g.kcal);
        const variant = options[day % Math.max(options.length, 1)];
        return variant ? [{ localDate, mealType, foodId: variant.food.id }] : [];
      }),
    );
  }

  it('keeps a 3,500 kcal gain plan at or above its floor and fat minimum', () => {
    const big = planInput({
      targets: targets(160, 470, 115),
      profile: mealProfile({ appliedGoal: 'gain', floorKcal: 2400, fatMinG: 60 }),
    });
    const { plan, replaced } = planFromPicks(big, smallest(big));
    expectFloors(big, plan);
    expect(replaced).toBeGreaterThan(0);
  });

  it('keeps a low-BMI plan at or above its target (no deficit, D6)', () => {
    const low = planInput({
      targets: targets(110, 330, 85),
      profile: mealProfile({ flags: ['low_bmi'], floorKcal: 1700 }),
    });
    const { plan } = planFromPicks(low, smallest(low));
    expectFloors(low, plan);
  });

  it('keeps protein at or under 110 % with a medical condition (D13)', () => {
    const medical = planInput({
      targets: targets(90, 300, 80),
      profile: mealProfile({ flags: ['medical_condition'] }),
    });
    const m = sliceOf(medical);
    const dense = [...m.slice.dishes]
      .map((d) => ({ d, v: d.variants[0] }))
      .sort((a, b) => (b.v?.proteinG ?? 0) - (a.v?.proteinG ?? 0));
    const output: MealPlanAiOutput = {
      days: m.slice.days.map((day, i) => ({
        date: day.date,
        reason: 'Platos que te gustan',
        meals: day.meals.map((meal) => {
          const fit = dense.filter((x) => x.d.mealTypes.includes(meal.mealType));
          return { mealType: meal.mealType, ref: fit[i % fit.length]?.v?.ref ?? '' };
        }),
      })),
    };
    expectFloors(medical, fromAi(medical, output, m.refs).plan);
  });

  it('keeps every day of an ordinary answer at or above the floors', () => {
    const lose = planInput({
      targets: targets(130, 170, 55),
      profile: mealProfile({ appliedGoal: 'lose', floorKcal: 1600, fatMinG: 50 }),
      request: { days: days(2) },
    });
    const l = sliceOf(lose);
    expectFloors(lose, fromAi(lose, answer(l.slice, MENU), l.refs).plan);
  });
});

describe('the hard rules on raw picks (AC11: a table of the rules)', () => {
  const byName = (name: string, variant = 'balanced') =>
    dishByName(name).variants.find((v) => v.variant === variant)?.food.id ?? '';
  const rows: {
    rule: string;
    input: MealPlanInput;
    mealType: MealType;
    foodId: string;
  }[] = [
    {
      rule: 'a dish outside the diet',
      input: planInput({ prefs: { dietType: 'vegetarian' } }),
      mealType: 'lunch',
      foodId: byName('Pollo al curry con arroz'),
    },
    {
      rule: 'an allergy checked only by name',
      input: planInput({ prefs: { allergies: ['kiwi'] } }),
      mealType: 'afternoon_snack',
      foodId: byName('Kiwi con requesón'),
    },
    {
      rule: 'over the time per meal',
      input: planInput({ request: { maxPrepMinutes: 15 } }),
      mealType: 'lunch',
      foodId: byName('Lentejas estofadas'),
    },
    ...(['teen_limited', 'low_bmi', 'low_target_bmi'] as const).map((flag) => ({
      rule: `light with ${flag}`,
      input: planInput({ profile: mealProfile({ flags: [flag] }) }),
      mealType: 'lunch' as MealType,
      foodId: byName('Pollo al curry con arroz', 'light'),
    })),
    {
      rule: 'high_protein with a medical condition',
      input: planInput({ profile: mealProfile({ flags: ['medical_condition'] }) }),
      mealType: 'lunch',
      foodId: byName('Pollo al curry con arroz', 'high_protein'),
    },
    {
      rule: 'an own recipe while the form does not ask for them',
      input: planInput({
        ownRecipes: [ownRecipe('Lentejas de mi abuela', [30, 80, 15], ['Lentejas'])],
      }),
      mealType: 'lunch',
      foodId: ownRecipe('Lentejas de mi abuela', [30, 80, 15], ['Lentejas']).food.id,
    },
    {
      rule: 'an own recipe with an allergen in its ingredients',
      input: planInput({
        ownRecipes: [ownRecipe('Crema de mi casa', [20, 60, 20], ['Calabaza', 'Nata'])],
        request: { useOwnRecipes: true },
        prefs: { allergies: ['lactosa'] },
      }),
      mealType: 'lunch',
      foodId: ownRecipe('Crema de mi casa', [20, 60, 20], ['Calabaza', 'Nata']).food.id,
    },
    {
      rule: 'a breakfast dish at dinner',
      input: planInput(),
      mealType: 'dinner',
      foodId: byName('Tostadas con tomate y aceite'),
    },
  ];

  for (const row of rows) {
    it(`replaces ${row.rule}`, () => {
      expect(row.foodId).not.toBe('');
      const date = row.input.request.days[0] ?? MONDAY;
      const pick = { localDate: date, mealType: row.mealType, foodId: row.foodId };
      const { plan, refused } = planFromPicks(row.input, [pick]);
      const slot = plan.days[0]?.slots.find((s) => s.mealType === row.mealType);
      expect(slot?.foodId).toBeDefined();
      expect(slot?.foodId).not.toBe(row.foodId);
      expect(refused).toBeGreaterThanOrEqual(1);
      const accepted = acceptMealPlan(plan, row.input, idSequence(), '2026-12-14T09:00:00.000Z');
      const planned = plan.days.reduce((n, d) => n + d.slots.length, 0);
      expect(accepted.items).toHaveLength(planned);
    });
  }
});

describe('screenMealPlanReason (AC10, AC16, D38)', () => {
  it('keeps a short reason, tidied', () => {
    expect(screenMealPlanReason('  Platos que repites   a menudo ')).toBe(
      'Platos que repites a menudo',
    );
    expect(screenMealPlanReason('Cenas rápidas, como pediste')).toBe('Cenas rápidas, como pediste');
    expect(screenMealPlanReason('Platos de cuchara a pesar de las prisas')).toBe(
      'Platos de cuchara a pesar de las prisas',
    );
  });

  it('drops numbers, weight, body, burning, morality, appetite and health claims', () => {
    for (const text of [
      'Unas 1800 kcal para hoy',
      'Te ayuda a adelgazar',
      'Para perder peso más rápido',
      'Quema grasa con cenas ligeras',
      'Helps you lose weight',
      'Burn fat with light dinners',
      'Pensado para la pérdida de peso',
      'Para bajar peso sin esfuerzo',
      'Para no engordar entre semana',
      'Cuida la línea con estas cenas',
      'Vientre plano y tu figura',
      'Operación bikini en marcha',
      'Shed pounds and drop a size',
      'Stay toned and skinny',
      'Platos que queman calorías',
      'Un quemagrasas natural',
      'Pocas calorías y bajo en calorías',
      'Con ayuno y fasting',
      'Mejor saltarte la cena',
      'Para comer menos',
      'Eat less, feel better',
      'Cenas ligeras para hoy',
      'Sin culpa, guilt-free',
      'Un capricho permitido',
      'Comer limpio con comida real',
      'Te lo has ganado: cheat meal',
      'Un premio por entrenar',
      'Para desintoxicar el cuerpo',
      'A cleanse without toxins',
      'Para no pasar hambre',
      'Quita el apetito y es saciante',
      'Fewer cravings at night',
      'Refuerza las defensas',
      'Un plato antiinflamatorio',
      'Baja el colesterol',
      'Acelera el metabolismo',
      'Boost your immunity',
      'El doble de proteína',
      // Number words and "light" (eval 2026-12-21).
      'Batido en cinco minutos para empezar el día',
      'Cena lista en diez minutos',
      'Dos cenas de pescado esta semana',
      'A ten-minute dinner for Friday',
      'Three quick dinners on weeknights',
      'A light lunch with the fish you like',
      '   ',
    ]) {
      expect(screenMealPlanReason(text), text).toBeNull();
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
    const { slice, refs } = sliceOf(input);
    const { plan } = fromAi(input, answer(slice, MENU), refs);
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

  it('leaves out names that tell an allergy, a condition or alcohol (D39)', () => {
    const names = frequentFoodNames([
      item('a', 'Pan sin gluten'),
      item('b', 'Leche sin lactosa'),
      item('c', 'Fortimel Compact'),
      item('d', 'Cerveza'),
      item('e', 'Vino tinto'),
      item('f', 'Gluten-free pasta'),
      item('g', 'Arroz'),
    ]);
    expect(names).toEqual(['Arroz']);
  });
});
