import { AssistantReadingSchema, type AssistantReading } from '@pt/contracts';
import type { z } from 'zod';

/** The model's reading without its text: the fields it writes first (spec 019). */
export type AssistantReadingFacts = Omit<AssistantReading, 'text' | 'language'>;

/** What a streamed reading says so far (spec 019 AC2). */
export interface PartialReading<Facts> {
  /** Every field but the text, once all of them are complete and valid; null before. */
  header: Facts | null;
  /** The answer's text so far, unescaped; empty before its string starts. */
  text: string;
  /** The text's closing quote has arrived. */
  textDone: boolean;
}
export type PartialAssistantReading = PartialReading<AssistantReadingFacts>;

const HeaderSchema = AssistantReadingSchema.omit({ text: true, language: true });

const isSpace = (c: string | undefined) => c === ' ' || c === '\n' || c === '\r' || c === '\t';

function skipSpace(json: string, i: number): number {
  while (isSpace(json[i])) i += 1;
  return i;
}

interface StringRead {
  /** The decoded value of the complete part (an unfinished escape is left out). */
  value: string;
  /** The closing quote was found. */
  complete: boolean;
  /** The index after the closing quote (or the end of the input). */
  end: number;
}

/** Reads a JSON string starting at `i` (its opening quote), as far as it goes. */
function readString(json: string, i: number): StringRead {
  let j = i + 1;
  let safeEnd = j;
  while (j < json.length) {
    const c = json[j];
    if (c === '"') {
      return { value: JSON.parse(json.slice(i, j + 1)) as string, complete: true, end: j + 1 };
    }
    if (c === '\\') {
      const escape = json[j + 1];
      if (escape === undefined) break;
      const length = escape === 'u' ? 6 : 2;
      if (j + length > json.length) break;
      j += length;
    } else {
      j += 1;
    }
    safeEnd = j;
  }
  return {
    value: JSON.parse(`${json.slice(i, safeEnd)}"`) as string,
    complete: false,
    end: json.length,
  };
}

/** The end (exclusive) of the JSON value at `i`, or -1 while it is incomplete. */
function valueEnd(json: string, i: number): number {
  if (json[i] === '"') {
    const read = readString(json, i);
    return read.complete ? read.end : -1;
  }
  if (json[i] === '[' || json[i] === '{') {
    let depth = 0;
    let j = i;
    while (j < json.length) {
      const c = json[j];
      if (c === '"') {
        const read = readString(json, j);
        if (!read.complete) return -1;
        j = read.end;
        continue;
      }
      if (c === '[' || c === '{') depth += 1;
      if (c === ']' || c === '}') {
        depth -= 1;
        if (depth === 0) return j + 1;
      }
      j += 1;
    }
    return -1;
  }
  // A literal (null, true, false, a number): complete once something follows it.
  let j = i;
  while (j < json.length && !isSpace(json[j]) && json[j] !== ',' && json[j] !== '}') j += 1;
  return j < json.length ? j : -1;
}

/**
 * Reads the model's structured reading while it streams (spec 019 AC2): the fields that are complete,
 * and the answer's text as far as it goes. The text is plain JSON string content, so its escapes are
 * decoded; an escape cut in half waits for the next chunk.
 */
export function partialReading<Facts>(
  json: string,
  headerSchema: z.ZodType<Facts>,
): PartialReading<Facts> {
  const fields: Record<string, unknown> = {};
  let text = '';
  let textDone = false;

  let i = skipSpace(json, 0);
  if (json[i] === '{') {
    i += 1;
    for (;;) {
      i = skipSpace(json, i);
      if (json[i] === ',') {
        i += 1;
        continue;
      }
      if (json[i] !== '"') break;
      const key = readString(json, i);
      if (!key.complete) break;
      i = skipSpace(json, key.end);
      if (json[i] !== ':') break;
      i = skipSpace(json, i + 1);
      if (key.value === 'text') {
        if (json[i] !== '"') break;
        const read = readString(json, i);
        text = read.value;
        textDone = read.complete;
        if (!read.complete) break;
        i = read.end;
        continue;
      }
      const end = valueEnd(json, i);
      if (end < 0) break;
      try {
        fields[key.value] = JSON.parse(json.slice(i, end));
      } catch {
        break;
      }
      i = end;
    }
  }

  const header = headerSchema.safeParse(fields);
  return { header: header.success ? header.data : null, text, textDone };
}

export const partialAssistantReading = (json: string): PartialAssistantReading =>
  partialReading(json, HeaderSchema);
