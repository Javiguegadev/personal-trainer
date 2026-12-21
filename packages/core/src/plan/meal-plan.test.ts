import {
  MEAL_PLAN_LIMITS,
  type DietType,
  type MealPlan,
  type MealPlanDay,
  type SafetyFlag,
} from '@pt/contracts';
import { describe, expect, it } from 'vitest';
import { profile } from '../assistant/test-fixtures';
import { addDays, daysBetween } from '../dates';
import { idSequence } from './test-fixtures';
import { DISHES, MONDAY, days, mealProfile, ownRecipe, planInput, targets } from './dish-fixtures';
import {
  acceptMealPlan,
  alternativesFor,
  applyAlternative,
  buildMealPlan,
  eligibleDishes,
  mealPlanAvailability,
  mealPlanProfile,
  preferredVariant,
  removeSlot,
  replanDay,
  type MealPlanInput,
} from './meal-plan';

const dishOf = (id: string | null) => DISHES.find((d) => d.id === id);
const slotsOf = (plan: MealPlan) => plan.days.flatMap((d) => d.slots);

/** Every hard rule of AC6 on every slot: diet, mapped allergies, names of unknown ones, dislikes. */
function expectHardRules(plan: MealPlan, input: MealPlanInput, allergens: string[]) {
  for (const slot of slotsOf(plan)) {
    const dish = dishOf(slot.dishId);
    expect(dish).toBeDefined();
    if (!dish) continue;
    const diet = input.prefs.dietType;
    if (diet !== 'omnivore' && diet !== 'other') expect(dish.diets).toContain(diet);
    for (const tag of allergens) expect(dish.allergens).not.toContain(tag);
    const names = [dish.name, ...dish.variants.flatMap((v) => v.ingredients.map((i) => i.label))];
    for (const dislike of input.prefs.dislikes) {
      expect(names.join(' ').toLowerCase()).not.toContain(dislike.toLowerCase());
    }
  }
}

function expectVariety(plan: MealPlan) {
  const uses = plan.days.flatMap((d) =>
    d.slots.map((s) => ({ key: s.dishId, date: d.localDate, meal: s.mealType })),
  );
  for (const use of uses) {
    const same = uses.filter((u) => u.key === use.key);
    const repeatable = ['breakfast', 'mid_morning', 'afternoon_snack'].includes(use.meal);
    expect(same.length).toBeLessThanOrEqual(
      repeatable ? MEAL_PLAN_LIMITS.repeatableMaxPerPlan : MEAL_PLAN_LIMITS.dishMaxPerPlan,
    );
    for (const other of same) {
      if (other === use) continue;
      expect(Math.abs(daysBetween(use.date, other.date))).toBeGreaterThan(1);
    }
  }
  for (const day of plan.days) {
    const lunch = dishOf(day.slots.find((s) => s.mealType === 'lunch')?.dishId ?? null);
    const dinner = dishOf(day.slots.find((s) => s.mealType === 'dinner')?.dishId ?? null);
    if (lunch && dinner) {
      expect(lunch.variants[0]?.ingredients[0]?.foodId).not.toBe(
        dinner.variants[0]?.ingredients[0]?.foodId,
      );
    }
  }
}

describe('preferredVariant (Assumptions, AC15)', () => {
  const p = (over: Partial<Parameters<typeof preferredVariant>[0]>) =>
    preferredVariant({
      appliedGoal: 'maintain',
      trainingFocus: 'general_fitness',
      flags: [],
      ...over,
    });

  it('follows the applied goal and the focus', () => {
    expect(p({})).toBe('balanced');
    expect(p({ appliedGoal: 'lose' })).toBe('light');
    expect(p({ appliedGoal: 'gain' })).toBe('energy');
    expect(p({ appliedGoal: 'lose', trainingFocus: 'hypertrophy' })).toBe('high_protein');
    expect(p({ appliedGoal: 'gain', trainingFocus: 'strength' })).toBe('high_protein');
  });

  it('prefers balanced for a minor or with a medical condition', () => {
    expect(p({ appliedGoal: 'gain', flags: ['teen_limited'] })).toBe('balanced');
    expect(p({ trainingFocus: 'hypertrophy', flags: ['medical_condition'] })).toBe('balanced');
  });
});

