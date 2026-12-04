import { describe, expect, it } from 'vitest';
import { CONSENT_VERSION } from './privacy';
import {
  VOICE_COMMAND_LIMITS,
  VOICE_CONFIRM_WORDS,
  VOICE_OPERATION_KINDS,
  VoiceCommandRequestSchema,
  VoiceCommandResponseSchema,
  VoiceOperationSchema,
  VoiceReadingSchema,
  VoiceScreenKeySchema,
} from './voice';

const request = {
  text: 'he cenado salmón con patatas',
  inputMode: 'voice',
  localDate: '2026-12-04',
  localTime: '21:30',
};

const food = {
  id: '11111111-1111-4111-8111-111111111111',
  key: 'salmon',
  name: 'Salmón a la plancha',
  per100g: { kcal: 208, proteinG: 20, carbsG: 0, fatG: 13, fiberG: 0 },
  servings: [],
  source: 'bedca',
  origin: 'catalog',
  unit: 'g',
  brand: null,
  barcode: null,
  allergens: [],
  traces: [],
  sourceUrl: null,
  energyMismatch: false,
  density: null,
  recipe: null,
} as const;

const logMeal = {
  kind: 'log_meal_items',
  mention: 'salmón',
  localDate: '2026-12-04',
  mealType: 'dinner',
  items: [
    {
      food,
      portion: { kind: 'grams', grams: 150 },
      mention: 'salmón',
      quantityAssumed: true,
      doubtful: false,
      nutrients: { kcal: 312, proteinG: 30, carbsG: 0, fatG: 19.5, fiberG: 0 },
    },
  ],
} as const;

describe('VoiceCommandRequestSchema (spec 021 AC2, AC20)', () => {
  it('accepts a command and defaults the locale to es', () => {
    expect(VoiceCommandRequestSchema.parse(request)).toEqual({ ...request, locale: 'es' });
  });

  it('trims the text and keeps it within 3–500 characters', () => {
    expect(VoiceCommandRequestSchema.parse({ ...request, text: '  borra el café  ' }).text).toBe(
      'borra el café',
    );
    expect(VoiceCommandRequestSchema.safeParse({ ...request, text: ' sí ' }).success).toBe(false);
    const long = 'x'.repeat(VOICE_COMMAND_LIMITS.textMax + 1);
    expect(VoiceCommandRequestSchema.safeParse({ ...request, text: long }).success).toBe(false);
  });

  it('needs the input mode, the date and a clock time', () => {
    expect(VoiceCommandRequestSchema.safeParse({ ...request, inputMode: 'audio' }).success).toBe(
      false,
    );
    expect(VoiceCommandRequestSchema.safeParse({ ...request, localTime: '9:30' }).success).toBe(
      false,
    );
    expect(VoiceCommandRequestSchema.safeParse({ ...request, localTime: '24:00' }).success).toBe(
      false,
    );
    expect(VoiceCommandRequestSchema.safeParse({ text: request.text }).success).toBe(false);
  });
});

describe('VoiceReadingSchema (the model output)', () => {
  it('accepts refs and out-of-range numbers: core checks them (AC14)', () => {
    const reading = {
      kind: 'operations',
      screen: null,
      unclearReason: null,
      painMentioned: false,
      signals: [],
      operations: [
        {
          op: 'log_meal',
          mention: 'dos huevos',
          dayOffset: -1,
          mealType: null,
          foods: [
            {
              mention: 'dos huevos',
              foodRef: 'f1',
              servingRef: 'f1s1',
              servings: 2,
              grams: null,
              quantityAssumed: false,
            },
          ],
        },
        {
          op: 'edit_meal_item',
          mention: 'el pollo a 5000 g',
          itemRefs: ['m1', 'm2'],
          dayOffset: null,
          mealType: null,
          servingRef: null,
          servings: null,
          grams: 5000,
        },
      ],
    };
    expect(VoiceReadingSchema.parse(reading)).toEqual(reading);
  });

  it('refuses an operation the model is not offered', () => {
    const reading = {
      kind: 'operations',
      screen: null,
      unclearReason: null,
      painMentioned: false,
      signals: [],
      operations: [{ op: 'delete_account', mention: 'borra mi cuenta' }],
    };
    expect(VoiceReadingSchema.safeParse(reading).success).toBe(false);
  });
});

describe('VoiceOperationSchema (AC11, AC14)', () => {
  it('has no kind for a sensitive action', () => {
    const sensitive =
      /account|export|consent|sign_?out|email|password|safety|numbers|soft_stop|professional|link/;
    expect(VOICE_OPERATION_KINDS.filter((kind) => sensitive.test(kind))).toEqual([]);
  });

  it('accepts a meal to log with its computed snapshot', () => {
    expect(VoiceOperationSchema.parse(logMeal)).toEqual(logMeal);
  });

  it('refuses a meal without items and a portion above 2000 g', () => {
    expect(VoiceOperationSchema.safeParse({ ...logMeal, items: [] }).success).toBe(false);
    const big = { ...logMeal.items[0], portion: { kind: 'grams', grams: 2001 } };
    expect(VoiceOperationSchema.safeParse({ ...logMeal, items: [big] }).success).toBe(false);
  });
});

describe('VoiceCommandResponseSchema (AC4)', () => {
  it('accepts every status', () => {
    const replies = [
      { status: 'draft', operations: [logMeal], candidates: [], dropped: [], painMentioned: false },
      { status: 'navigate', screen: 'privacy' },
      { status: 'question', text: '¿cuánta proteína me queda?' },
      { status: 'unclear', reason: 'not_a_command' },
      { status: 'safety', kind: 'crisis', flagsChanged: true },
    ];
    for (const reply of replies) expect(VoiceCommandResponseSchema.parse(reply)).toEqual(reply);
  });

  it('keeps a draft within 10 operations and a choice within 2–5 options', () => {
    const many = Array.from({ length: VOICE_COMMAND_LIMITS.operationsMax + 1 }, () => logMeal);
    expect(
      VoiceCommandResponseSchema.safeParse({
        status: 'draft',
        operations: many,
        candidates: [],
        dropped: [],
        painMentioned: false,
      }).success,
    ).toBe(false);
    const choice = (n: number) => ({
      status: 'draft',
      operations: [],
      candidates: [{ mention: 'el café', options: Array.from({ length: n }, () => logMeal) }],
      dropped: [],
      painMentioned: false,
    });
    expect(VoiceCommandResponseSchema.safeParse(choice(1)).success).toBe(false);
    expect(VoiceCommandResponseSchema.safeParse(choice(2)).success).toBe(true);
    expect(VoiceCommandResponseSchema.safeParse(choice(6)).success).toBe(false);
  });

  it('opens only a screen of the list', () => {
    expect(VoiceScreenKeySchema.safeParse('privacy').success).toBe(true);
    expect(VoiceScreenKeySchema.safeParse('delete_account').success).toBe(false);
  });
});

describe('voice commands and the consent (AC17, AC21)', () => {
  it('asks the consent again for voice commands', () => {
    expect(CONSENT_VERSION).toBe('2026-12-v12');
  });

  it('lists yes and no words in both languages, never the same word for both', () => {
    for (const words of Object.values(VOICE_CONFIRM_WORDS)) {
      expect(words.yes.length).toBeGreaterThan(0);
      expect(words.no.length).toBeGreaterThan(0);
      expect(words.yes.filter((w) => (words.no as readonly string[]).includes(w))).toEqual([]);
    }
  });
});
