import { ASSISTANT_LIMITS, type AssistantReading } from '@pt/contracts';
import { describe, expect, it } from 'vitest';
import {
  assistantReplyStart,
  assistantStreamedReply,
  checkAssistantCitations,
  validateAssistantAnswer,
} from './answer';
import { splitStreamedSentences } from './sentences';
import { createAnswerReleaser } from './stream';
import { context, profile } from './test-fixtures';

/** Spanish thousands: 2071 → "2.071". */
const es = (n: number) =>
  n >= 1000 ? `${Math.floor(n / 1000)}.${String(n % 1000).padStart(3, '0')}` : String(n);

const slice = context();
const kcal = slice.targets!.kcal;
const tdee = slice.targets!.breakdown!.tdeeKcal;

const reading = (over: Partial<AssistantReading> = {}): AssistantReading => ({
  kind: 'answer',
  signals: [],
  dataEntry: null,
  language: 'es',
  passageIds: ['g-targets-03'],
  contextRefs: ['targets'],
  text: `Tu objetivo es de ${es(kcal)} kcal. Tu gasto estimado es de ${es(tdee)} kcal y, para perder peso, la app resta un 20 %, como máximo 500 kcal.`,
  ...over,
});

/** Feeds a text to the releaser in chunks of `size` characters, as a stream does. */
function stream(text: string, over: Partial<AssistantReading> = {}, size = 7) {
  const cited = checkAssistantCitations(reading(over), slice);
  if (!cited.ok) throw new Error(cited.reason);
  const releaser = createAnswerReleaser({ context: slice, passages: cited.passages });
  const sentences: string[] = [];
  for (let end = size; ; end += size) {
    const final = end >= text.length;
    const out = releaser.push(text.slice(0, Math.min(end, text.length)), final);
    sentences.push(...out.sentences);
    if (final || out.refusal) return { sentences, refusal: out.refusal, shown: releaser.shown };
  }
}

describe('splitStreamedSentences (spec 019 AC4)', () => {
  const split = (text: string, final = true) => splitStreamedSentences(text, final);

  it('ends a sentence at . ! ? … or a line break followed by a space', () => {
    expect(split('Duerme bien. ¿Entrenas hoy? ¡Sí! Bueno… Luego\nOtra línea').sentences).toEqual([
      'Duerme bien.',
      ' ¿Entrenas hoy?',
      ' ¡Sí!',
      ' Bueno…',
      ' Luego',
      '\nOtra línea',
    ]);
  });

  it('keeps the separators, so the sentences join back into the text', () => {
    const text = 'Primero esto.  Después aquello.\n\n- Un punto\n- Otro punto.';
    expect(split(text).sentences.join('')).toBe(text);
  });

  it('never splits inside a number', () => {
    expect(split('Tomas 1.6 g/kg o 1,6 g/kg y 2.000 kcal. Fin.').sentences).toEqual([
      'Tomas 1.6 g/kg o 1,6 g/kg y 2.000 kcal.',
      ' Fin.',
    ]);
  });

  it('never splits after a common abbreviation (es/en)', () => {
    for (const text of [
      'Come proteína, p. ej. huevos o legumbres, en cada comida.',
      'Son aprox. 8 horas de sueño.',
      'Según Jäger y cols. la cifra es esa.',
      'El Dr. García lo explica.',
      'Eat protein, e.g. eggs, and fibre, i.e. vegetables.',
      'Rest vs. effort matters.',
    ]) {
      expect(split(text).sentences).toEqual([text]);
    }
  });

  it('never splits after a list number at the start of a line', () => {
    expect(split('Dos ideas:\n1. Duerme 7 horas.\n2. Come proteína.').sentences).toEqual([
      'Dos ideas:',
      '\n1. Duerme 7 horas.',
      '\n2. Come proteína.',
    ]);
    // A number ending a sentence mid-line is not a list number.
    expect(split('Tus series son 3. Descansa entre ellas.').sentences).toEqual([
      'Tus series son 3.',
      ' Descansa entre ellas.',
    ]);
  });

  it('keeps closing quotes and brackets with their sentence', () => {
    expect(split('La OMS dice "muévete más." Luego (en casa.) Fin.').sentences).toEqual([
      'La OMS dice "muévete más."',
      ' Luego (en casa.)',
      ' Fin.',
    ]);
  });

  it('waits while a sentence may go on, and gives the rest at the end', () => {
    expect(split('Duerme bien. Entrena', false)).toEqual({
      sentences: ['Duerme bien.'],
      rest: ' Entrena',
    });
    // "1." at the end could be "1.6": it waits for the next character.
    expect(split('Toma 1.', false)).toEqual({ sentences: [], rest: 'Toma 1.' });
    expect(split('Duerme bien. Entrena', true)).toEqual({
      sentences: ['Duerme bien.', ' Entrena'],
      rest: '',
    });
    expect(split('Duerme bien.  ', true)).toEqual({ sentences: ['Duerme bien.'], rest: '' });
  });
});