describe('mealPlanAvailability (AC14, AC15)', () => {
  it('is not offered with ed_soft_stop, pregnancy or without targets', () => {
    expect(mealPlanAvailability([], true)).toBe('ok');
    expect(mealPlanAvailability(['ed_soft_stop'], true)).toBe('ed_soft_stop');
    expect(mealPlanAvailability(['pregnancy'], false)).toBe('pregnancy');
    expect(mealPlanAvailability([], false)).toBe('no_targets');
  });
});

describe('mealPlanProfile', () => {
  it('reads the applied goal, the floor and the fat minimum from the profile', () => {
    const facts = mealPlanProfile(profile({ weightKg: 80, heightCm: 178 }), '2026-12-11');
    expect(facts).not.toBeNull();
    expect(facts?.appliedGoal).toBe('lose');
    expect(facts?.fatMinG).toBe(48);
    expect(facts?.floorKcal).toBeGreaterThanOrEqual(1500);
  });

  it('is null without targets (pregnancy)', () => {
    expect(
      mealPlanProfile(profile({ sex: 'female', safetyFlags: ['pregnancy'] }), '2026-12-11'),
    ).toBeNull();
  });
});

describe('eligibleDishes (AC6)', () => {
  const names = (input: MealPlanInput) => eligibleDishes(input).map((e) => e.dish.name);

  it('keeps the diet', () => {
    const vegan = names(planInput({ prefs: { dietType: 'vegan' } }));
    expect(vegan).toContain('Lentejas estofadas');
    expect(vegan).not.toContain('Ensalada de quinoa con feta');
    expect(vegan).not.toContain('Pollo al curry con arroz');
    const pescatarian = names(planInput({ prefs: { dietType: 'pescatarian' } }));
    expect(pescatarian).toContain('Salmón al horno con patata');
    expect(pescatarian).not.toContain('Pavo a la plancha con boniato');
  });

  it('drops mapped allergies, unknown ones by name, dislikes and long dishes', () => {
    const milk = names(planInput({ prefs: { allergies: ['intolerancia a la lactosa'] } }));
    expect(milk).not.toContain('Pollo al curry con arroz');
    expect(milk).toContain('Lentejas estofadas');
    const kiwi = names(planInput({ prefs: { allergies: ['kiwi'] } }));
    expect(kiwi).not.toContain('Kiwi con requesón');
    const disliked = names(planInput({ prefs: { dislikes: ['pimiento rojo'] } }));
    expect(disliked).not.toContain('Merluza con verduras y patata');
    // A dislike that names a whole group leaves out the group (D50), a single food only its dishes.
    const noFish = names(planInput({ prefs: { dislikes: ['pescado'] } }));
    expect(noFish).not.toContain('Salmón al horno con patata');
    expect(noFish).not.toContain('Pasta con atún y tomate');
    expect(noFish).not.toContain('Merluza con verduras y patata');
    expect(noFish).toContain('Pollo al curry con arroz');
    const noHake = names(planInput({ prefs: { dislikes: ['merluza'] } }));
    expect(noHake).not.toContain('Merluza con verduras y patata');
    expect(noHake).toContain('Salmón al horno con patata');
    const noMeat = names(planInput({ prefs: { dislikes: ['carne'] } }));
    expect(noMeat).not.toContain('Pollo al curry con arroz');
    expect(noMeat).not.toContain('Ternera salteada con arroz');
    expect(noMeat).toContain('Salmón al horno con patata');
    expect(noMeat).toContain('Lentejas estofadas');
    const noPulses = names(planInput({ prefs: { dislikes: ['legumbres'] } }));
    expect(noPulses).not.toContain('Lentejas estofadas');
    expect(noPulses).not.toContain('Garbanzos con espinacas');
    expect(noPulses).not.toContain('Hummus con zanahoria');
    expect(noPulses).toContain('Tofu salteado con fideos de arroz');
    const quick = names(planInput({ request: { maxPrepMinutes: 15 } }));
    expect(quick).not.toContain('Lentejas estofadas');
    expect(quick).toContain('Ensalada de quinoa con feta');
  });

  it('never offers light to a minor nor high protein with a medical condition (D6)', () => {
    const teen = eligibleDishes(planInput({ profile: mealProfile({ flags: ['teen_limited'] }) }));
    expect(teen.flatMap((e) => e.variants.map((v) => v.variant))).not.toContain('light');
    const medical = eligibleDishes(
      planInput({ profile: mealProfile({ flags: ['medical_condition'] }) }),
    );
    expect(medical.flatMap((e) => e.variants.map((v) => v.variant))).not.toContain('high_protein');
  });
});

