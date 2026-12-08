/**
 * Server-sent events, as the assistant's answer streams them (spec 019 AC1, AC10): each event's
 * `data:` lines, joined. Only what the API sends is read: no `retry:` and no reconnection.
 */

export interface SseParser {
  /** The next piece of text: it may end anywhere, even inside a line or a line ending. */
  push(chunk: string): void;
  /** The stream ended: an event without its blank line still counts. */
  end(): void;
}

export function createSseParser(onData: (data: string) => void): SseParser {
  let buffer = '';
  let data: string[] = [];

  const dispatch = () => {
    if (data.length > 0) onData(data.join('\n'));
    data = [];
  };
  const line = (text: string) => {
    if (text === '') return dispatch();
    if (text.startsWith(':')) return;
    const colon = text.indexOf(':');
    const field = colon === -1 ? text : text.slice(0, colon);
    if (field !== 'data') return;
    const value = colon === -1 ? '' : text.slice(colon + 1);
    data.push(value.startsWith(' ') ? value.slice(1) : value);
  };

  return {
    push(chunk) {
      buffer += chunk;
      for (;;) {
        const end = buffer.search(/\r\n|\r|\n/);
        if (end === -1) return;
        // A lone "\r" at the very end may be the first half of "\r\n": wait for the next chunk.
        if (buffer[end] === '\r' && end === buffer.length - 1) return;
        const length = buffer.startsWith('\r\n', end) ? 2 : 1;
        line(buffer.slice(0, end));
        buffer = buffer.slice(end + length);
      }
    },
    end() {
      if (buffer !== '') line(buffer.replace(/\r$/, ''));
      buffer = '';
      dispatch();
    },
  };
}

/**
 * Reads a response's events as they arrive (`expo/fetch` on iOS and Android, the browser's `fetch` on
 * the web). A body that cannot be read as a stream is read whole: the events then come at once.
 */
export async function readSse(response: Response, onData: (data: string) => void): Promise<void> {
  const parser = createSseParser(onData);
  const reader = response.body?.getReader?.();
  if (!reader) {
    parser.push(await response.text());
    parser.end();
    return;
  }
  const decoder = new TextDecoder();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parser.push(decoder.decode(value, { stream: true }));
  }
  parser.push(decoder.decode());
  parser.end();
}
