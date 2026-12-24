import { afterEach, describe, expect, it, vi } from 'vitest';
import { createStreamFn } from './client';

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
