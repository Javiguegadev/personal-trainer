import { describe, expect, it } from 'vitest';
import {
  ASSISTANT_LIMITS,
  AssistantAskRequestSchema,
  AssistantAskResponseSchema,
  AssistantReadingSchema,
  AssistantStreamEventSchema,
  COACH_LIMITS,
} from './assistant';
import {
  CoachReadingSchema,
  CoachSearchExercisesInputSchema,
  CoachSearchFoodsInputSchema,
  GetUserStatsInputSchema,
  UserStatsSchema,
} from './coach';
import { CONSENT_VERSION } from './consent-version';
import { PREMIUM_LIMITS } from './entitlements';

const id = '00000000-0000-4000-8000-000000000001';

const reply = {
  kind: 'answer',
  text: 'Tu press de banca ha subido.',
  citations: [{ passageId: 'g-volume-01', sourceId: 'schoenfeld_volume_2017' }],
  contextRefs: ['history'],
  notices: ['caution'],
  actions: ['open_menu'],
  flagsChanged: false,
  remainingToday: 20,
};
const coach = {
  answered: true,
  unavailable: null,
  remainingToday: 4,
  foods: [{ id, name: 'Lentejas cocidas' }],
  exercises: [],
};

describe('the coach in the request and the reply (spec 033)', () => {
  it('is off unless the app asks for it, so an older build keeps the assistant (AC4)', () => {
    const request = { question: '¿He mejorado?', today: '2026-12-22' };
    expect(AssistantAskRequestSchema.parse(request).coach).toBe(false);
    expect(AssistantAskRequestSchema.parse({ ...request, coach: true }).coach).toBe(true);
  });

  it('adds the coach to a reply, with v2 citations; a reply without it still reads', () => {
    expect(AssistantAskResponseSchema.parse({ ...reply, coach })).toEqual({ ...reply, coach });
    expect(AssistantAskResponseSchema.parse(reply).coach).toBeUndefined();
  });

  it('names at most 3 foods or exercises and says why the assistant answered (AC2)', () => {
    const foods = Array.from({ length: 4 }, () => coach.foods[0]);
    const parse = (over: object) =>
      AssistantAskResponseSchema.safeParse({ ...reply, coach: { ...coach, ...over } }).success;
    expect(parse({ foods })).toBe(false);
    expect(parse({ answered: false, unavailable: 'cap' })).toBe(true);
    expect(parse({ answered: false, unavailable: 'flags' })).toBe(false);
  });

  it('streams its steps and longer answers, which fit in the history (AC12, AC15)', () => {
    const event = (value: object) => AssistantStreamEventSchema.safeParse(value).success;
    expect(event({ type: 'step', step: 'stats' })).toBe(true);
    expect(event({ type: 'step', step: 'thinking' })).toBe(false);
    const text = (length: number) => ({ ...reply, text: 'x'.repeat(length) });
    expect(AssistantAskResponseSchema.safeParse(text(COACH_LIMITS.answerMax)).success).toBe(true);
    expect(AssistantAskResponseSchema.safeParse(text(COACH_LIMITS.answerMax + 1)).success).toBe(
      false,
    );
    expect(COACH_LIMITS.answerMax).toBeLessThanOrEqual(ASSISTANT_LIMITS.historyAnswerMax);
  });

  it('has its own daily caps and a new consent (AC5, AC20)', () => {
    expect(PREMIUM_LIMITS.coachPerDay).toEqual({ beta_premium: 5, beta_lab: 10 });
    expect(CONSENT_VERSION).toBe('2026-12-v22');
  });
});

describe('the inputs of the coach tools (spec 033 AC10)', () => {
  it('get_user_stats: a topic, 1 to 12 weeks, and a name for an exercise', () => {
    const ok = (value: object) => GetUserStatsInputSchema.safeParse(value).success;
    expect(ok({ topic: 'food' })).toBe(true);
    expect(ok({ topic: 'weight', weeks: 12, exercise: null })).toBe(true);
    expect(ok({ topic: 'weight', weeks: 13 })).toBe(false);
    expect(ok({ topic: 'exercise' })).toBe(false);
    expect(ok({ topic: 'exercise', exercise: 'sentadilla' })).toBe(true);
    expect(ok({ topic: 'notes' })).toBe(false);
  });

  it('the searches need something to look for, and foods never rank by kcal', () => {
    const foods = (value: object) => CoachSearchFoodsInputSchema.safeParse(value).success;
    expect(foods({ nutrient: 'protein' })).toBe(true);
    expect(foods({ nutrient: 'kcal' })).toBe(false);
    expect(foods({ query: null, nutrient: null })).toBe(false);
    const exercises = (value: object) => CoachSearchExercisesInputSchema.safeParse(value).success;
    expect(exercises({ muscle: 'chest' })).toBe(true);
    expect(exercises({ alternativeTo: 'press de banca' })).toBe(true);
    expect(exercises({})).toBe(false);
  });
});

describe('UserStatsSchema (spec 033 AC6, AC7)', () => {
  const nutrients = { kcal: 2100, proteinG: 120, carbsG: 230, fatG: 70, fiberG: 25 };
  const week = { weekStart: '2026-12-14', current: false };

  it('reads a comparison whose kcal change is hidden', () => {
    const stats = {
      topic: 'food',
      status: 'ok',
      weeks: [{ ...week, daysLogged: 6, complete: true, average: nutrients }],
      currentTargets: nutrients,
      comparison: {
        blockWeeks: 4,
        weeksApart: 8,
        first: nutrients,
        last: nutrients,
        change: { ...nutrients, kcal: null },
      },
    };
    expect(UserStatsSchema.parse(stats)).toEqual(stats);
  });

  it('reads an exercise in pounds, and one that is not in the log', () => {
    const lb = { value: 135, unit: 'lb' };
    const stats = {
      topic: 'exercise',
      status: 'ok',
      name: 'Press de banca',
      weeks: [
        { ...week, sessions: 2, best: { weight: lb, reps: 8, durationS: null }, oneRepMax: lb },
      ],
      comparison: null,
      recordOneRepMax: lb,
    };
    expect(UserStatsSchema.parse(stats)).toEqual(stats);
    const none = {
      ...stats,
      status: 'not_available',
      name: null,
      weeks: [],
      recordOneRepMax: null,
    };
    expect(UserStatsSchema.parse(none)).toEqual(none);
  });
});

describe('CoachReadingSchema (spec 033 AC12)', () => {
  it('writes every fact before the text and the language last, as the assistant (spec 019)', () => {
    const keys = Object.keys(CoachReadingSchema.shape);
    expect(keys.slice(-2)).toEqual(['text', 'language']);
    for (const key of Object.keys(AssistantReadingSchema.shape)) expect(keys).toContain(key);
  });
});
