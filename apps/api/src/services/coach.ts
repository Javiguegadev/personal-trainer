import {
  AiUnavailableError,
  createCoachToolbox,
  type AiUsage,
  type CoachSources,
  type CoachStreamResult,
  type StreamCoach,
} from '@pt/ai';
import type { AssistantAskRequest, CoachStep, Locale } from '@pt/contracts';
import {
  assistantSafetySignals,
  coachContext,
  coachReplyStart,
  coachStreamedReply,
  createCoachReleaser,
  type AnswerRefusal,
  type AnswerReleaser,
  type CoachDietaryPrefs,
  type CoachFoodEntry,
  type CoachReadingHeader,
  type CoachReplyResult,
  type CoachReplyStart,
  type CoachScreens,
} from '@pt/core';
import type { CatalogFood } from '../deps';

/** A question the coach answered (spec 033), before the API adds the counts and the flag change. */
export interface CoachAnswer extends CoachReplyResult {
  /** Null when no model was called. */
  usage: AiUsage | null;
  /** Milliseconds from the call to the first sentence; null when no sentence was sent. */
  firstSentenceMs: number | null;
}

/** Everything about the person one question needs, read on the server: never from the model or the app. */
export interface CoachPerson extends CoachSources {
  prefs: CoachDietaryPrefs | null;
  screens: CoachScreens;
}

export interface CoachEvents {
  onStep: (step: CoachStep) => void;
  /** One checked sentence to append. */
  onSentence: (sentence: string) => void;
}

/**
 * The coach's pipeline, streamed (spec 033 AC10–AC14), as `streamAssistantQuestion`: the tools run over
 * the person's data; once the reading's facts are complete, `coachReplyStart` decides every fixed and
 * safety reply and stops the model; an answer is released sentence by sentence, each one checked. The
 * caller has already handled a question whose own safety terms skip the model (AC11). Throws
 * `AiUnavailableError` only when nothing was shown, so the assistant can still answer (AC3). The eval runs
 * this same function.
 */
export async function streamCoachQuestion(
  stream: StreamCoach,
  person: CoachPerson,
  request: Pick<AssistantAskRequest, 'question' | 'history' | 'topic'>,
  events: CoachEvents,
  now: () => number = Date.now,
): Promise<CoachAnswer> {
  const { flags, prefs, screens } = person;
  const context = coachContext(person.context);
  const toolbox = createCoachToolbox({ ...person, context });
  const checks = {
    questionSignals: assistantSafetySignals(request.question),
    context,
    flags,
    prefs,
    screens,
    reads: toolbox.reads,
  };
  const startedAt = now();
  const controller = new AbortController();
  const state: {
    header: CoachReadingHeader | null;
    start: CoachReplyStart | null;
    releaser: AnswerReleaser | null;
    refusal: AnswerRefusal | null;
    firstSentenceMs: number | null;
  } = { header: null, start: null, releaser: null, refusal: null, firstSentenceMs: null };

  const begin = (header: CoachReadingHeader) => {
    state.header = header;
    state.start = coachReplyStart({ ...checks, header });
    if (state.start.stream) state.releaser = createCoachReleaser(checks, state.start.cited);
    else controller.abort();
  };
  const release = (text: string, final: boolean) => {
    if (!state.releaser || state.refusal) return;
    const out = state.releaser.push(text, final);
    for (const sentence of out.sentences) {
      state.firstSentenceMs ??= now() - startedAt;
      events.onSentence(sentence);
    }
    if (out.refusal) {
      state.refusal = out.refusal;
      controller.abort();
    }
  };
  const finish = (usage: AiUsage, refusal: AnswerRefusal | null): CoachAnswer => {
    const { header, start, releaser, firstSentenceMs } = state;
    if (!header || !start) throw new Error('streamCoachQuestion: no reading');
    if (!start.stream) return { ...start.result, usage, firstSentenceMs };
    const shown = releaser?.shown ?? '';
    const reply = coachStreamedReply({ ...checks, header, cited: start.cited, shown, refusal });
    return { ...reply, usage, firstSentenceMs };
  };

  let result: CoachStreamResult;
  try {
    result = await stream(
      {
        context,
        history: request.history,
        topic: request.topic,
        question: request.question,
        screens,
      },
      toolbox,
      {
        signal: controller.signal,
        onStep: events.onStep,
        onPartial: (partial) => {
          if (!state.start && partial.header) begin(partial.header);
          release(partial.text, partial.textDone);
        },
      },
    );
  } catch (failure) {
    // Some sentences are on the screen: they stay, and the answer ends as incomplete (AC3).
    if (failure instanceof AiUnavailableError && state.releaser?.shown) {
      return finish(failure.usage, 'model_failed');
    }
    throw failure;
  }

  if (result.reading) {
    // The facts came after the text, or all at once: the whole reading decides now, never unchecked.
    const { reading } = result;
    if (!state.start) begin(reading);
    release(reading.text, true);
  }
  return finish(result.usage, state.refusal);
}

/** A stored catalog food as the coach's search reads it. */
export const coachFoodEntry = (food: CatalogFood, locale: Locale): CoachFoodEntry => ({
  id: food.id,
  origin: food.origin,
  nameEs: food.nameEs,
  nameEn: food.nameEn,
  synonymsEs: food.synonymsEs,
  popularity: food.popularity,
  per100g: food.per100g,
  unit: food.unit,
  servings: food.servings.map((s) => ({
    label: locale === 'en' ? s.labelEn : s.labelEs,
    grams: s.grams,
  })),
  allergens: [...food.allergens, ...food.traces],
  allergensCurated: food.allergensCurated ?? false,
  dietOrigin: food.dietOrigin ?? null,
  containsAlcohol: food.containsAlcohol ?? false,
});
