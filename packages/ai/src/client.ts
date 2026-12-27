import Anthropic from '@anthropic-ai/sdk';
import { redactText } from '@pt/core';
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
    // Settled here on an abort: when it comes from inside `onText`, the SDK's own promise may never settle
    // (1.8.0, found by the coach eval of spec 033), and the request would hang.
    return new Promise((resolve, reject) => {
      const stop = (error: unknown) => {
        const snapshot = stream.currentMessage;
        if (signal?.aborted && snapshot) resolve(snapshot);
        else reject(error);
      };
      const onAbort = () => stop(new Anthropic.APIUserAbortError());
      stream
        .finalMessage()
        .then(resolve, stop)
        .finally(() => signal?.removeEventListener('abort', onAbort));
      if (signal?.aborted) onAbort();
      else signal?.addEventListener('abort', onAbort, { once: true });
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
    /** The HTTP status Anthropic answered with, when the call failed there; null for any other failure. */
    readonly apiStatus: number | null = null,
  ) {
    super(message);
    this.name = 'AiUnavailableError';
  }
}

/** The longest explanation of the API kept in a failure's message. */
const API_MESSAGE_MAX = 200;

/**
 * Why a call threw, for the logs: Anthropic's status, error type and explanation ("API error 401
 * authentication_error: invalid x-api-key"). The explanation of a 4xx says what the API refuses; quoted
 * values and emails are taken out, so nothing the user wrote is kept (spec 018 AC12).
 */
export function callFailure(error: unknown): { detail: string; apiStatus: number | null } {
  if (error instanceof Anthropic.APIConnectionError) {
    return { detail: 'connection error', apiStatus: null };
  }
  if (!(error instanceof Anthropic.APIError)) return { detail: 'error', apiStatus: null };
  const status = typeof error.status === 'number' ? error.status : null;
  const kind = ['API error', status, error.errorCode ?? error.type].filter(Boolean).join(' ');
  const refused = status !== null && status >= 400 && status < 500;
  const why = refused && error.apiMessage ? redactText(error.apiMessage) : '';
  return { detail: why ? `${kind}: ${why.slice(0, API_MESSAGE_MAX)}` : kind, apiStatus: status };
}
