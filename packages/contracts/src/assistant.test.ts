import { describe, expect, it } from 'vitest';
import {
  ASSISTANT_LIMITS,
  AssistantAskRequestSchema,
  AssistantAskResponseSchema,
  AssistantReadingSchema,
  GuidelinePassageIdSchema,
} from './assistant';
import { CappedFeatureSchema } from './entitlements';

const request = { question: '¿Por qué tengo este objetivo?', today: '2026-11-26' };

describe('AssistantAskRequestSchema (spec 015 AC2, AC4)', () => {
  it('accepts a question and defaults the history, the topic and the locale', () => {
    expect(AssistantAskRequestSchema.parse(request)).toEqual({
      ...request,
      history: [],
      topic: null,
      locale: 'es',
    });
  });

  it('trims the question and keeps it within 2–500 characters', () => {
    expect(AssistantAskRequestSchema.parse({ ...request, question: '  ¿y? ' }).question).toBe(
      '¿y?',
    );
    expect(AssistantAskRequestSchema.safeParse({ ...request, question: ' a ' }).success).toBe(
      false,
    );
    const long = 'x'.repeat(ASSISTANT_LIMITS.questionMax + 1);
    expect(AssistantAskRequestSchema.safeParse({ ...request, question: long }).success).toBe(false);
  });

  it('takes at most 3 exchanges of history, each bounded', () => {
    const exchange = { question: '¿Cuánta proteína?', answer: 'Entre 1,4 y 2 g por kg.' };
    expect(
      AssistantAskRequestSchema.safeParse({ ...request, history: [exchange, exchange, exchange] })
        .success,
    ).toBe(true);
    expect(
      AssistantAskRequestSchema.safeParse({
        ...request,
        history: [exchange, exchange, exchange, exchange],
      }).success,
    ).toBe(false);
    const longAnswer = { ...exchange, answer: 'x'.repeat(ASSISTANT_LIMITS.historyAnswerMax + 1) };
    expect(AssistantAskRequestSchema.safeParse({ ...request, history: [longAnswer] }).success).toBe(
      false,
    );
  });

  it('needs the date and accepts only the known topics', () => {
    expect(AssistantAskRequestSchema.safeParse({ question: request.question }).success).toBe(false);
    expect(AssistantAskRequestSchema.safeParse({ ...request, topic: 'review' }).success).toBe(true);
    expect(AssistantAskRequestSchema.safeParse({ ...request, topic: 'plans' }).success).toBe(false);
  });
});

describe('AssistantReadingSchema (spec 015 AC6)', () => {
  it('keeps unknown passage ids and refs for core to refuse (AC7)', () => {
    const reading = {
      kind: 'answer',
      text: 'Tu objetivo sale de tu gasto estimado.',
      passageIds: ['g-unknown-99', 'not-an-id'],
      contextRefs: ['targets', 'nope'],
      signals: [],
      dataEntry: null,
    };
    expect(AssistantReadingSchema.parse(reading)).toEqual(reading);
  });

  it('accepts only the known signals', () => {
    const base = { kind: 'medical', text: '', passageIds: [], contextRefs: [], dataEntry: null };
    expect(AssistantReadingSchema.safeParse({ ...base, signals: ['injury'] }).success).toBe(true);
    expect(AssistantReadingSchema.safeParse({ ...base, signals: ['sadness'] }).success).toBe(false);
  });
});

describe('AssistantAskResponseSchema (spec 015 AC3, AC11, AC15)', () => {
  const reply = {
    kind: 'answer',
    text: 'Tu objetivo es tu gasto menos un 20 %.',
    citations: [{ passageId: 'g-energy-01', sourceId: 'mifflin_1990' }],
    contextRefs: ['targets'],
    notices: [],
    actions: [],
    flagsChanged: false,
    remainingToday: 19,
  };

  it('accepts an answer with its sources', () => {
    expect(AssistantAskResponseSchema.parse(reply)).toEqual(reply);
  });

  it('accepts a fixed reply without text', () => {
    const support = { ...reply, kind: 'support', text: null, citations: [], flagsChanged: true };
    expect(AssistantAskResponseSchema.parse(support)).toEqual(support);
  });

  it('refuses an answer over 700 characters and an unknown source', () => {
    const long = { ...reply, text: 'x'.repeat(ASSISTANT_LIMITS.answerMax + 1) };
    expect(AssistantAskResponseSchema.safeParse(long).success).toBe(false);
    const unknown = { ...reply, citations: [{ passageId: 'g-energy-01', sourceId: 'blog' }] };
    expect(AssistantAskResponseSchema.safeParse(unknown).success).toBe(false);
  });
});

describe('guideline passage ids (spec 015 AC19)', () => {
  it('are g-<topic>-<two digits>', () => {
    expect(GuidelinePassageIdSchema.safeParse('g-protein-01').success).toBe(true);
    expect(GuidelinePassageIdSchema.safeParse('g-protein-1').success).toBe(false);
    expect(GuidelinePassageIdSchema.safeParse('protein-01').success).toBe(false);
  });
});

describe('the assistant cap (spec 015 AC15)', () => {
  it('is a capped feature', () => {
    expect(CappedFeatureSchema.options).toContain('assistant');
  });
});
