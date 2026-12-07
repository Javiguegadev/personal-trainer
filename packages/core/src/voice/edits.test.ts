import type { Portion, VoiceFoodItem, VoiceOperation } from '@pt/contracts';
import { describe, expect, it } from 'vitest';
import { RICE, SERVING, TODAY, loggedItem, plannedItem, workout } from '../plan/test-fixtures';
import {
  editVoiceFoodItem,
  editVoiceMealChange,
  editVoiceMealItem,
  editVoiceWorkoutChange,
  voiceChangeDays,
  voiceMealChangePortion,
  voiceRecipeFromForm,
  type VoiceRow,
} from './edits';

const plate = (servings: number): Portion => ({ kind: 'serving', servingId: SERVING, servings });

const riceItem: VoiceFoodItem = {
  food: RICE,
  portion: plate(1),
  mention: 'arroz',
  quantityAssumed: true,
  doubtful: false,
  nutrients: { kcal: 260, proteinG: 5.4, carbsG: 56, fatG: 0.6, fiberG: 0.8 },
};
const breadItem: VoiceFoodItem = {
  ...riceItem,
  food: { ...RICE, id: '00000000-0000-4000-8000-000000000601', name: 'Pan' },
  mention: 'pan',
};

const dinner: VoiceOperation = {
  kind: 'log_meal_items',
  mention: 'he cenado arroz y pan',
  localDate: TODAY,
  mealType: 'dinner',
  items: [riceItem, breadItem],
};

const rowsOf = (...ops: VoiceOperation[]): VoiceRow[] => ops.map((op, i) => ({ key: `r${i}`, op }));

const ok = <T>(result: { ok: true; value: T } | { ok: false }): T => {
  if (!result.ok) throw new Error('expected ok');
  return result.value;
};

describe('editVoiceFoodItem: a food of a command with the portion chosen (spec 021 AC15, D9)', () => {
  it('computes the snapshot again, and the quantity is no longer assumed', () => {
    const edited = ok(editVoiceFoodItem(riceItem, plate(1.5)));
    expect(edited.portion).toEqual(plate(1.5));
    expect(edited.nutrients.kcal).toBe(390);
    expect(edited.nutrients.proteinG).toBeCloseTo(8.1);
    expect(edited.quantityAssumed).toBe(false);
    expect(edited.doubtful).toBe(false);
    expect(edited.mention).toBe('arroz');
  });

  it('keeps «Revisa» on an implausible portion (D14)', () => {
    const edited = ok(editVoiceFoodItem(riceItem, { kind: 'grams', grams: 1500 }));
    expect(edited.doubtful).toBe(true);
  });

  it('refuses a portion above 2000 g, never clamped (AC14)', () => {
    expect(editVoiceFoodItem(riceItem, plate(10.5))).toEqual({ ok: false, reason: 'out_of_range' });
  });
});

