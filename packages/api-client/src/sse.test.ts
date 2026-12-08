import { describe, expect, it } from 'vitest';
import { createSseParser, readSse } from './sse';

function collect(chunks: string[]) {
  const data: string[] = [];
  const parser = createSseParser((d) => data.push(d));
  for (const chunk of chunks) parser.push(chunk);
  parser.end();
  return data;
}

describe('createSseParser (spec 019 AC10)', () => {
  it('gives the data of each event, in order', () => {
    expect(collect(['data: {"a":1}\n\ndata: {"b":2}\n\n'])).toEqual(['{"a":1}', '{"b":2}']);
  });

  it('joins an event split across chunks, anywhere, even inside a line ending', () => {
    const stream = 'data: {"type":"sentence","text":"Hola."}\r\n\r\ndata: {"type":"done"}\r\n\r\n';
    for (let size = 1; size <= stream.length; size += 1) {
      const chunks: string[] = [];
      for (let i = 0; i < stream.length; i += size) chunks.push(stream.slice(i, i + size));
      expect(collect(chunks)).toEqual(['{"type":"sentence","text":"Hola."}', '{"type":"done"}']);
    }
  });

  it('joins the data lines of one event and skips comments, ids and event names', () => {
    expect(collect([': keep-alive\nid: 1\nevent: x\ndata: a\ndata: b\n\n'])).toEqual(['a\nb']);
    expect(collect(['data:sin espacio\n\n'])).toEqual(['sin espacio']);
  });

  it('gives a last event that the stream ended without a blank line', () => {
    expect(collect(['data: {"a":1}'])).toEqual(['{"a":1}']);
    expect(collect(['\n\n'])).toEqual([]);
  });
});

/** A response whose body arrives in the given byte chunks. */
function streamed(chunks: Uint8Array[]): Response {
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(chunk);
      controller.close();
    },
  });
  return new Response(body);
}

describe('readSse', () => {
  it('decodes UTF-8 characters cut between chunks', async () => {
    const bytes = new TextEncoder().encode('data: ¿Cuánta proteína?\n\n');
    const data: string[] = [];
    // Cut inside the two bytes of "¿" and of "á".
    await readSse(streamed([bytes.slice(0, 7), bytes.slice(7, 12), bytes.slice(12)]), (d) =>
      data.push(d),
    );
    expect(data).toEqual(['¿Cuánta proteína?']);
  });

  it('reads the whole text when the body cannot be read as a stream (AC10)', async () => {
    const data: string[] = [];
    const whole = {
      body: null,
      text: async () => 'data: uno\n\ndata: dos\n\n',
    } as unknown as Response;
    await readSse(whole, (d) => data.push(d));
    expect(data).toEqual(['uno', 'dos']);
  });
});