describe('buildMealPlan (AC5, AC6, AC16)', () => {
  it('gives the same plan for the same input and seed, another for another seed', () => {
    const input = planInput({ request: { days: days(5) } });
    expect(buildMealPlan(input)).toEqual(buildMealPlan(input));
    const other = buildMealPlan(planInput({ request: { days: days(5), seed: 99 } }));
    expect(slotsOf(other).map((s) => s.foodId)).not.toEqual(
      slotsOf(buildMealPlan(input)).map((s) => s.foodId),
    );
  });

  it('fills every meal of every day, each portion 0.5 to 2 servings in quarters', () => {
    const plan = buildMealPlan(planInput({ request: { days: days(3), mealsPerDay: 5 } }));
    for (const day of plan.days) {
      expect(day.slots.map((s) => s.mealType)).toEqual([
        'breakfast',
        'mid_morning',
        'lunch',
        'afternoon_snack',
        'dinner',
      ]);
      for (const slot of day.slots) {
        expect(slot.servings).toBeGreaterThanOrEqual(0.5);
        expect(slot.servings).toBeLessThanOrEqual(2);
        expect(slot.servings % 0.25).toBe(0);
        expect(slot.portion).toEqual({
          kind: 'serving',
          servingId: expect.any(String),
          servings: slot.servings,
        });
      }
    }
  });

  interface Case {
    name: string;
    diet: DietType;
    t: [number, number, number];
    allergies?: string[];
    allergens?: string[];
    meals?: 3 | 4 | 5;
    goal?: 'lose' | 'maintain' | 'gain';
    focus?: 'hypertrophy' | 'strength' | 'sport_performance' | 'general_fitness';
    flags?: SafetyFlag[];
    floor: number;
    fatMin: number;
  }
  const CASES: Case[] = [
    {
      name: 'woman losing, 1,500 kcal',
      diet: 'omnivore',
      t: [110, 150, 50],
      goal: 'lose',
      floor: 1300,
      fatMin: 36,
    },
    {
      name: 'man maintaining, 2,500 kcal',
      diet: 'omnivore',
      t: [140, 300, 80],
      floor: 1700,
      fatMin: 48,
    },
    {
      name: 'man gaining, hypertrophy, 3,500 kcal',
      diet: 'omnivore',
      t: [160, 480, 105],
      goal: 'gain',
      focus: 'hypertrophy',
      floor: 1800,
      fatMin: 48,
    },
    { name: 'vegan woman, 1,900 kcal', diet: 'vegan', t: [85, 250, 62], floor: 1300, fatMin: 36 },
    {
      name: 'vegetarian man losing, 2,100 kcal',
      diet: 'vegetarian',
      t: [130, 225, 70],
      goal: 'lose',
      floor: 1700,
      fatMin: 45,
    },
    {
      name: 'pescatarian, milk allergy, 2,000 kcal',
      diet: 'pescatarian',
      t: [100, 250, 66],
      allergies: ['leche'],
      allergens: ['en:milk'],
      floor: 1400,
      fatMin: 38,
    },
    {
      name: 'coeliac, strength, 2,300 kcal',
      diet: 'omnivore',
      t: [160, 250, 72],
      allergies: ['celiaquía'],
      allergens: ['en:gluten'],
      focus: 'strength',
      floor: 1700,
      fatMin: 48,
    },
    {
      name: 'minor, 2,700 kcal',
      diet: 'omnivore',
      t: [120, 360, 85],
      goal: 'maintain',
      flags: ['teen_limited'],
      floor: 1600,
      fatMin: 40,
    },
    {
      name: 'vegetarian, egg and nut allergy, 1,800 kcal',
      diet: 'vegetarian',
      t: [100, 210, 60],
      allergies: ['huevo', 'frutos secos'],
      allergens: ['en:eggs', 'en:nuts', 'en:peanuts'],
      goal: 'lose',
      meals: 3,
      floor: 1300,
      fatMin: 36,
    },
    {
      name: 'sport performance, 5 meals, 3,000 kcal',
      diet: 'omnivore',
      t: [150, 420, 80],
      focus: 'sport_performance',
      meals: 5,
      floor: 1800,
      fatMin: 45,
    },
  ];

  it.each(CASES)('keeps every day within tolerance and every hard rule: $name', (c) => {
    const input = planInput({
      targets: targets(...c.t),
      profile: mealProfile({
        appliedGoal: c.goal ?? 'maintain',
        trainingFocus: c.focus ?? 'general_fitness',
        flags: c.flags ?? [],
        floorKcal: c.floor,
        fatMinG: c.fatMin,
      }),
      request: { days: days(3), mealsPerDay: c.meals ?? 4 },
      prefs: { dietType: c.diet, allergies: c.allergies ?? [] },
    });
    const plan = buildMealPlan(input);
    expect(plan.days).toHaveLength(3);
    for (const day of plan.days) {
      expect({ date: day.localDate, misses: day.misses }).toEqual({
        date: day.localDate,
        misses: [],
      });
      // AC16: never under max(target × 0.95, floor), never under the fat minimum.
      expect(day.totals.kcal).toBeGreaterThanOrEqual(
        Math.floor(Math.max(input.targets.kcal * 0.95, c.floor)),
      );
      expect(day.totals.fatG).toBeGreaterThanOrEqual(c.fatMin);
    }
    expectHardRules(plan, input, c.allergens ?? []);
    expectVariety(plan);
  });

  it('keeps the variety rules over a week', () => {
    const plan = buildMealPlan(planInput({ request: { days: days(7) } }));
    expectVariety(plan);
  });

  it('keeps and counts the food already logged or planned on a day', () => {
    const input = planInput({
      existing: [
        {
          localDate: MONDAY,
          mealType: 'breakfast',
          nutrients: { kcal: 500, proteinG: 25, carbsG: 60, fatG: 18 },
        },
        {
          localDate: MONDAY,
          mealType: 'other',
          nutrients: { kcal: 200, proteinG: 5, carbsG: 30, fatG: 7 },
        },
      ],
    });
    const plan = buildMealPlan(input);
    const monday = plan.days[0] as MealPlanDay;
    expect(monday.keptMealTypes).toEqual(['breakfast', 'other']);
    expect(monday.slots.map((s) => s.mealType)).toEqual(['lunch', 'afternoon_snack', 'dinner']);
    expect(monday.kept).toEqual({ kcal: 700, proteinG: 30, carbsG: 90, fatG: 25 });
    const slotsKcal = monday.slots.reduce((sum, s) => sum + s.nutrients.kcal, 0);
    expect(monday.totals.kcal).toBe(Math.round(700 + slotsKcal));
    expect(monday.misses).toEqual([]);
  });

  it('keeps a floor above 95 % of the target (AC16)', () => {
    const plan = buildMealPlan(
      planInput({
        targets: targets(90, 140, 45),
        profile: mealProfile({ appliedGoal: 'lose', floorKcal: 1350, fatMinG: 40 }),
      }),
    );
    for (const day of plan.days) expect(day.totals.kcal).toBeGreaterThanOrEqual(1350);
  });

  it('says by how much a day misses when the catalog cannot reach it', () => {
    const plan = buildMealPlan(
      planInput({ targets: targets(300, 900, 250), request: { days: [MONDAY], mealsPerDay: 3 } }),
    );
    const misses = plan.days[0]?.misses ?? [];
    expect(misses.find((m) => m.nutrient === 'kcal')?.by).toBeLessThan(0);
  });

  it('notes a meal no dish fits, unknown allergies, own recipes, restrictions and a condition', () => {
    const plan = buildMealPlan(
      planInput({
        dishes: DISHES.map((d) => ({
          ...d,
          mealTypes: d.mealTypes.filter((m) => m !== 'mid_morning'),
        })).filter((d) => d.mealTypes.length > 0) as typeof DISHES,
        request: { mealsPerDay: 5, useOwnRecipes: true },
        prefs: { allergies: ['kiwi', 'leche'], restrictions: ['halal'] },
        profile: mealProfile({ flags: ['medical_condition'] }),
      }),
    );
    expect(plan.notes).toEqual([
      { kind: 'allergy_by_name', term: 'kiwi' },
      { kind: 'own_recipes_by_name' },
      { kind: 'restrictions_unchecked', terms: ['halal'] },
      { kind: 'medical_condition' },
      { kind: 'no_dish', mealType: 'mid_morning' },
    ]);
    expect(plan.days[0]?.slots.map((s) => s.mealType)).not.toContain('mid_morning');
  });

  it('uses the own recipes where their portion fits, checked by name (D3, D4)', () => {
    const shake = ownRecipe(
      'Batido de proteínas',
      [30, 20, 4],
      ['Leche desnatada', 'Proteína en polvo'],
    );
    const stew = ownRecipe('Guiso de mi abuela', [35, 60, 20], ['Garbanzos', 'Chorizo']);
    const only = (input: MealPlanInput) => ({ ...input, dishes: [] });
    const plan = buildMealPlan(
      only(
        planInput({ ownRecipes: [shake, stew], request: { useOwnRecipes: true, days: [MONDAY] } }),
      ),
    );
    const used = new Set(slotsOf(plan).map((s) => s.foodId));
    expect(used.has(shake.food.id) || used.has(stew.food.id)).toBe(true);
    for (const slot of slotsOf(plan)) {
      expect(slot.dishId).toBeNull();
      expect(slot.variant).toBeNull();
    }
    const allergic = buildMealPlan(
      only(
        planInput({
          ownRecipes: [shake, stew],
          request: { useOwnRecipes: true, days: [MONDAY] },
          prefs: { allergies: ['lactosa'] },
        }),
      ),
    );
    expect(slotsOf(allergic).map((s) => s.foodId)).not.toContain(shake.food.id);
    const off = buildMealPlan(
      only(planInput({ ownRecipes: [shake, stew], request: { days: [MONDAY] } })),
    );
    expect(slotsOf(off)).toEqual([]);
  });

  it('builds a week of five meals in well under a second (AC5)', () => {
    const started = Date.now();
    buildMealPlan(planInput({ request: { days: days(7), mealsPerDay: 5 } }));
    expect(Date.now() - started).toBeLessThan(1000);
  });
});

