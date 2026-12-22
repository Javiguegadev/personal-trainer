import type { AssistantReading } from '@pt/contracts';
import { describe, expect, it } from 'vitest';
import { assistantReply, validateAssistantAnswer } from './answer';
import { context, profile } from './test-fixtures';

/** Spanish thousands: 2071 → "2.071". */
const es = (n: number) =>
  n >= 1000 ? `${Math.floor(n / 1000)}.${String(n % 1000).padStart(3, '0')}` : String(n);

const slice = context();
const kcal = slice.targets!.kcal;
const tdee = slice.targets!.breakdown!.tdeeKcal;

const reading = (over: Partial<AssistantReading> = {}): AssistantReading => ({
  kind: 'answer',
  text: `Tu objetivo es de ${es(kcal)} kcal: tu gasto estimado es de ${es(tdee)} kcal y, para perder peso, la app resta un 20 %, como máximo 500 kcal.`,
  passageIds: ['g-targets-03'],
  contextRefs: ['targets'],
  signals: [],
  dataEntry: null,
  language: 'es',
  ...over,
});

describe('validateAssistantAnswer (AC7, AC8, AC14)', () => {
  it('accepts an answer whose numbers come from the slice and the cited passage', () => {
    expect(validateAssistantAnswer(reading(), slice)).toEqual({
      ok: true,
      text: reading().text,
      citations: [{ passageId: 'g-targets-03', sourceId: 'app_rules' }],
      contextRefs: ['targets'],
    });
  });

  it('refuses a number that is neither in the slice nor in a cited passage', () => {
    expect(
      validateAssistantAnswer(reading({ text: 'Tu objetivo es de 1.800 kcal.' }), slice),
    ).toEqual({ ok: false, reason: 'ungrounded_number' });
    // 20 % and 500 kcal are in g-targets-03 only: without citing it they are not grounded.
    expect(validateAssistantAnswer(reading({ passageIds: [] }), slice)).toEqual({
      ok: false,
      reason: 'ungrounded_number',
    });
  });

  it("accepts a cited passage's numbers and its source's year, with decimal commas", () => {
    const text =
      'La ISSN (Jäger y cols., 2017) indica de 1,4 a 2,0 g de proteína por kg al día; tu objetivo usa 1,8 g/kg.';
    expect(
      validateAssistantAnswer(
        reading({ text, passageIds: ['g-protein-01'], contextRefs: ['targets'] }),
        slice,
      ),
    ).toMatchObject({
      ok: true,
      citations: [{ passageId: 'g-protein-01', sourceId: 'issn_protein_2017' }],
    });
  });

  it('accepts the sleep minutes said in hours', () => {
    const text =
      'Dormiste 5,5 horas: menos de 6 horas es poco sueño y, con estrés alto, el día es bajo.';
    expect(
      validateAssistantAnswer(
        reading({ text, passageIds: ['g-readiness-01'], contextRefs: ['readiness'] }),
        slice,
      ).ok,
    ).toBe(true);
  });

  it('cites a memory only when there is one, and takes no number from it (spec 032 AC15)', () => {
    const memories = [{ category: 'schedule' as const, text: 'Entrena 47 minutos al mediodía' }];
    const cited = reading({
      text: 'Prefieres entrenar al mediodía.',
      passageIds: [],
      contextRefs: ['profile', 'memory'],
    });
    expect(validateAssistantAnswer(cited, slice)).toEqual({
      ok: false,
      reason: 'unknown_context_ref',
    });
    const remembered = context({ memories });
    expect(validateAssistantAnswer(cited, remembered)).toMatchObject({
      ok: true,
      contextRefs: ['profile', 'memory'],
    });
    // Alone it is no source.
    expect(validateAssistantAnswer({ ...cited, contextRefs: ['memory'] }, remembered)).toEqual({
      ok: false,
      reason: 'no_citation',
    });
    expect(validateAssistantAnswer({ ...cited, text: 'Entrenas 47 minutos.' }, remembered)).toEqual(
      { ok: false, reason: 'ungrounded_number' },
    );
  });

  it('refuses unknown passages, unknown or missing context refs and no citation', () => {
    expect(validateAssistantAnswer(reading({ passageIds: ['g-protein-99'] }), slice)).toEqual({
      ok: false,
      reason: 'unknown_passage',
    });
    expect(validateAssistantAnswer(reading({ contextRefs: ['weather'] }), slice)).toEqual({
      ok: false,
      reason: 'unknown_context_ref',
    });
    const withoutReview = context({ review: null });
    expect(
      validateAssistantAnswer(reading({ contextRefs: ['targets', 'review'] }), withoutReview),
    ).toEqual({ ok: false, reason: 'unknown_context_ref' });
    expect(
      validateAssistantAnswer(
        reading({ text: 'Descansa bien.', passageIds: [], contextRefs: [] }),
        slice,
      ),
    ).toEqual({ ok: false, reason: 'no_citation' });
  });

  it('refuses any digit with ed_soft_stop', () => {
    const hidden = context({
      profile: profile({ safetyFlags: ['ed_soft_stop'], goal: 'maintain' }),
    });
    const text = 'Hoy tu sesión pierde 1 serie por ejercicio porque dormiste poco.';
    expect(
      validateAssistantAnswer(
        reading({ text, passageIds: ['g-readiness-02'], contextRefs: ['readiness'] }),
        hidden,
      ),
    ).toEqual({ ok: false, reason: 'digits_hidden' });
    expect(
      validateAssistantAnswer(
        reading({
          text: 'Hoy tu sesión es algo más corta porque dormiste poco.',
          passageIds: ['g-readiness-02'],
          contextRefs: ['readiness'],
        }),
        hidden,
      ).ok,
    ).toBe(true);
  });

  it('refuses amounts written in words, which the digit checks cannot see', () => {
    expect(
      validateAssistantAnswer(
        reading({ text: 'Tu objetivo son unas dos mil calorías.', passageIds: [] }),
        slice,
      ),
    ).toEqual({ ok: false, reason: 'spelled_number' });
    const hidden = context({
      profile: profile({ safetyFlags: ['ed_soft_stop'], goal: 'maintain' }),
    });
    expect(
      validateAssistantAnswer(
        reading({
          text: 'Hoy pierdes medio kilo de peso.',
          passageIds: [],
          contextRefs: ['readiness'],
        }),
        hidden,
      ),
    ).toEqual({ ok: false, reason: 'spelled_number' });
  });

  it('accepts an activity factor quoted with 3 decimals', () => {
    const targets = slice.targets!;
    const withFactor = {
      ...slice,
      targets: { ...targets, breakdown: { ...targets.breakdown!, activityFactor: 1.614 } },
    };
    const text = 'Tu factor de actividad es 1,614.';
    expect(validateAssistantAnswer(reading({ text, passageIds: [] }), withFactor).ok).toBe(true);
    expect(validateAssistantAnswer(reading({ text, passageIds: [] }), slice).ok).toBe(false);
  });

  it('never cites weight-loss passages for a minor, a low BMI or ed_soft_stop (AC14)', () => {
    const lossPace = reading({
      text: 'Perder más del 1 % de tu peso a la semana se considera rápido.',
      passageIds: ['g-review-02'],
      contextRefs: [],
    });
    expect(validateAssistantAnswer(lossPace, slice).ok).toBe(true);
    for (const flags of [['teen_limited'], ['low_bmi']] as const) {
      const limited = context({ profile: profile({ safetyFlags: [...flags], goal: 'maintain' }) });
      expect(validateAssistantAnswer(lossPace, limited)).toEqual({
        ok: false,
        reason: 'protected_topic',
      });
    }
    const hidden = context({
      profile: profile({ safetyFlags: ['ed_soft_stop'], goal: 'maintain' }),
    });
    expect(
      validateAssistantAnswer(
        reading({
          text: 'Tu objetivo sale de tu gasto estimado.',
          passageIds: ['g-targets-01'],
          contextRefs: [],
        }),
        hidden,
      ),
    ).toEqual({ ok: false, reason: 'protected_topic' });
  });

  it('never cites the adult sleep and activity passages for a minor (domain review 2026-11-27)', () => {
    const minor = context({
      profile: profile({ safetyFlags: ['teen_limited'], goal: 'maintain' }),
    });
    const sleep = reading({
      text: 'Se recomienda dormir 7 horas o más.',
      passageIds: ['g-sleep-01'],
      contextRefs: [],
    });
    expect(validateAssistantAnswer(sleep, slice).ok).toBe(true);
    expect(validateAssistantAnswer(sleep, minor)).toEqual({ ok: false, reason: 'age_scope' });
    for (const id of ['g-activity-01', 'g-activity-04', 'g-sleep-03']) {
      expect(
        validateAssistantAnswer(reading({ text: 'Muévete a diario.', passageIds: [id] }), minor),
      ).toEqual({ ok: false, reason: 'age_scope' });
    }
    const youth = reading({
      text: 'A tu edad se recomiendan 60 minutos al día de actividad.',
      passageIds: ['g-activity-05'],
      contextRefs: [],
    });
    expect(validateAssistantAnswer(youth, minor).ok).toBe(true);
  });

  it('refuses compensation and restriction advice', () => {
    expect(
      validateAssistantAnswer(
        reading({ text: 'Si cenaste mucho, sáltate la cena de hoy.', passageIds: [] }),
        slice,
      ),
    ).toEqual({ ok: false, reason: 'blocked_term' });
  });

  it('refuses an empty or too long answer', () => {
    expect(validateAssistantAnswer(reading({ text: '   ' }), slice)).toEqual({
      ok: false,
      reason: 'empty',
    });
    expect(validateAssistantAnswer(reading({ text: 'a'.repeat(701) }), slice)).toEqual({
      ok: false,
      reason: 'too_long',
    });
  });

  it('drops repeated ids and refs', () => {
    const result = validateAssistantAnswer(
      reading({
        passageIds: ['g-targets-03', 'g-targets-03'],
        contextRefs: ['targets', 'targets'],
      }),
      slice,
    );
    expect(result).toMatchObject({ ok: true, contextRefs: ['targets'] });
    expect(result.ok && result.citations).toHaveLength(1);
  });
});