describe('editVoiceMealItem: "Editar" on a food of a meal (AC15)', () => {
  it('changes the portion in place, with the same row and the other foods', () => {
    const rows = rowsOf(dinner);
    const next = ok(
      editVoiceMealItem(
        rows,
        { key: 'r0', index: 0, portion: plate(2), mealType: 'dinner' },
        'new',
      ),
    );
    expect(next).toHaveLength(1);
    expect(next[0]!.key).toBe('r0');
    const op = next[0]!.op as Extract<VoiceOperation, { kind: 'log_meal_items' }>;
    expect(op.items.map((i) => i.mention)).toEqual(['arroz', 'pan']);
    expect(op.items[0]!.nutrients.kcal).toBe(520);
    expect(op.items[1]).toBe(breadItem);
  });

  it('moves a food to another meal of the same day, as a new line right after its own', () => {
    const later: VoiceOperation = { ...dinner, mealType: 'afternoon_snack', items: [breadItem] };
    const rows = rowsOf(dinner, later);
    const next = ok(
      editVoiceMealItem(rows, { key: 'r0', index: 1, portion: plate(1), mealType: 'lunch' }, 'new'),
    );
    expect(next.map((r) => r.key)).toEqual(['r0', 'new', 'r1']);
    const kept = next[0]!.op as Extract<VoiceOperation, { kind: 'log_meal_items' }>;
    expect(kept.items.map((i) => i.mention)).toEqual(['arroz']);
    expect(next[1]!.op).toMatchObject({
      kind: 'log_meal_items',
      mention: 'pan',
      localDate: TODAY,
      mealType: 'lunch',
    });
  });

  it('joins a line of that meal on the same day, and a meal left without foods goes', () => {
    const lunch: VoiceOperation = { ...dinner, mealType: 'lunch', items: [breadItem] };
    const onlyRice: VoiceOperation = { ...dinner, items: [riceItem] };
    const next = ok(
      editVoiceMealItem(
        rowsOf(onlyRice, lunch),
        { key: 'r0', index: 0, portion: plate(1), mealType: 'lunch' },
        'new',
      ),
    );
    expect(next.map((r) => r.key)).toEqual(['r1']);
    const joined = next[0]!.op as Extract<VoiceOperation, { kind: 'log_meal_items' }>;
    expect(joined.items.map((i) => i.mention)).toEqual(['pan', 'arroz']);
  });

  it('never joins a planned meal to a logged one, nor another day', () => {
    const planned: VoiceOperation = { ...dinner, kind: 'plan_meal_items', mealType: 'lunch' };
    const yesterday: VoiceOperation = { ...dinner, localDate: '2026-11-24', mealType: 'lunch' };
    const next = ok(
      editVoiceMealItem(
        rowsOf(dinner, planned, yesterday),
        { key: 'r0', index: 0, portion: plate(1), mealType: 'lunch' },
        'new',
      ),
    );
    expect(next.map((r) => r.key)).toEqual(['r0', 'new', 'r1', 'r2']);
  });

  it('changes nothing for a line that is not a meal, or a food that is not there', () => {
    const rows = rowsOf(dinner);
    const edit = { key: 'r0', index: 5, portion: plate(1), mealType: 'dinner' as const };
    expect(editVoiceMealItem(rows, edit, 'new')).toEqual({
      ok: false,
      reason: 'nothing_to_change',
    });
    expect(editVoiceMealItem(rows, { ...edit, key: 'nope', index: 0 }, 'new').ok).toBe(false);
  });

  it('refuses a portion above 2000 g', () => {
    const edit = { key: 'r0', index: 0, portion: plate(10.5), mealType: 'dinner' as const };
    expect(editVoiceMealItem(rowsOf(dinner), edit, 'new')).toEqual({
      ok: false,
      reason: 'out_of_range',
    });
  });
});

