/**
 * The assistant's answer sentence by sentence (spec 019): the text the model streams is cut into
 * sentences, and each one is checked (`checkAssistantSentence`) before the API sends it. An answer
 * whose every sentence passes is exactly an answer `validateAssistantAnswer` accepts (AC3).
 */

import { ASSISTANT_LIMITS, type AssistantContext } from '@pt/contracts';
import { checkAssistantSentence, type AnswerRefusal } from './answer';
import type { GuidelinePassage } from './guidelines';
import { splitSentences } from './sentences';

export { splitSentences, type SentenceSplit } from './sentences';

export interface AnswerRelease {
  /** The sentences checked in this push, to send in order. */
  sentences: string[];
  /** Why the answer stopped; once set, nothing more is released. */
  refusal: AnswerRefusal | null;
}

export interface AnswerReleaser {
  /**
   * Takes the whole text streamed so far (it only grows) and returns the sentences now complete and
   * checked. With `final`, the last sentence too.
   */
  push(textSoFar: string, final: boolean): AnswerRelease;
  /** Everything released so far (the first sentence without its leading whitespace). */
  readonly shown: string;
}

/**
 * Releases a streamed answer sentence by sentence (spec 019 AC3, AC5), after its citations passed
 * `checkAssistantCitations`. A sentence that fails its check, or would take the shown text past 700
 * characters, stops the answer: the sentences before it stay released.
 */
export function createAnswerReleaser(input: {
  context: AssistantContext;
  passages: readonly GuidelinePassage[];
}): AnswerReleaser {
  let consumed = 0;
  let shown = '';
  let refusal: AnswerRefusal | null = null;
  return {
    get shown() {
      return shown;
    },
    push(textSoFar, final) {
      if (refusal) return { sentences: [], refusal };
      const { sentences } = splitSentences(textSoFar.slice(consumed), final);
      const released: string[] = [];
      for (const raw of sentences) {
        const sentence = shown === '' ? raw.trimStart() : raw;
        const failed =
          checkAssistantSentence(sentence, input) ??
          (shown.length + sentence.length > ASSISTANT_LIMITS.answerMax ? 'too_long' : null);
        if (failed) {
          refusal = failed;
          break;
        }
        consumed += raw.length;
        shown += sentence;
        released.push(sentence);
      }
      return { sentences: released, refusal };
    },
  };
}
