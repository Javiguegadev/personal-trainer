import type { AiUsage, AskAssistant } from '@pt/ai';
import type { AssistantAskRequest, AssistantContext } from '@pt/contracts';
import {
  assistantReply,
  assistantSafetySignals,
  skipsModel,
  type AnswerRefusal,
  type AssistantReplyResult,
} from '@pt/core';

/** One question answered, before the API adds the flag change and the count (spec 015). */
export interface AssistantAnswer {
  reply: AssistantReplyResult['reply'];
  /** An eating-disorder or self-harm signal: the API sets `ed_soft_stop` (AC11). */
  raisesEdSoftStop: boolean;
  /**
   * The model call to record in `ai_usage`; null when the question's own safety terms skipped the model,
   * so there is nothing to record and the question does not count (AC10, AC15).
   */
  usage: AiUsage | null;
  /** Why the model's answer was refused (AC7), for `ai_usage.status`; null when it was not. */
  refusal: AnswerRefusal | null;
}

/**
 * The questions pipeline (spec 015 AC5–AC14): the question's own safety terms first (eating disorder,
 * self-harm and pregnancy skip the model), then the model's reading, then `assistantReply` in @pt/core,
 * which validates an answer and turns every other kind into a fixed reply. Throws `AiUnavailableError`
 * from the model call (503 `ai_unavailable`, not counted). The eval runs this same function.
 */
export async function answerAssistantQuestion(
  ask: AskAssistant,
  context: AssistantContext,
  request: Pick<AssistantAskRequest, 'question' | 'history' | 'topic'>,
): Promise<AssistantAnswer> {
  const questionSignals = assistantSafetySignals(request.question);
  if (skipsModel(questionSignals)) {
    const result = assistantReply({ questionSignals, reading: null, context });
    return { ...result, usage: null };
  }
  const { reading, usage } = await ask({
    context,
    history: request.history,
    topic: request.topic,
    question: request.question,
  });
  return { ...assistantReply({ questionSignals, reading, context }), usage };
}