describe('editVoiceMealChange: "Editar" on a change of a logged or planned item (AC9, AC15)', () => {
  const item = loggedItem({ servingId: SERVING, servings: 1, grams: 200, mealType: 'dinner' });
  const change: Extract<VoiceOperation, { kind: 'edit_meal_item' }> = {
    kind: 'edit_meal_item',
    mention: 'el arroz de la cena a la comida',
    before: item,
    food: RICE,
    doubtful: false,
    after: { localDate: TODAY, mealType: 'lunch', portion: null, nutrients: item.nutrients },
  };

  it("starts from the new portion, or the item's own", () => {
    expect(voiceMealChangePortion(change)).toEqual(plate(1));
    expect(
      voiceMealChangePortion({ ...change, after: { ...change.after, portion: plate(2) } }),
    ).toEqual(plate(2));
  });

  it('a new portion gets its snapshot from the food', () => {
    const next = ok(editVoiceMealChange(change, { portion: plate(1.5), mealType: 'lunch' }));
    expect(next.after).toMatchObject({ mealType: 'lunch', portion: plate(1.5), localDate: TODAY });
    expect(next.after.nutrients.kcal).toBe(390);
    expect(next.doubtful).toBe(false);
    expect(
      ok(
        editVoiceMealChange(change, { portion: { kind: 'grams', grams: 1500 }, mealType: 'lunch' }),
      ).doubtful,
    ).toBe(true);
  });

  it("the item's own portion keeps its snapshot, and only the meal changes", () => {
    const moved = { ...change, after: { ...change.after, portion: plate(2) } };
    const next = ok(editVoiceMealChange(moved, { portion: plate(1), mealType: 'afternoon_snack' }));
    expect(next.after).toEqual({
      localDate: TODAY,
      mealType: 'afternoon_snack',
      portion: null,
      nutrients: item.nutrients,
    });
  });

  it('an item put back as it was changes nothing', () => {
    expect(editVoiceMealChange(change, { portion: plate(1), mealType: 'dinner' })).toEqual({
      ok: false,
      reason: 'nothing_to_change',
    });
  });

  it('a planned item in grams, and a quick add that only moves', () => {
    const planned: Extract<VoiceOperation, { kind: 'edit_planned_meal' }> = {
      kind: 'edit_planned_meal',
      mention: 'la cena del jueves',
      before: plannedItem(),
      food: RICE,
      doubtful: false,
      after: {
        localDate: '2026-11-27',
        mealType: 'dinner',
        portion: { kind: 'grams', grams: 300 },
        nutrients: { kcal: 390, proteinG: 8.1, carbsG: 84, fatG: 0.9, fiberG: 1.2 },
      },
    };
    expect(voiceMealChangePortion(planned)).toEqual({ kind: 'grams', grams: 300 });
    const back = editVoiceMealChange(planned, {
      portion: { kind: 'grams', grams: 200 },
      mealType: 'dinner',
    });
    expect(back).toEqual({ ok: false, reason: 'nothing_to_change' });

    const quick = loggedItem({
      foodId: null,
      servingId: null,
      servings: null,
      grams: null,
      inputMethod: 'quick_add',
    });
    const quickChange = { ...change, before: quick, food: null };
    expect(
      ok(editVoiceMealChange(quickChange, { portion: null, mealType: 'breakfast' })).after,
    ).toMatchObject({
      mealType: 'breakfast',
      portion: null,
    });
    expect(editVoiceMealChange(quickChange, { portion: plate(1), mealType: 'breakfast' })).toEqual({
      ok: false,
      reason: 'rules',
    });
  });

  it('refuses a portion above 2000 g', () => {
    expect(editVoiceMealChange(change, { portion: plate(10.5), mealType: 'lunch' })).toEqual({
      ok: false,
      reason: 'out_of_range',
    });
  });
});

describe('editVoiceWorkoutChange: the day, minutes and effort of a logged session (AC9, D24)', () => {
  const padel = workout({
    kind: 'sport',
    activity: 'padel',
    minutes: 60,
    sessionRpe: null,
    localDate: '2026-11-24',
  });
  const change: Extract<VoiceOperation, { kind: 'edit_activity' }> = {
    kind: 'edit_activity',
    mention: 'el pádel fue de 90 minutos',
    before: padel,
    after: { localDate: '2026-11-24', minutes: 90, sessionRpe: null },
  };

  it('offers today and the 7 days before, newest first', () => {
    expect(voiceChangeDays(TODAY)).toEqual([
      '2026-11-25',
      '2026-11-24',
      '2026-11-23',
      '2026-11-22',
      '2026-11-21',
      '2026-11-20',
      '2026-11-19',
      '2026-11-18',
    ]);
  });

  it('takes the new day, minutes and effort', () => {
    const next = ok(
      editVoiceWorkoutChange(change, { localDate: TODAY, minutes: 75, sessionRpe: 7 }, TODAY),
    );
    expect(next).toEqual({ ...change, after: { localDate: TODAY, minutes: 75, sessionRpe: 7 } });
  });

  it('a session put back as it was changes nothing', () => {
    expect(
      editVoiceWorkoutChange(
        change,
        { localDate: '2026-11-24', minutes: 60, sessionRpe: null },
        TODAY,
      ),
    ).toEqual({ ok: false, reason: 'nothing_to_change' });
  });

  it('refuses minutes or an effort out of range and a day out of reach, never clamped', () => {
    const at = (after: Partial<typeof change.after>) =>
      editVoiceWorkoutChange(change, { ...change.after, ...after }, TODAY);
    expect(at({ minutes: 0 })).toEqual({ ok: false, reason: 'out_of_range' });
    expect(at({ minutes: 1000 })).toEqual({ ok: false, reason: 'out_of_range' });
    expect(at({ minutes: 45.5 })).toEqual({ ok: false, reason: 'out_of_range' });
    expect(at({ sessionRpe: 11 })).toEqual({ ok: false, reason: 'out_of_range' });
    expect(at({ localDate: '2026-11-17' })).toEqual({ ok: false, reason: 'day_out_of_range' });
    expect(at({ localDate: '2026-11-26' })).toEqual({ ok: false, reason: 'day_out_of_range' });
  });
});