describe('the streamed answer (spec 019 AC3, AC5)', () => {
  it('releases every sentence of a grounded answer, in order, whatever the chunk size', () => {
    const text = reading().text;
    for (const size of [1, 3, 7, 50, text.length]) {
      const result = stream(text, {}, size);
      expect(result.refusal).toBeNull();
      expect(result.sentences.join('')).toBe(text);
      expect(result.shown).toBe(text);
    }
  });

  it('stops at the first sentence that fails, keeping the ones before', () => {
    const text = `Tu objetivo es de ${es(kcal)} kcal. Otras apps te dirían 1.800 kcal. Sigue así.`;
    expect(stream(text)).toEqual({
      sentences: [`Tu objetivo es de ${es(kcal)} kcal.`],
      refusal: 'ungrounded_number',
      shown: `Tu objetivo es de ${es(kcal)} kcal.`,
    });
  });

  it('stops before a sentence that would pass the 700 characters', () => {
    const sentence = `Tu objetivo es de ${es(kcal)} kcal. `;
    const text = sentence.repeat(Math.ceil(ASSISTANT_LIMITS.answerMax / sentence.length) + 1);
    const result = stream(text);
    expect(result.refusal).toBe('too_long');
    expect(result.shown.length).toBeLessThanOrEqual(ASSISTANT_LIMITS.answerMax);
    expect(result.sentences.length).toBeGreaterThan(0);
  });

  it('refuses any digit with ed_soft_stop, sentence by sentence', () => {
    const hidden = context({ profile: profile({ safetyFlags: ['ed_soft_stop'] }) });
    const releaser = createAnswerReleaser({ context: hidden, passages: [] });
    expect(releaser.push('Tu objetivo cuida tu energía. Son 2 comidas.', true)).toEqual({
      sentences: ['Tu objetivo cuida tu energía.'],
      refusal: 'digits_hidden',
    });
  });

  it('never shows what is left of the JSON, the eval of 2026-12-08 (AC3)', () => {
    const first = `Tu objetivo es de ${es(kcal)} kcal.`;
    for (const tail of [
      ' La app resta un 20 %.}',
      ' La app resta un 20 %.]}',
      ' Resta un 20 %.](){}',
    ]) {
      expect(stream(first + tail)).toEqual({ sentences: [first], refusal: 'markup', shown: first });
    }
    // The model closing its JSON with a stray question mark: "ejercicio.? ?".
    expect(stream(`${first} La app resta un 20 %.? ?`)).toEqual({
      sentences: [first],
      refusal: 'markup',
      shown: first,
    });
    // A last "sentence" with no word in it.
    expect(stream(`${first} ?`)).toEqual({ sentences: [first], refusal: 'markup', shown: first });
    // Plain prose keeps its marks: questions, exclamations, an ellipsis, brackets around words.
    const prose = `${first} ¿Por qué? ¡Porque lo calcula la app! Y así… (sin más).`;
    expect(stream(prose).refusal).toBeNull();
  });

  it('accepts a whole answer exactly when every one of its sentences passes', () => {
    const answers: Partial<AssistantReading>[] = [
      {},
      { text: 'Tu objetivo es de 1.800 kcal.' },
      { text: `Tu objetivo es de ${es(kcal)} kcal. Otras apps dirían 1.800 kcal.` },
      {
        text: 'La ISSN (Jäger y cols., 2017) indica de 1,4 a 2,0 g por kg al día. Tu objetivo usa 1,8 g/kg.',
        passageIds: ['g-protein-01'],
      },
      { text: 'Dos ideas:\n1. Come proteína.\n2. Duerme bien.' },
      { text: 'Para compensar, haz más cardio. Tu objetivo es de 500 kcal menos.' },
      { text: 'Come, p. ej., verdura. Sáltate la cena si comes de más.' },
      { text: 'Duerme bien.\n\nY descansa.' },
      { text: `Tu objetivo es de ${es(kcal)} kcal.}` },
      { text: `Tu objetivo es de ${es(kcal)} kcal.? ?` },
    ];
    for (const over of answers) {
      const r = reading(over);
      const whole = validateAssistantAnswer(r, slice).ok;
      const streamed = stream(r.text.trim(), over).refusal === null;
      expect({ text: r.text, streamed }).toEqual({ text: r.text, streamed: whole });
    }
  });
});