describe('changing the preview (AC7)', () => {
  const input = planInput({ request: { days: days(3) } });
  const plan = buildMealPlan(input);
  const tuesday = addDays(MONDAY, 1);

  it('offers three other dishes for a meal, within tolerance first', () => {
    const current = plan.days[1]?.slots.find((s) => s.mealType === 'lunch');
    const alternatives = alternativesFor(plan, input, tuesday, 'lunch');
    expect(alternatives).toHaveLength(3);
    const keys = alternatives.map((a) => a.slot.dishId);
    expect(new Set(keys).size).toBe(3);
    expect(keys).not.toContain(current?.dishId);
    expect(alternatives[0]?.day.misses).toEqual([]);
    const changed = applyAlternative(plan, alternatives[0]!);
    expect(changed.days[1]?.slots.find((s) => s.mealType === 'lunch')?.dishId).toBe(keys[0]);
    expect(changed.days[0]).toEqual(plan.days[0]);
    expectVariety(changed);
  });

  it('removes a meal and updates the totals at once', () => {
    const removed = removeSlot(plan, input, tuesday, 'afternoon_snack');
    const before = plan.days[1] as MealPlanDay;
    const after = removed.days[1] as MealPlanDay;
    const snack = before.slots.find((s) => s.mealType === 'afternoon_snack');
    expect(after.slots.map((s) => s.mealType)).not.toContain('afternoon_snack');
    expect(snack).toBeDefined();
    const left = after.slots.reduce((sum, s) => sum + s.nutrients.kcal, 0);
    expect(after.totals.kcal).toBe(Math.round(left));
    expect(after.slots).toEqual(before.slots.filter((s) => s !== snack));
  });

  it('proposes one day again with another seed, the others as they were', () => {
    const again = replanDay(plan, input, tuesday, 12345);
    expect(again.days[0]).toEqual(plan.days[0]);
    expect(again.days[2]).toEqual(plan.days[2]);
    expect(again.days[1]?.slots.map((s) => s.foodId)).not.toEqual(
      plan.days[1]?.slots.map((s) => s.foodId),
    );
    expect(replanDay(plan, input, tuesday, 12345)).toEqual(again);
    expectVariety(again);
  });
});