describe('voiceRecipeFromForm: the recipe form opened from the summary (AC8, AC15, D9)', () => {
  const recipe: Extract<VoiceOperation, { kind: 'create_recipe' }> = {
    kind: 'create_recipe',
    mention: 'receta de arroz para 2',
    name: 'Arroz',
    unit: 'g',
    servings: 2,
    servingsAssumed: true,
    totalQuantity: null,
    ingredients: [riceItem],
    perServing: { kcal: 130, proteinG: 2.7, carbsG: 28, fatG: 0.3, fiberG: 0.4 },
    problems: [],
    confirmations: [],
  };
  const form = (over: Partial<Parameters<typeof voiceRecipeFromForm>[1]> = {}) => ({
    name: 'Arroz',
    unit: 'g' as const,
    servings: 2,
    totalQuantity: null,
    ingredients: [{ food: RICE, portion: plate(1), from: 0 }],
    ...over,
  });

  it('keeps an ingredient as it was and computes one serving again', () => {
    const next = ok(voiceRecipeFromForm(recipe, form({ servings: 4, name: '  Arroz blanco ' })));
    expect(next.ingredients[0]).toBe(riceItem);
    expect(next.perServing.kcal).toBe(65);
    expect(next).toMatchObject({
      kind: 'create_recipe',
      mention: 'receta de arroz para 2',
      name: 'Arroz blanco',
      servings: 4,
      servingsAssumed: false,
      problems: [],
      confirmations: [],
    });
  });

  it('a changed portion keeps the words said; a food added names itself', () => {
    const next = ok(
      voiceRecipeFromForm(
        recipe,
        form({
          ingredients: [
            { food: RICE, portion: plate(2), from: 0 },
            { food: breadItem.food, portion: { kind: 'grams', grams: 1500 }, from: null },
          ],
        }),
      ),
    );
    expect(next.ingredients[0]).toMatchObject({
      mention: 'arroz',
      quantityAssumed: false,
      nutrients: expect.objectContaining({ kcal: 520 }),
    });
    expect(next.ingredients[1]).toMatchObject({
      mention: 'Pan',
      quantityAssumed: false,
      doubtful: true,
    });
  });

  it('asks again what the new values ask (spec 020 AC12)', () => {
    const next = ok(voiceRecipeFromForm(recipe, form({ totalQuantity: 50 })));
    expect(next.totalQuantity).toBe(50);
    expect(next.confirmations).toEqual(['total_quantity']);
    expect(ok(voiceRecipeFromForm(recipe, form({ unit: 'ml' }))).unit).toBe('ml');
  });

  it('refuses what the recipe form refuses, never clamped', () => {
    const asRecipe = { ...RICE, recipe: { servings: 2, ingredients: 2, totalQuantity: null } };
    expect(
      voiceRecipeFromForm(
        recipe,
        form({ ingredients: [{ food: asRecipe, portion: plate(1), from: null }] }),
      ),
    ).toEqual({ ok: false, reason: 'rules' });
    expect(voiceRecipeFromForm(recipe, form({ ingredients: [] }))).toEqual({
      ok: false,
      reason: 'missing_values',
    });
    expect(voiceRecipeFromForm(recipe, form({ name: '  ' }))).toEqual({
      ok: false,
      reason: 'missing_values',
    });
    for (const over of [{ servings: 0 }, { servings: 21 }, { totalQuantity: 0 }]) {
      expect(voiceRecipeFromForm(recipe, form(over))).toEqual({
        ok: false,
        reason: 'out_of_range',
      });
    }
    expect(
      voiceRecipeFromForm(
        recipe,
        form({ ingredients: [{ food: RICE, portion: plate(10.5), from: 0 }] }),
      ),
    ).toEqual({ ok: false, reason: 'out_of_range' });
  });
});
