import Anthropic from '@anthropic-ai/sdk';
import type { AiFeature, ModelId } from './config';

/** The one SDK call the features use. Injected so tests and evals can swap it. */
export type CreateMessage = (
  params: Anthropic.MessageCreateParamsNonStreaming,
  /** `timeout` (ms) overrides the client's 30 s for one call (spec 025c). */
  options?: { signal?: AbortSignal; timeout?: number },
) => Promise<Anthropic.Message>;

export function createMessageFn(apiKey: string): CreateMessage {
  const client = new Anthropic({ apiKey, maxRetries: 2, timeout: 30_000 });
  return (params, options) => client.messages.create(params, options);
}

/**
 * The streaming SDK call (spec 019). `onText` gets the text block's whole text so far at every delta.
 * Resolves with the final message; when `signal` aborts it, with the last snapshot instead (its usage
 * so far, so the call can still be recorded), or rejects if nothing arrived.
 */
export type StreamMessage = (
  params: Anthropic.MessageCreateParamsNonStreaming,
  options: { signal?: AbortSignal; onText: (textSoFar: string) => void },
) => Promise<Anthropic.Message>;

export function createStreamFn(apiKey: string): StreamMessage {
  const client = new Anthropic({ apiKey, maxRetries: 2, timeout: 30_000 });
  return (params, { signal, onText }) => {
    const stream = client.messages.stream(params, { signal });
    stream.on('text', (_delta, snapshot) => onText(snapshot));
    return stream.finalMessage().catch((error: unknown) => {
      const snapshot = stream.currentMessage;
      if (signal?.aborted && snapshot) return snapshot;
      throw error;
    });
  };
}

export type AiCallStatus = 'ok' | 'refusal' | 'max_tokens' | 'invalid_output' | 'error';

/** What apps/api writes to `ai_usage` for every call (spec 001 AC12, BLUEPRINT §3 cost target). */
export interface AiUsage {
  feature: AiFeature;
  model: ModelId;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  latencyMs: number;
  status: AiCallStatus;
}

/** The model could not produce a usable answer. The API maps it to 503 `ai_unavailable`. */
export class AiUnavailableError extends Error {
  constructor(
    readonly status: Exclude<AiCallStatus, 'ok'>,
    readonly usage: AiUsage,
    message: string,
  ) {
    super(message);
    this.name = 'AiUnavailableError';
  }
}
