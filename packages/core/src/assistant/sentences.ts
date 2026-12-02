/**
 * Sentences of a streamed text (spec 019 AC4), for the assistant's answer released sentence by
 * sentence.
 */

export interface SentenceSplit {
  /**
   * The complete sentences, each with the whitespace that came before it, so that joining them gives
   * the text back (line breaks and lists keep their shape).
   */
  sentences: string[];
  /** What may still go on; empty with `final`. */
  rest: string;
}

const TERMINATORS = new Set(['.', '!', '?', '…']);
/** Closing marks that stay with the sentence they close. */
const CLOSERS = new Set(['"', '”', '’', "'", '»', ')', ']']);
/** Openings stripped from the word before a period, so "(p." reads as "p". */
const OPENINGS = /^[([¿¡"“'«]+/;
/** Words whose period does not end a sentence (es/en): "p. ej.", "aprox.", "cols.", "e.g."… */
const ABBREVIATIONS = new Set(['p', 'ej', 'aprox', 'col', 'cols', 'dr', 'dra', 'e.g', 'i.e', 'vs']);

const isSpace = (c: string | undefined) => c !== undefined && /\s/.test(c);

/** The word right before position `end` (exclusive) and where it starts. */
function wordBefore(text: string, end: number): { word: string; start: number } {
  let start = end;
  while (start > 0 && !isSpace(text[start - 1])) start -= 1;
  return { word: text.slice(start, end), start };
}

/** Only whitespace between the start of the line and `index`. */
function atLineStart(text: string, index: number): boolean {
  for (let i = index - 1; i >= 0; i -= 1) {
    if (text[i] === '\n') return true;
    if (!isSpace(text[i])) return false;
  }
  return true;
}

/** Whether the period at `index` belongs to an abbreviation or a list number, not a sentence end. */
function periodContinues(text: string, index: number): boolean {
  const { word, start } = wordBefore(text, index);
  const bare = word.replace(OPENINGS, '').toLowerCase();
  if (ABBREVIATIONS.has(bare)) return true;
  return /^\d+$/.test(bare) && atLineStart(text, start);
}

/**
 * Cuts a streamed text into complete sentences (spec 019 AC4). A sentence ends at `.`, `!`, `?` or `…`
 * (with any closing quote or bracket) followed by whitespace, or at a line break; never inside a number
 * ("1.6", "2.000"), after a common abbreviation or after a list number at the start of a line. Without
 * `final`, a mark at the very end waits for the next character ("1." may become "1.6").
 */
export function splitSentences(buffer: string, final: boolean): SentenceSplit {
  const sentences: string[] = [];
  let start = 0;
  const cut = (end: number) => {
    // Never a sentence of whitespace only: it waits for the next words.
    if (buffer.slice(start, end).trim() === '') return;
    sentences.push(buffer.slice(start, end));
    start = end;
  };

  for (let i = 0; i < buffer.length; i += 1) {
    const c = buffer[i] as string;
    if (c === '\n') {
      cut(i);
      continue;
    }
    if (!TERMINATORS.has(c)) continue;
    let end = i + 1;
    while (end < buffer.length && CLOSERS.has(buffer[end] as string)) end += 1;
    if (!isSpace(buffer[end])) continue;
    if (c === '.' && periodContinues(buffer, i)) continue;
    cut(end);
    i = end - 1;
  }

  const rest = buffer.slice(start);
  if (!final) return { sentences, rest };
  if (rest.trim() !== '') sentences.push(rest.replace(/\s+$/, ''));
  return { sentences, rest: '' };
}
