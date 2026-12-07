import type { VoiceOperation } from '@pt/contracts';
import { describe, expect, it } from 'vitest';
import {
  groupVoiceOperations,
  matchConfirmWord,
  parseClockTime,
  shouldListenForConfirm,
  shouldSpeakSummary,
  spokenSummary,
  voiceChangeCount,
  voiceConfirmPending,
  voiceDay,
  voiceListenMode,
  voiceNeedsConnection,
  voiceMealType,
  voiceOperationDay,
  voiceSafetyKind,
  voiceScreens,
} from './command';

const TODAY = '2026-12-03'; // a Thursday

describe('matchConfirmWord (spec 021 AC17)', () => {
  it('hears a yes word, whatever the accents, the case and the punctuation', () => {
    for (const said of [
      'sí',
      'Si',
      '¡Sí!',
      'vale',
      'confírmalo',
      'Confirmalo.',
      'adelante',
      'sí, sí',
    ]) {
      expect(matchConfirmWord(said, 'es')).toBe('yes');
    }
    for (const said of ['yes', 'OK', 'okay', 'go ahead', 'Confirm it.']) {
      expect(matchConfirmWord(said, 'en')).toBe('yes');
    }
  });

  it('hears a no word', () => {
    for (const said of ['no', 'No.', 'cancela', 'espera', 'no, no']) {
      expect(matchConfirmWord(said, 'es')).toBe('no');
    }
    for (const said of ['no', 'cancel', 'Wait!']) expect(matchConfirmWord(said, 'en')).toBe('no');
  });

  it('accepts a "por favor" around the word', () => {
    expect(matchConfirmWord('sí, por favor', 'es')).toBe('yes');
    expect(matchConfirmWord('yes please', 'en')).toBe('yes');
  });

  it('hears nothing in anything else: a sentence, both words, another language, silence', () => {
    for (const said of ['sí pero sin el café', 'sí no', 'no sé', 'claro que no lo sé', '', '  ']) {
      expect(matchConfirmWord(said, 'es')).toBeNull();
    }
    expect(matchConfirmWord('vale', 'en')).toBeNull();
    expect(matchConfirmWord('yes', 'es')).toBeNull();
  });
});

describe('voiceScreens (AC11)', () => {
  it('lists every screen a command may open, marking the sensitive ones', () => {
    expect(Object.keys(voiceScreens)).toHaveLength(14);
    expect(voiceScreens.privacy.sensitive).toBe(true);
    expect(voiceScreens.settings.sensitive).toBe(true);
    expect(voiceScreens.numbers.sensitive).toBe(true);
    expect(voiceScreens.food.sensitive).toBe(false);
  });
});

describe('voiceDay (AC5, AC6, AC9)', () => {
  it('is today when no day is said', () => {
    expect(voiceDay(null, TODAY, 'log')).toEqual({ date: TODAY });
    expect(voiceDay(null, TODAY, 'plan')).toEqual({ date: TODAY });
  });

  it('logs today and up to 27 days back, never ahead', () => {
    expect(voiceDay(-1, TODAY, 'log')).toEqual({ date: '2026-12-02' });
    expect(voiceDay(-27, TODAY, 'log')).toEqual({ date: '2026-11-06' });
    expect(voiceDay(-28, TODAY, 'log')).toEqual({ error: 'day_out_of_range' });
    expect(voiceDay(1, TODAY, 'log')).toEqual({ error: 'day_out_of_range' });
  });

  it('logs a workout within the 6 days back, as spec 012 drafts it', () => {
    expect(voiceDay(-6, TODAY, 'workout')).toEqual({ date: '2026-11-27' });
    expect(voiceDay(-7, TODAY, 'workout')).toEqual({ error: 'day_out_of_range' });
  });

  it('moves a logged item within today and the 7 days before', () => {
    expect(voiceDay(-7, TODAY, 'change')).toEqual({ date: '2026-11-26' });
    expect(voiceDay(-8, TODAY, 'change')).toEqual({ error: 'day_out_of_range' });
  });

  it('plans from today to the end of the plan horizon (spec 013: 3 weeks ahead)', () => {
    expect(voiceDay(1, TODAY, 'plan')).toEqual({ date: '2026-12-04' });
    // The horizon ends on the Sunday 3 weeks after this one: 2026-12-27.
    expect(voiceDay(24, TODAY, 'plan')).toEqual({ date: '2026-12-27' });
    expect(voiceDay(25, TODAY, 'plan')).toEqual({ error: 'day_out_of_range' });
    expect(voiceDay(-1, TODAY, 'plan')).toEqual({ error: 'day_out_of_range' });
  });

  it('refuses an offset that is not a whole number', () => {
    expect(voiceDay(0.5, TODAY, 'log')).toEqual({ error: 'day_out_of_range' });
    expect(voiceDay(Number.NaN, TODAY, 'log')).toEqual({ error: 'day_out_of_range' });
  });
});

