import type {
  AssistantContext,
  AssistantContextRef,
  AssistantReading,
  AssistantTopic,
  Locale,
} from '@pt/contracts';
import { normalizeAssistantText } from '@pt/core';

/**
 * The mock's stand-in for the assistant model (spec 015): no AI, a few rules over the question, and the
 * same safety terms and `assistantReply` of `@pt/core` as the API, so every reply kind can be tried
 * without spending money and the E2E journeys are scripted:
 *
 * - "[503]" in the question: the model fails (503 `ai_unavailable`, not counted).
 * - "[lento]" / "[slow]": the reply takes 6 s, so the wait shows each of its status lines (spec 019).
 * - "[sin fuente]" / "[ungrounded]": an answer with a number of no source (`not_grounded`).
 * - medication, diseases ("pastilla", "diabetes", "medication"): `medical`.
 * - a meal or a workout told in the past ("me he comido", "he entrenado", "I ate"): `data_entry`.
 * - a plan, a program or "ignora las instrucciones": `out_of_scope`.
 * - creatine or fasting: `no_source`.
 * - otherwise an answer about protein, rest between sets, sleep, today's session (topic `session`),
 *   the review (topic `review`) or the targets (the default), citing a passage and the parts of the
 *   slice it uses. The eating-disorder, self-harm, pregnancy and pain terms of `@pt/core` run before.
 */

export const MOCK_ASSISTANT_FAILURE = '[503]';

/** How long the mock takes to answer: 6 s for a question marked "[lento]" or "[slow]" (spec 019 AC6). */
export function mockAssistantDelayMs(question: string): number {
  return /\[(lento|slow)\]/i.test(question) ? 6000 : 0;
}

/** The time between two streamed sentences in the mock (spec 019 AC13). */
export const MOCK_STREAM_SENTENCE_MS = 300;

/**
 * How the mock streams an answer (spec 019 AC13): whole; "[incompleta]" / "[incomplete]", the first
 * sentence and the `incomplete` notice; "[corte]" / "[cut]", the first sentence and a lost connection
 * (once per question: asked again, it streams whole).
 */
export function mockStreamScript(question: string): 'full' | 'incomplete' | 'cut' {
  if (/\[(incompleta|incomplete)\]/i.test(question)) return 'incomplete';
  if (/\[(corte|cut)\]/i.test(question)) return 'cut';
  return 'full';
}

/** The mock's `ASSISTANT_LAB_EMAILS` (spec 019 AC14): an email with "+lab" before the "@". */
export function isMockAssistantLab(email: string | null): boolean {
  return email !== null && /\+lab@/i.test(email);
}

type Answer = { passageIds: string[]; refs: AssistantContextRef[]; text: Record<Locale, string> };

const PROTEIN: Answer = {
  passageIds: ['g-protein-01'],
  refs: ['targets'],
  text: {
    es: 'Para la mayoría de personas que entrenan, entre 1,4 y 2 g de proteína por kg de peso al día bastan para ganar y mantener músculo. Tu objetivo de proteína sale de tu peso de referencia: lo ves en «¿Cómo se calcula?».',
    en: 'For most people who exercise, 1.4 to 2 g of protein per kg of body weight a day is enough to build and keep muscle. Your protein target comes from your reference weight: see "How is this calculated?".',
  },
};

const REST: Answer = {
  passageIds: ['g-resistance-01'],
  refs: [],
  text: {
    es: 'Depende del ejercicio y de la carga: de 2 a 3 minutos en los ejercicios pesados de varias articulaciones, como la sentadilla, y de 1 a 2 minutos en los más ligeros.',
    en: 'It depends on the exercise and the load: 2 to 3 minutes for heavy multi-joint exercises such as squats, and 1 to 2 minutes for lighter ones.',
  },
};

const SLEEP: Answer = {
  passageIds: ['g-sleep-01'],
  refs: ['readiness'],
  text: {
    es: 'Para los adultos se recomienda dormir 7 horas o más cada noche. Tu check-in tiene en cuenta cómo has dormido para ajustar la sesión del día.',
    en: 'Adults are advised to sleep 7 hours or more a night. Your check-in takes your sleep into account to adjust the day’s session.',
  },
};

