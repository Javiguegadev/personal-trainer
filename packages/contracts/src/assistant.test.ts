import { describe, expect, it } from 'vitest';
import {
  ASSISTANT_LIMITS,
  AssistantAskRequestSchema,
  AssistantAskResponseSchema,
  AssistantLabsResponseSchema,
  AssistantReadingSchema,
  AssistantStreamEventSchema,
  COACH_LIMITS,
} from './assistant';
import { CappedFeatureSchema } from './entitlements';
import { GuidelinePassageIdSchema } from './knowledge';

const request = { question: '¿Por qué tengo este objetivo?', today: '2026-11-26' };

describe('AssistantAskRequestSchema (spec 015 AC2, AC4)', () => {
  it('accepts a question and defaults the history, the topic, the locale and the thinking', () => {
    expect(AssistantAskRequestSchema.parse(request)).toEqual({
      ...request,
      history: [],
      topic: null,
      locale: 'es',
      thinking: 'adaptive',
      coach: false,
    });
  });

  it('takes the thinking switch of a listed account (spec 019 AC14)', () => {
    expect(AssistantAskRequestSchema.parse({ ...request, thinking: 'off' }).thinking).toBe('off');
    expect(AssistantAskRequestSchema.safeParse({ ...request, thinking: 'none' }).success).toBe(
      false,
    );
    expect(AssistantLabsResponseSchema.parse({ thinkingSwitch: true })).toEqual({
      thinkingSwitch: true,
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
      language: 'es',
    };
    expect(AssistantReadingSchema.parse(reading)).toEqual(reading);
  });

  it('puts the kind, the signals and the citations before the text, and the language after (spec 019)', () => {
    // The model writes the fields in the schema's order: the facts before the text, and one field
    // after it, so the model closes the text before closing its JSON (eval 2026-12-08).
    expect(Object.keys(AssistantReadingSchema.shape)).toEqual([
      'kind',
      'signals',
      'dataEntry',
      'passageIds',
      'contextRefs',
      'text',
      'language',
    ]);
  });

  it('accepts only the known signals', () => {
    const base = {
      kind: 'medical',
      text: '',
      passageIds: [],
      contextRefs: [],
      dataEntry: null,
      language: 'es',
    };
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

  it('refuses an answer over the longest one (of the coach, spec 033) and an unknown source', () => {
    const long = { ...reply, text: 'x'.repeat(COACH_LIMITS.answerMax + 1) };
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

describe('AssistantStreamEventSchema (spec 019 AC1, AC5)', () => {
  const response = {
    kind: 'answer',
    text: 'Tu objetivo sale de tu gasto estimado.',
    citations: [],
    contextRefs: ['targets'],
    notices: ['incomplete'],
    actions: [],
    flagsChanged: false,
    remainingToday: 19,
  };

  it('accepts a sentence, the end with the whole response, and an error', () => {
    const events = [
      { type: 'sentence', text: 'Tu objetivo sale de tu gasto estimado.' },
      { type: 'done', response },
      { type: 'error', error: { code: 'ai_unavailable', message: 'AI unavailable' } },
    ];
    for (const event of events) expect(AssistantStreamEventSchema.parse(event)).toEqual(event);
  });

  it('refuses an empty or too long sentence and an unknown event', () => {
    expect(AssistantStreamEventSchema.safeParse({ type: 'sentence', text: '' }).success).toBe(
      false,
    );
    const long = { type: 'sentence', text: 'x'.repeat(COACH_LIMITS.answerMax + 1) };
    expect(AssistantStreamEventSchema.safeParse(long).success).toBe(false);
    expect(AssistantStreamEventSchema.safeParse({ type: 'token', text: 'Tu' }).success).toBe(false);
  });
});