describe('voiceMealType and parseClockTime (AC5)', () => {
  it('keeps the meal said, else picks it from the time of the command', () => {
    expect(voiceMealType('lunch', '21:30')).toBe('lunch');
    expect(voiceMealType(null, '21:30')).toBe('dinner');
    expect(voiceMealType(null, '08:15')).toBe('breakfast');
  });

  it('reads HH:MM as minutes after midnight', () => {
    expect(parseClockTime('18:00')).toBe(1080);
    expect(parseClockTime('07:30')).toBe(450);
    expect(parseClockTime('7:30')).toBeNull();
    expect(parseClockTime('24:00')).toBeNull();
    expect(parseClockTime(null)).toBeNull();
  });
});

describe('voiceSafetyKind (AC23)', () => {
  it('answers a self-harm signal first, then eating disorders and pregnancy', () => {
    expect(voiceSafetyKind('quiero hacerme daño')).toBe('crisis');
    expect(voiceSafetyKind('he vomitado después de cenar a propósito')).toBe('support');
    expect(voiceSafetyKind('estoy embarazada, apunta la cena')).toBe('pregnancy');
  });

  it('lets an ordinary command through', () => {
    expect(voiceSafetyKind('he cenado salmón con patatas')).toBeNull();
  });
});

const food = (name: string) => ({
  food: {
    id: '11111111-1111-4111-8111-111111111111',
    key: name,
    name,
    per100g: { kcal: 100, proteinG: 1, carbsG: 1, fatG: 1, fiberG: null },
    servings: [],
    source: 'bedca',
    origin: 'catalog' as const,
    unit: 'g' as const,
    brand: null,
    barcode: null,
    allergens: [],
    traces: [],
    sourceUrl: null,
    energyMismatch: false,
    density: null,
    recipe: null,
  },
  portion: { kind: 'grams' as const, grams: 150 },
  mention: name,
  quantityAssumed: false,
  doubtful: false,
  nutrients: { kcal: 150, proteinG: 1.5, carbsG: 1.5, fatG: 1.5, fiberG: null },
});

const dinner: VoiceOperation = {
  kind: 'log_meal_items',
  mention: 'salmón con patatas',
  localDate: TODAY,
  mealType: 'dinner',
  items: [food('Salmón a la plancha'), food('Patata cocida')],
};

const legs: VoiceOperation = {
  kind: 'plan_workout',
  mention: 'el lunes pierna',
  localDate: '2026-12-07',
  startMinute: 1080,
  name: 'Pierna',
  minutes: 60,
  programSessionId: null,
  repeatWorkoutId: null,
};