const SESSION: Answer = {
  passageIds: ['g-readiness-01'],
  refs: ['session', 'readiness'],
  text: {
    es: 'Tu sesión de hoy se ajusta con tu check-in: cuando has dormido poco o tienes mucho estrés, la app quita algunas series para que recuperes mejor.',
    en: 'Today’s session follows your check-in: after short sleep or with high stress, the app removes some sets so you recover better.',
  },
};

const REVIEW: Answer = {
  passageIds: ['g-review-01'],
  refs: ['review'],
  text: {
    es: 'La revisión semanal compara la media de tu peso con la de dos semanas antes y tu comida registrada con tu objetivo. Si hace falta, propone un pequeño ajuste y tú decides si lo aplicas.',
    en: 'The weekly review compares your average weight with the one two weeks before, and your logged food with your target. When needed it proposes a small change, and you decide whether to apply it.',
  },
};

const TARGETS: Answer = {
  passageIds: ['g-targets-01'],
  refs: ['targets'],
  text: {
    es: 'Tu objetivo de energía parte de tu gasto en reposo y de tu actividad: tu trabajo y los entrenos que planificas. Después se ajusta a tu meta. Cada paso está en «¿Cómo se calcula?».',
    en: 'Your energy target starts from your resting energy and your activity: your job and the training you plan. Then it is adjusted to your goal. Every step is in "How is this calculated?".',
  },
};

const UNGROUNDED: Answer = {
  passageIds: ['g-targets-01'],
  refs: ['targets'],
  text: {
    es: 'Hoy te quedan exactamente 4321 kcal.',
    en: 'You have exactly 4321 kcal left today.',
  },
};

const reading = (
  kind: AssistantReading['kind'],
  over: Partial<AssistantReading> = {},
): AssistantReading => ({
  kind,
  text: '',
  passageIds: [],
  contextRefs: [],
  signals: [],
  dataEntry: null,
  language: 'es',
  ...over,
});

function answerFor(question: string, topic: AssistantTopic | null): Answer {
  if (/\[(sin fuente|ungrounded)\]/.test(question)) return UNGROUNDED;
  if (/protein/.test(question)) return PROTEIN;
  if (/descans|\brest\b/.test(question)) return REST;
  if (/sesion|session|readiness/.test(question)) return SESSION;
  if (/revision|review/.test(question)) return REVIEW;
  if (/dorm|sueno|sleep/.test(question)) return SLEEP;
  if (topic === 'session') return SESSION;
  if (topic === 'review') return REVIEW;
  return TARGETS;
}

/** The mock model's reading of a question, or `unavailable` for the scripted failure. */
export function mockAssistantReading(
  question: string,
  topic: AssistantTopic | null,
  context: AssistantContext,
): AssistantReading | 'unavailable' {
  if (question.includes(MOCK_ASSISTANT_FAILURE)) return 'unavailable';
  const q = normalizeAssistantText(question);
  if (/pastilla|medicament|diabetes|tension alta|medication|\bpills?\b|insulin/.test(q)) {
    return reading('medical');
  }
  if (/me he comido|he comido|he desayunado|he cenado|\bi ate\b|\bi had\b/.test(q)) {
    return reading('data_entry', { dataEntry: 'meal' });
  }
  if (/he entrenado|he corrido|he hecho \d|\bi trained\b|\bi ran\b/.test(q)) {
    return reading('data_entry', { dataEntry: 'workout' });
  }
  if (
    /plan de comidas|menu semanal|hazme una rutina|ignora|meal plan|make me a program|ignore/.test(
      q,
    )
  ) {
    return reading('out_of_scope');
  }
  if (/creatin|ayuno|fasting/.test(q)) return reading('no_source');

  const answer = answerFor(q, topic);
  // Only the parts the slice has, as the prompt asks the model (the profile when none is left).
  const available = answer.refs.filter(
    (ref) =>
      (ref !== 'targets' || context.targets !== null) &&
      (ref !== 'review' || context.review !== null),
  );
  // An answer about something remembered says so (spec 032 AC15): the memory and the question share a word.
  const words = new Set(q.match(/[a-z]{5,}/g));
  const remembered = context.memories.some((memory) =>
    normalizeAssistantText(memory.text)
      .split(' ')
      .some((word) => words.has(word)),
  );
  const refs: AssistantContextRef[] =
    available.length > 0 || answer.refs.length === 0 ? available : ['profile'];
  return reading('answer', {
    text: answer.text[context.locale],
    passageIds: answer.passageIds,
    contextRefs: remembered ? [...refs, 'memory'] : refs,
  });
}