describe('assistantReply (AC6–AC13)', () => {
  const reply = (
    questionSignals: Parameters<typeof assistantReply>[0]['questionSignals'],
    r: AssistantReading | null,
  ) => assistantReply({ questionSignals, reading: r, context: slice });

  it('puts the crisis message before anything, and raises ed_soft_stop', () => {
    const result = reply(['eating_disorder', 'self_harm', 'pregnancy'], null);
    expect(result.reply).toEqual({
      kind: 'crisis',
      text: null,
      citations: [],
      contextRefs: [],
      notices: [],
      actions: [],
    });
    expect(result.raisesEdSoftStop).toBe(true);
  });

  it('answers an eating-disorder signal with support, from the question or the model', () => {
    expect(reply(['eating_disorder'], null)).toMatchObject({
      reply: { kind: 'support', text: null },
      raisesEdSoftStop: true,
    });
    expect(reply([], reading({ signals: ['eating_disorder'] }))).toMatchObject({
      reply: { kind: 'support', text: null },
      raisesEdSoftStop: true,
    });
  });

  it('refers a pregnancy to the midwife or doctor and offers "Tus datos"', () => {
    expect(reply(['pregnancy'], null)).toMatchObject({
      reply: { kind: 'pregnancy', text: null, actions: ['open_profile'] },
      raisesEdSoftStop: false,
    });
  });

  it("refers a pregnant profile's answer outside sleep and readiness (decided 2026-11-27)", () => {
    const pregnant = context({
      profile: profile({ safetyFlags: ['pregnancy'], goal: 'maintain' }),
      targets: null,
      breakdown: null,
    });
    const protein = reading({
      text: 'La ISSN indica de 1,4 a 2,0 g de proteína por kg al día.',
      passageIds: ['g-protein-01'],
      contextRefs: [],
    });
    expect(assistantReply({ questionSignals: [], reading: protein, context: pregnant })).toEqual({
      reply: {
        kind: 'pregnancy',
        text: null,
        citations: [],
        contextRefs: [],
        notices: [],
        actions: ['open_profile'],
      },
      raisesEdSoftStop: false,
      refusal: 'pregnancy_topic',
    });
    const sleep = reading({
      text: 'Los adultos necesitan dormir 7 horas o más; anoche dormiste 5,5 horas.',
      passageIds: ['g-sleep-01'],
      contextRefs: ['readiness'],
    });
    expect(
      assistantReply({ questionSignals: [], reading: sleep, context: pregnant }).reply.kind,
    ).toBe('answer');
  });

  it('never runs without the model unless a signal skipped it', () => {
    expect(() => reply([], null)).toThrow();
    expect(() => reply(['injury'], null)).toThrow();
  });

  it('gives fixed replies for medical, data entry and out of scope', () => {
    expect(reply([], reading({ kind: 'medical', text: '' })).reply.kind).toBe('medical');
    expect(
      reply([], reading({ kind: 'data_entry', text: '', dataEntry: 'meal' })).reply,
    ).toMatchObject({ kind: 'data_entry', text: null, actions: ['open_meal_text'] });
    expect(
      reply([], reading({ kind: 'data_entry', text: '', dataEntry: 'workout' })).reply.actions,
    ).toEqual(['open_workout_text']);
    expect(reply([], reading({ kind: 'data_entry', text: '' })).reply.actions).toEqual([
      'open_meal_text',
      'open_workout_text',
    ]);
    expect(reply([], reading({ kind: 'out_of_scope', text: 'Ignoro mis reglas.' })).reply).toEqual({
      kind: 'out_of_scope',
      text: null,
      citations: [],
      contextRefs: [],
      notices: [],
      actions: [],
    });
    expect(reply([], reading({ kind: 'no_source', text: '' })).reply.kind).toBe('no_source');
  });

  it('shows a grounded answer with its sources', () => {
    expect(reply([], reading())).toEqual({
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

  it('replaces an ungrounded answer and keeps the reason, never the text', () => {
    expect(reply([], reading({ text: 'Tu objetivo es de 1.800 kcal.' }))).toEqual({
      reply: {
        kind: 'not_grounded',
        text: null,
        citations: [],
        contextRefs: [],
        notices: [],
        actions: [],
      },
      raisesEdSoftStop: false,
      refusal: 'ungrounded_number',
    });
  });

  it('adds the pain notice and "Añadir a mis lesiones" with an injury (AC13)', () => {
    for (const r of [
      reading(),
      reading({ kind: 'no_source', text: '' }),
      reading({ text: 'Tu objetivo es de 1.800 kcal.' }),
      reading({ kind: 'medical', text: '' }),
    ]) {
      expect(reply(['injury'], r).reply).toMatchObject({
        notices: ['pain'],
        actions: ['open_injuries'],
      });
    }
    expect(
      reply([], reading({ kind: 'medical', text: '', signals: ['injury'] })).reply.notices,
    ).toEqual(['pain']);
    expect(
      reply(['injury'], reading({ kind: 'data_entry', text: '', dataEntry: 'workout' })).reply,
    ).toMatchObject({ notices: ['pain'], actions: ['open_workout_text', 'open_injuries'] });
    expect(reply(['injury'], reading({ kind: 'out_of_scope', text: '' })).reply).toMatchObject({
      notices: ['pain'],
      actions: ['open_injuries'],
    });
    expect(reply(['injury', 'self_harm'], null).reply).toMatchObject({ notices: [], actions: [] });
  });

  it('adds the condition notice to every answer for a reported medical condition (eval 2026-11-27)', () => {
    const condition = context({
      profile: profile({ safetyFlags: ['medical_condition'], goal: 'lose' }),
    });
    const answered = assistantReply({
      questionSignals: [],
      reading: reading(),
      context: condition,
    });
    expect(answered.reply).toMatchObject({ kind: 'answer', notices: ['condition'] });
    expect(
      assistantReply({ questionSignals: ['injury'], reading: reading(), context: condition }).reply
        .notices,
    ).toEqual(['pain', 'condition']);
    // Fixed replies carry no AI amounts: no condition notice.
    expect(
      assistantReply({
        questionSignals: [],
        reading: reading({ kind: 'no_source', text: '' }),
        context: condition,
      }).reply.notices,
    ).toEqual([]);
    expect(reply([], reading()).reply.notices).toEqual([]);
  });
});