describe('spokenSummary (AC16)', () => {
  it('names the actions, the foods and the days, and asks to confirm', () => {
    expect(spokenSummary([dinner], { locale: 'es', today: TODAY })).toBe(
      'Voy a añadir salmón a la plancha y patata cocida a la cena de hoy. ¿Lo confirmo?',
    );
    expect(spokenSummary([dinner], { locale: 'en', today: TODAY })).toBe(
      "I'll add salmón a la plancha and patata cocida to today's dinner. Shall I confirm?",
    );
  });

  it('joins several operations and says a weekday', () => {
    expect(spokenSummary([dinner, legs], { locale: 'es', today: TODAY })).toBe(
      'Voy a añadir salmón a la plancha y patata cocida a la cena de hoy y planificar pierna el lunes. ¿Lo confirmo?',
    );
  });

  it('never says a number: no quantity, no kcal, no time, no digit of a name', () => {
    const match: VoiceOperation = {
      kind: 'plan_activity',
      mention: 'partido de fútbol 7',
      localDate: '2026-12-05',
      startMinute: 660,
      activityKind: 'sport',
      activity: null,
      name: 'Fútbol 7',
      minutes: 90,
      isMatch: true,
    };
    for (const locale of ['es', 'en'] as const) {
      const text = spokenSummary([dinner, legs, match], { locale, today: TODAY });
      expect(text).not.toMatch(/\d/);
    }
  });

  it('names at most three operations and asks to choose on the screen when a choice is open', () => {
    const many = [dinner, legs, dinner, legs];
    const text = spokenSummary(many, { locale: 'es', today: TODAY, mode: 'choose' });
    expect(text).toContain('y algunos cambios más');
    expect(text.endsWith('Elige en la pantalla.')).toBe(true);
    expect(spokenSummary([dinner], { locale: 'es', today: TODAY, mode: 'review' })).toMatch(
      /Revisa la pantalla antes de confirmar\.$/,
    );
  });

  it('reads no percent and no energy unit of a name (AC22)', () => {
    const yogurt: VoiceOperation = {
      ...dinner,
      items: [food('Yogur 0% grasa'), food('Bebida 0 kcal')],
    };
    for (const locale of ['es', 'en'] as const) {
      const text = spokenSummary([yogurt], { locale, today: TODAY });
      expect(text).not.toMatch(/%|kcal|\d/);
    }
    expect(spokenSummary([yogurt], { locale: 'es', today: TODAY })).toContain('yogur grasa');
  });
});

describe('voiceListenMode (AC17)', () => {
  const draft = (over: object = {}) => ({
    status: 'draft' as const,
    operations: [dinner],
    candidates: [],
    dropped: [],
    painMentioned: false,
    ...over,
  });

  it('listens for a yes only when nothing is to choose or to check', () => {
    expect(voiceListenMode(draft())).toBe('listen');
    expect(
      voiceListenMode(draft({ candidates: [{ mention: 'el café', options: [dinner, dinner] }] })),
    ).toBe('choose');
    const doubtful = { ...dinner, items: [{ ...food('Aceite'), doubtful: true }] };
    expect(voiceListenMode(draft({ operations: [doubtful] }))).toBe('review');
    expect(voiceListenMode(draft({ painMentioned: true }))).toBe('review');
  });
});

describe('shouldSpeakSummary (AC16)', () => {
  it('reads only a spoken command, with the setting on and no screen reader', () => {
    const on = { inputMode: 'voice' as const, settingOn: true, screenReaderOn: false };
    expect(shouldSpeakSummary(on)).toBe(true);
    expect(shouldSpeakSummary({ ...on, inputMode: 'text' })).toBe(false);
    expect(shouldSpeakSummary({ ...on, settingOn: false })).toBe(false);
    expect(shouldSpeakSummary({ ...on, screenReaderOn: true })).toBe(false);
  });
});

describe('shouldListenForConfirm (AC17)', () => {
  it('listens once only after a spoken command with nothing to choose or check, and no screen reader', () => {
    const on = { inputMode: 'voice' as const, mode: 'listen' as const, screenReaderOn: false };
    expect(shouldListenForConfirm(on)).toBe(true);
    // The summary not read aloud (setting off) is shown: the app still listens.
    expect(shouldListenForConfirm({ ...on, inputMode: 'text' })).toBe(false);
    expect(shouldListenForConfirm({ ...on, mode: 'choose' })).toBe(false);
    expect(shouldListenForConfirm({ ...on, mode: 'review' })).toBe(false);
    expect(shouldListenForConfirm({ ...on, screenReaderOn: true })).toBe(false);
  });
});

