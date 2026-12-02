/**
 * The sentences of an assistant answer (spec 019 AC3), so the app can reveal it one sentence after
 * another. Joining them gives the text back: each sentence keeps the whitespace before it, so line
 * breaks keep their shape.
 */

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
 * Cuts a text into sentences. A sentence ends at `.`, `!`, `?` or `…` (with any closing quote or
 * bracket) followed by whitespace, or at a line break; never inside a number ("1.6", "2.000"), after
 * a common abbreviation or after a list number at the start of a line. Opening `¿` and `¡` stay with
 * their sentence. Whitespace-only text has no sentence.
 */
export function splitSentences(text: string): string[] {
  const sentences: string[] = [];
  let start = 0;
  const cut = (end: number) => {
    // Never a sentence of whitespace only: it joins the next words.
    if (text.slice(start, end).trim() === '') return;
    sentences.push(text.slice(start, end));
    start = end;
  };

  for (let i = 0; i < text.length; i += 1) {
    const c = text[i] as string;
    if (c === '\n') {
      cut(i);
      continue;
    }
    if (!TERMINATORS.has(c)) continue;
    let end = i + 1;
    while (end < text.length && CLOSERS.has(text[end] as string)) end += 1;
    if (!isSpace(text[end])) continue;
    if (c === '.' && periodContinues(text, i)) continue;
    cut(end);
    i = end - 1;
  }

  const rest = text.slice(start);
  if (rest.trim() !== '') sentences.push(rest);
  else if (sentences.length > 0) sentences[sentences.length - 1] += rest;
  return sentences;
}
