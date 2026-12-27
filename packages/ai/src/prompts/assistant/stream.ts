import type Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { ASSISTANT_LIMITS, AssistantReadingSchema, type AssistantReading } from '@pt/contracts';
import { GUIDELINES } from '@pt/core';
import {
  AiUnavailableError,
  type AiCallStatus,
  type AiUsage,
  type StreamMessage,
  callFailure,
} from '../../client';
import { FEATURES, costUsd } from '../../config';
import {
  ASSISTANT_SYSTEM_PROMPT,
  assistantGuidelinesBlock,
  assistantUserText,
  type AssistantAskInput,
} from './index';
import { partialAssistantReading, type PartialAssistantReading } from './partial';

export interface AssistantStreamHandlers {
  /** The reading so far, at every chunk the model writes. */
  onPartial: (partial: PartialAssistantReading) => void;
  /**
   * Stops the model once the caller has what it needs: a reply decided from the facts, or a sentence
   * that failed its check (spec 019 AC2, AC5).
   */
  signal?: AbortSignal;
}

export interface AssistantStreamResult {
  /** The whole reading; null when the caller stopped the model. */
  reading: AssistantReading | null;
  /** The call to record in `ai_usage`, also when it was stopped. */
  usage: AiUsage;
}

/** Throws `AiUnavailableError` (with the usage to record) on an API error, a time-out or a bad output. */
export type StreamAssistant = (
  input: AssistantAskInput,
  handlers: AssistantStreamHandlers,
) => Promise<AssistantStreamResult>;

/**
 * The questions assistant's call, streamed (spec 019): the same model, settings, cached system prompt
 * and structured output as `createAssistantAsker`, with the reading reported as it is written.
 */
export function createAssistantStreamer(
  streamMessage: StreamMessage,
  now: () => number = Date.now,
): StreamAssistant {
  const config = FEATURES.assistant;
  const guidelines = assistantGuidelinesBlock(GUIDELINES);
  const format = zodOutputFormat(AssistantReadingSchema);

  return async (input, handlers) => {
    const startedAt = now();
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, ASSISTANT_LIMITS.timeoutMs);
    const stop = () => controller.abort();
    handlers.signal?.addEventListener('abort', stop);

    let message: Anthropic.Message | null;
    let failure: ReturnType<typeof callFailure> | null = null;
    try {
      message = await streamMessage(
        {
          model: config.model,
          max_tokens: config.maxTokens,
          output_config: { effort: config.effort, format },
          // The switch of a listed account (AC14); otherwise the evaluated mode, thinking first.
          ...(input.thinking === 'off' ? { thinking: { type: 'disabled' as const } } : {}),
          // The same blocks as `createAssistantAsker`, so both share the cached prefix.
          system: [
            { type: 'text', text: ASSISTANT_SYSTEM_PROMPT },
            { type: 'text', text: guidelines, cache_control: { type: 'ephemeral' } },
          ],
          messages: [{ role: 'user', content: [{ type: 'text', text: assistantUserText(input) }] }],
        },
        {
          signal: controller.signal,
          onText: (textSoFar) => {
            if (!controller.signal.aborted) handlers.onPartial(partialAssistantReading(textSoFar));
          },
        },
      );
    } catch (error) {
      message = null;
      failure = callFailure(error);
    } finally {
      clearTimeout(timer);
      handlers.signal?.removeEventListener('abort', stop);
    }

    const u = message?.usage;
    const inputTokens = u
      ? u.input_tokens + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0)
      : 0;
    const outputTokens = u?.output_tokens ?? 0;
    const usage = (status: AiCallStatus): AiUsage => ({
      feature: 'assistant',
      model: config.model,
      inputTokens,
      outputTokens,
      costUsd: costUsd(config.model, inputTokens, outputTokens),
      latencyMs: now() - startedAt,
      status,
    });
    const fail = (
      status: Exclude<AiCallStatus, 'ok'>,
      detail: string,
      apiStatus: number | null = null,
    ): never => {
      throw new AiUnavailableError(status, usage(status), `assistant: ${detail}`, apiStatus);
    };

    if (handlers.signal?.aborted && !timedOut) return { reading: null, usage: usage('ok') };
    if (timedOut) return fail('error', 'time-out');
    if (!message) return fail('error', failure?.detail ?? 'error', failure?.apiStatus);
    if (message.stop_reason === 'refusal' || message.stop_reason === 'max_tokens') {
      return fail(message.stop_reason, message.stop_reason);
    }
    // The answer may come after thinking blocks: read the text block by type, not by position.
    const text = message.content.find((block) => block.type === 'text')?.text;
    let json: unknown;
    try {
      json = JSON.parse(text ?? '');
    } catch {
      json = undefined;
    }
    const parsed = AssistantReadingSchema.safeParse(json);
    if (!parsed.success) return fail('invalid_output', 'the output does not match the schema');
    return { reading: parsed.data, usage: usage('ok') };
  };
}