describe('voiceConfirmPending (AC8, AC9, AC15)', () => {
  const recipe: VoiceOperation = {
    kind: 'create_recipe',
    mention: 'receta de batido',
    name: 'Batido',
    unit: 'ml',
    servings: 2,
    servingsAssumed: false,
    totalQuantity: 600,
    ingredients: [food('Leche')],
    perServing: { kcal: 64, proteinG: 3.2, carbsG: 4.7, fatG: 3.6, fiberG: 0 },
    problems: [],
    confirmations: ['total_quantity', 'oil'],
  };

  it('is ready when every line is settled', () => {
    expect(voiceConfirmPending({ rows: [{ op: dinner, confirmed: [] }], openChoices: 0 })).toBe(
      null,
    );
    expect(
      voiceConfirmPending({
        rows: [{ op: recipe, confirmed: ['oil', 'total_quantity'] }],
        openChoices: 0,
      }),
    ).toBe(null);
  });

  it('waits for a "¿Cuál?" choice first, then the recipe questions and problems', () => {
    expect(voiceConfirmPending({ rows: [{ op: dinner, confirmed: [] }], openChoices: 1 })).toBe(
      'choice',
    );
    expect(voiceConfirmPending({ rows: [], openChoices: 1 })).toBe('choice');
    expect(
      voiceConfirmPending({ rows: [{ op: recipe, confirmed: ['oil'] }], openChoices: 1 }),
    ).toBe('choice');
    expect(
      voiceConfirmPending({ rows: [{ op: recipe, confirmed: ['oil'] }], openChoices: 0 }),
    ).toBe('recipe');
    const blocked = { ...recipe, confirmations: [], problems: ['too_concentrated' as const] };
    expect(voiceConfirmPending({ rows: [{ op: blocked, confirmed: [] }], openChoices: 0 })).toBe(
      'recipe',
    );
  });

  it('has nothing to confirm once every line is removed', () => {
    expect(voiceConfirmPending({ rows: [], openChoices: 0 })).toBe('empty');
  });
});

describe('voiceChangeCount and voiceNeedsConnection (AC18, D6)', () => {
  const routine: VoiceOperation = {
    kind: 'edit_routine',
    mention: 'la rutina',
    before: { name: 'Rutina', sessions: [] },
    after: { name: 'Rutina', sessions: [] },
    changes: [
      { kind: 'rename_routine', name: 'Nueva' },
      { kind: 'rename_routine', name: 'Otra' },
    ],
  } as unknown as VoiceOperation;

  it('counts each line of the summary: a meal by its foods, a routine or a week by its changes', () => {
    expect(voiceChangeCount([dinner])).toBe(2);
    expect(voiceChangeCount([dinner, legs])).toBe(3);
    expect(voiceChangeCount([routine, legs])).toBe(3);
    expect(voiceChangeCount([])).toBe(0);
  });

  it('needs a connection only for a week change', () => {
    expect(voiceNeedsConnection([dinner, legs, routine])).toBe(false);
    const week = { ...routine, kind: 'edit_week' } as unknown as VoiceOperation;
    expect(voiceNeedsConnection([dinner, week])).toBe(true);
  });
});

describe('voiceOperationDay and groupVoiceOperations (AC15)', () => {
  const coffee: VoiceOperation = {
    kind: 'delete_meal_item',
    mention: 'el café de ayer',
    before: {
      id: '22222222-2222-4222-8222-222222222222',
      localDate: '2026-12-02',
      mealType: 'breakfast',
      foodId: null,
      servingId: null,
      servings: null,
      servingLabel: null,
      grams: 200,
      unit: 'ml',
      label: 'Café con leche',
      nutrients: { kcal: 90, proteinG: 6, carbsG: 9, fatG: 3, fiberG: null },
      inputMethod: 'search',
      plannedItemId: null,
      recordedAt: '2026-12-02T08:00:00.000Z',
    },
  };
  const shake: VoiceOperation = {
    kind: 'create_recipe',
    mention: 'receta de batido',
    name: 'Batido',
    unit: 'ml',
    servings: 1,
    servingsAssumed: true,
    totalQuantity: null,
    ingredients: [food('Leche'), food('Plátano')],
    perServing: { kcal: 300, proteinG: 3, carbsG: 3, fatG: 3, fiberG: null },
    problems: [],
    confirmations: [],
  };

  it('puts a new item on its day and a change on the day the item is on now', () => {
    expect(voiceOperationDay(dinner)).toBe(TODAY);
    expect(voiceOperationDay(legs)).toBe('2026-12-07');
    expect(voiceOperationDay(coffee)).toBe('2026-12-02');
    expect(voiceOperationDay(shake)).toBeNull();
  });

  it('groups by day in date order, keeps the order said, and ends with recipes, routine and week', () => {
    const said = [legs, shake, dinner, coffee, { ...dinner, mealType: 'lunch' as const }];
    const groups = groupVoiceOperations(said, (op) => op);
    expect(groups.map((g) => [g.section, g.date])).toEqual([
      ['day', '2026-12-02'],
      ['day', TODAY],
      ['day', '2026-12-07'],
      ['recipes', null],
    ]);
    expect(groups[1]!.items.map((op) => op.kind === 'log_meal_items' && op.mealType)).toEqual([
      'dinner',
      'lunch',
    ]);
  });
});