describe('acceptMealPlan (AC8)', () => {
  it('turns every meal into a planned item and undoes exactly those', () => {
    const input = planInput({ request: { days: days(2) } });
    const plan = buildMealPlan(input);
    const recordedAt = '2026-12-11T10:00:00.000Z';
    const { items, changes, undo, container } = acceptMealPlan(
      plan,
      input,
      idSequence(),
      recordedAt,
    );
    expect(items).toHaveLength(slotsOf(plan).length);
    expect(changes.mealItems.upserts).toEqual(items);
    expect(changes.mealItems.deletes).toEqual([]);
    expect(undo.mealItems.deletes).toEqual(items.map((i) => ({ id: i.id, recordedAt })));
    // Spec 028 AC14: one menu container over the plan's days, every item in it.
    expect(container).toMatchObject({ kind: 'meal', origin: 'menu', aiJobId: null, recordedAt });
    expect(container.fromDate).toBe(MONDAY);
    expect(container.toDate).toBe(addDays(MONDAY, 1));
    expect(changes.mealItems.containers).toEqual([container]);
    expect(undo.mealItems.containerDeletes).toEqual([{ id: container.id, recordedAt }]);
    expect(items.every((i) => i.containerId === container.id && i.origin === 'menu')).toBe(true);
    const first = plan.days[0]?.slots[0];
    expect(items[0]).toMatchObject({
      localDate: MONDAY,
      mealType: first?.mealType,
      foodId: first?.foodId,
      servings: first?.servings,
      servingLabel: '1 ración',
      label: first?.label,
      nutrients: first?.nutrients,
      recordedAt,
    });
  });
});