describe('the reply of a streamed answer (spec 019 AC2, AC3, AC5)', () => {
  const start = (
    questionSignals: Parameters<typeof assistantReplyStart>[0]['questionSignals'],
    r: AssistantReading,
  ) => assistantReplyStart({ questionSignals, header: r, context: slice });

  it('decides every fixed and safety reply from the facts, before any text', () => {
    expect(start([], reading({ signals: ['self_harm'] }))).toMatchObject({
      stream: false,
      result: { reply: { kind: 'crisis' }, raisesEdSoftStop: true },
    });
    expect(start([], reading({ signals: ['eating_disorder'] }))).toMatchObject({
      stream: false,
      result: { reply: { kind: 'support' }, raisesEdSoftStop: true },
    });
    expect(start([], reading({ signals: ['pregnancy'] }))).toMatchObject({
      stream: false,
      result: { reply: { kind: 'pregnancy', actions: ['open_profile'] } },
    });
    for (const kind of ['medical', 'out_of_scope', 'no_source'] as const) {
      expect(start([], reading({ kind, text: '' }))).toMatchObject({
        stream: false,
        result: { reply: { kind } },
      });
    }
  });

  it('refuses unknown citations before the first sentence', () => {
    expect(start([], reading({ passageIds: ['g-unknown-99'] }))).toMatchObject({
      stream: false,
      result: { reply: { kind: 'not_grounded', text: null }, refusal: 'unknown_passage' },
    });
    expect(start([], reading({ passageIds: [], contextRefs: [] }))).toMatchObject({
      stream: false,
      result: { reply: { kind: 'not_grounded' }, refusal: 'no_citation' },
    });
  });

  it('streams a cited answer and ends with its sources', () => {
    const begun = start([], reading());
    expect(begun).toMatchObject({
      stream: true,
      citations: [{ passageId: 'g-targets-03', sourceId: 'app_rules' }],
      contextRefs: ['targets'],
    });
    if (!begun.stream) throw new Error('expected a stream');
    const done = assistantStreamedReply({
      questionSignals: [],
      header: reading(),
      context: slice,
      start: begun,
      shown: reading().text,
      refusal: null,
    });
    expect(done).toEqual({
      reply: {
        kind: 'answer',
        text: reading().text,
        citations: [{ passageId: 'g-targets-03', sourceId: 'app_rules' }],
        contextRefs: ['targets'],
        notices: [],
        actions: [],
      },
      raisesEdSoftStop: false,
      refusal: null,
    });
  });

  it('keeps the shown sentences of an answer that stopped, with the incomplete notice (decided 2026-12-02)', () => {
    const begun = start(['injury'], reading());
    if (!begun.stream) throw new Error('expected a stream');
    const done = assistantStreamedReply({
      questionSignals: ['injury'],
      header: reading(),
      context: slice,
      start: begun,
      shown: `Tu objetivo es de ${es(kcal)} kcal. `,
      refusal: 'ungrounded_number',
    });
    expect(done.reply).toMatchObject({
      kind: 'answer',
      text: `Tu objetivo es de ${es(kcal)} kcal.`,
      notices: ['pain', 'incomplete'],
      actions: ['open_injuries'],
    });
    expect(done.refusal).toBe('ungrounded_number');
  });

  it('answers not_grounded when nothing was shown', () => {
    const begun = start([], reading());
    if (!begun.stream) throw new Error('expected a stream');
    for (const refusal of ['ungrounded_number', null] as const) {
      const done = assistantStreamedReply({
        questionSignals: [],
        header: reading(),
        context: slice,
        start: begun,
        shown: '',
        refusal,
      });
      expect(done.reply).toMatchObject({ kind: 'not_grounded', text: null, notices: [] });
      expect(done.refusal).toBe(refusal ?? 'empty');
    }
  });
});
