import { describe, expect, it } from 'vitest';
import { AssistantContextRefSchema } from './assistant';
import { CONSENT_VERSION } from './consent-version';
import { CappedFeatureSchema, PremiumFeatureSchema } from './entitlements';
import { ApiErrorCodeSchema } from './errors';
import {
  ExportedMemorySchema,
  MEMORY_LIMITS,
  MemoryDecisionSchema,
  MemoryListQuerySchema,
  MemoryPatternDecisionSchema,
  MemoryPatternSchema,
  MemoryPointerSchema,
  MemoryProposeRequestSchema,
  MemoryReadingSchema,
  MemorySchema,
  MemoryUpdateSchema,
} from './memory';

const memory = {
  id: '7b0c2a52-6a55-4c5e-9a0e-0d5a4a1f3c11',
  category: 'training',
  text: 'No le gusta la prensa',
  source: 'workout_program',
  status: 'active',
  edited: false,
  createdAt: '2026-12-22T10:00:00.000Z',
  decidedAt: '2026-12-22T10:01:00.000Z',
};
const day = { today: '2026-12-22', timeZone: 'Europe/Madrid' };

describe('a memory (spec 032)', () => {
  it('is one line of 1 to 120 characters', () => {
    expect(MemorySchema.parse(memory)).toEqual(memory);
    expect(MemoryUpdateSchema.parse({ text: '  Cena pronto ' }).text).toBe('Cena pronto');
    for (const text of ['', '   ', 'x'.repeat(MEMORY_LIMITS.textMax + 1), 'uno\ndos']) {
      expect(MemoryUpdateSchema.safeParse({ text }).success, JSON.stringify(text)).toBe(false);
    }
  });

  it('is never listed once dismissed, and is exported without its text (AC8, AC18)', () => {
    const dismissed = { ...memory, status: 'dismissed', text: null };
    expect(MemorySchema.safeParse(dismissed).success).toBe(false);
    expect(ExportedMemorySchema.parse(dismissed)).toEqual(dismissed);
  });
});

describe('proposals and decisions (spec 032)', () => {
  it('takes a sentence of a feature, never a pattern', () => {
    const request = { text: 'No me gusta la prensa', source: 'assistant', locale: 'es' };
    expect(MemoryProposeRequestSchema.parse(request)).toEqual(request);
    expect(MemoryProposeRequestSchema.safeParse({ ...request, source: 'pattern' }).success).toBe(
      false,
    );
    const long = 'x'.repeat(MEMORY_LIMITS.sentenceMax + 1);
    expect(MemoryProposeRequestSchema.safeParse({ ...request, text: long }).success).toBe(false);
  });

  it('remembers with an optional edit, or dismisses (AC8)', () => {
    expect(MemoryDecisionSchema.safeParse({ decision: 'remember' }).success).toBe(true);
    expect(
      MemoryDecisionSchema.safeParse({ decision: 'remember', text: 'Cena tarde' }).success,
    ).toBe(true);
    expect(MemoryDecisionSchema.safeParse({ decision: 'remember', text: '' }).success).toBe(false);
    expect(MemoryDecisionSchema.safeParse({ decision: 'archive' }).success).toBe(false);
  });

  it('needs the wording to remember a pattern, not to dismiss it', () => {
    const base = { patternKey: 'training_time:evening', ...day };
    expect(MemoryPatternDecisionSchema.safeParse({ ...base, decision: 'dismiss' }).success).toBe(
      true,
    );
    expect(MemoryPatternDecisionSchema.safeParse({ ...base, decision: 'remember' }).success).toBe(
      false,
    );
  });

  it('points to a field without repeating the text (AC4)', () => {
    expect(MemoryPointerSchema.parse({ target: 'profile', text: 'alergia' })).toEqual({
      target: 'profile',
    });
  });

  it('accepts only a known time zone', () => {
    expect(MemoryListQuerySchema.parse(day)).toEqual(day);
    expect(MemoryListQuerySchema.safeParse({ ...day, timeZone: 'Mars/Base' }).success).toBe(false);
  });

  it('knows the three patterns (AC5)', () => {
    const patterns = [
      {
        kind: 'usual_food',
        key: 'usual_food:breakfast:1',
        mealType: 'breakfast',
        foodName: 'Avena',
      },
      { kind: 'training_time', key: 'training_time:evening', part: 'evening' },
      { kind: 'training_days', key: 'training_days:1-3', weekdays: [1, 3] },
    ];
    for (const pattern of patterns) expect(MemoryPatternSchema.parse(pattern)).toEqual(pattern);
  });
});

describe('the model reading (spec 032 AC4)', () => {
  it('keeps a long text for core to refuse, and only the known kinds', () => {
    const items = [{ kind: 'food', text: 'x'.repeat(500) }];
    expect(MemoryReadingSchema.parse({ items })).toEqual({ items });
    expect(MemoryReadingSchema.safeParse({ items: [{ kind: 'health', text: 'a' }] }).success).toBe(
      false,
    );
  });
});

describe('what the memory adds elsewhere (spec 032)', () => {
  it('is a standard capped feature, a source of an answer, two error codes and a new consent', () => {
    expect(CappedFeatureSchema.options).toContain('memory');
    expect(PremiumFeatureSchema.options).not.toContain('memory');
    expect(AssistantContextRefSchema.options).toContain('memory');
    expect(ApiErrorCodeSchema.options).toEqual(
      expect.arrayContaining(['memory_limit', 'memory_not_allowed']),
    );
    expect(CONSENT_VERSION).toBe('2026-12-v20');
  });
});