describe('after the domain review', () => {
  it('reads the names of a dish in both languages (a user may type in English)', () => {
    const salad = { ...DISHES[0]!, names: ['Tostadas con piña', 'Toast with pineapple'] };
    const input = planInput({ dishes: [salad], prefs: { allergies: ['pineapple'] } });
    expect(eligibleDishes(input)).toEqual([]);
  });

  it('never offers light nor lands under the target for a profile without deficit (D6)', () => {
    const input = planInput({
      targets: targets(100, 230, 65),
      profile: mealProfile({ appliedGoal: 'maintain', flags: ['low_bmi'], floorKcal: 1300 }),
      request: { days: days(3) },
    });
    const plan = buildMealPlan(input);
    for (const slot of slotsOf(plan)) expect(slot.variant).not.toBe('light');
    for (const day of plan.days) {
      expect(day.misses).toEqual([]);
      expect(day.totals.kcal).toBeGreaterThanOrEqual(input.targets.kcal);
    }
  });

  it('keeps protein near its target with a medical condition (D13)', () => {
    const input = planInput({
      targets: targets(90, 280, 70),
      profile: mealProfile({ flags: ['medical_condition'] }),
      request: { days: days(3) },
    });
    for (const day of buildMealPlan(input).days) {
      expect(day.misses).toEqual([]);
      expect(day.totals.proteinG).toBeLessThanOrEqual(Math.round(90 * 1.1));
    }
  });

  it('gives no plan with ed_soft_stop or pregnancy, whoever calls (AC14, AC15)', () => {
    for (const flag of ['ed_soft_stop', 'pregnancy'] as const) {
      const input = planInput({ profile: mealProfile({ flags: [flag] }) });
      expect(buildMealPlan(input)).toEqual({ days: [], notes: [] });
    }
  });

  it('checks the hard rules again when the plan is added (an allergy added since)', () => {
    const input = planInput({ request: { days: days(2) } });
    const plan = buildMealPlan(input);
    const milky = slotsOf(plan).filter((s) => dishOf(s.dishId)?.allergens.includes('en:milk'));
    expect(milky.length).toBeGreaterThan(0);
    const now = { ...input, prefs: { ...input.prefs, allergies: ['leche'] } };
    const { items, skipped } = acceptMealPlan(plan, now, idSequence(), '2026-12-11T10:00:00.000Z');
    expect(skipped).toBe(milky.length);
    expect(items).toHaveLength(slotsOf(plan).length - milky.length);
  });

  it('leaves out an own recipe the diet rules out by name, and notes a diet "other"', () => {
    const chicken = ownRecipe('Pollo al horno', [40, 30, 15], ['Muslos de pollo', 'Patata']);
    const vegan = planInput({
      dishes: [],
      ownRecipes: [chicken],
      prefs: { dietType: 'vegan' },
      request: { useOwnRecipes: true, days: [MONDAY] },
    });
    expect(slotsOf(buildMealPlan(vegan))).toEqual([]);
    expect(buildMealPlan(vegan).notes).toContainEqual({ kind: 'own_recipes_by_name' });
    const other = buildMealPlan(planInput({ prefs: { dietType: 'other' } }));
    expect(other.notes).toContainEqual({ kind: 'diet_unchecked' });
  });
});
