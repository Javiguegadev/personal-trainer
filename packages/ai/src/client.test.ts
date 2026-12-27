import { afterEach, describe, expect, it, vi } from 'vitest';
import Anthropic from '@anthropic-ai/sdk';
import { callFailure, createMessageFn, createStreamFn } from './client';

const event = (type: string, data: object) =>
  `event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`;
const START =
  event('message_start', {
    message: {
      id: 'msg_1',
      type: 'message',
      role: 'assistant',
      model: 'claude-opus-5-6',
      content: [],
      stop_reason: null,
      stop_sequence: null,
      usage: { input_tokens: 7, output_tokens: 1 },
    },
  }) + event('content_block_start', { index: 0, content_block: { type: 'text', text: '' } });
const word = event('content_block_delta', {
  index: 0,
  delta: { type: 'text_delta', text: 'hola ' },
});

/** The API streaming these chunks, 2 ms apart, then open for ever: only an abort ends it. */
function streams(...chunks: string[]) {
  vi.stubGlobal('fetch', async () => {
    const body = new ReadableStream<Uint8Array>({
      async start(controller) {
        for (const chunk of chunks) {
          controller.enqueue(new TextEncoder().encode(chunk));
          await new Promise((resolve) => setTimeout(resolve, 2));
        }
      },
    });
    return new Response(body, { headers: { 'content-type': 'text/event-stream' } });
  });
}
const PARAMS = {
  model: 'claude-opus-5-6',
  max_tokens: 10,
  messages: [{ role: 'user' as const, content: 'x' }],
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('createStreamFn', () => {
  it('settles with what was written when the caller stops it from inside onText', async () => {
    streams(START, word, word + word, word);
    const controller = new AbortController();
    const message = await createStreamFn('key')(PARAMS, {
      signal: controller.signal,
      onText: () => controller.abort(),
    });
    expect(message.content).toMatchObject([{ type: 'text' }]);
    expect(message.usage.input_tokens).toBe(7);
  });

  it('rejects when it is stopped before anything arrived', async () => {
    streams();
    const controller = new AbortController();
    const call = createStreamFn('key')(PARAMS, {
      signal: controller.signal,
      onText: () => undefined,
    });
    controller.abort();
    await expect(call).rejects.toThrow();
  });
});

describe('callFailure', () => {
  /** The error the SDK throws when the API answers this. */
  async function sdkError(status: number, type: string, text: string): Promise<unknown> {
    vi.stubGlobal('fetch', async () =>
      Response.json({ type: 'error', error: { type, message: text } }, { status }),
    );
    return createMessageFn('key')(PARAMS).then(
      () => null,
      (error: unknown) => error,
    );
  }

  it('says the status, the type and the reason of a refusal', async () => {
    const error = await sdkError(400, 'invalid_request_error', 'Your credit balance is too low');
    expect(callFailure(error)).toEqual({
      detail: 'API error 400 invalid_request_error: Your credit balance is too low',
      apiStatus: 400,
    });
  });

  it('keeps no quoted value or email, and cuts a long reason', async () => {
    const error = await sdkError(
      400,
      'invalid_request_error',
      `bad "dos huevos" of ana@example.com ${'x'.repeat(500)}`,
    );
    const { detail } = callFailure(error);
    expect(detail).not.toMatch(/huevos|ana@/);
    expect(detail.length).toBeLessThan(260);
  });

  it('has no status for a lost connection or an error of ours', () => {
    expect(callFailure(new Anthropic.APIConnectionError({ message: 'x' }))).toEqual({
      detail: 'connection error',
      apiStatus: null,
    });
    expect(callFailure(new Error('dos huevos'))).toEqual({ detail: 'error', apiStatus: null });
  });
});
