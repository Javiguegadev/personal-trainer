import type { SafetyFlag } from '@pt/contracts';
import { numberKey, numberTokens } from '../assistant/numbers';
import { isPassageWithheld, knowledgePassage } from './corpus';
import { KNOWLEDGE_SOURCES } from './sources';

/**
 * The number check of an output that cites `guidelines-v2` passages (spec 029 AC10), with the rule of
 * spec 015: a number of the output is grounded when one of its readings is 0 or 1, a number of a cited
 * passage, the year of a cited passage's source, or a number the feature passes from its own context.
 * 030 and 033 use it; the questions assistant keeps its v1 validator.
 */

/** 0 and 1 are always allowed ("1 serie", "ninguna"), as in spec 015. */
const ALWAYS_ALLOWED = [0, 1];

/** The numbers the cited passages allow: their numbers and their sources' years; null for an unknown id. */
export function numbersOfPassages(ids: readonly string[]): number[] | null {
  const numbers: number[] = [];
  for (const id of new Set(ids)) {
    const passage = knowledgePassage(id);
    if (!passage) return null;
    numbers.push(...passage.numbers, KNOWLEDGE_SOURCES[passage.sourceId].year);
  }
  return numbers;
}

export type KnowledgeNumbersCheck =
  | { ok: true }
  | {
      ok: false;
      /** `withheld_passage`: a cited passage the user's flags withhold (a wrong citation). */
      reason: 'unknown_passage' | 'withheld_passage' | 'ungrounded_number';
      /** The numbers of the text that no source grounds (for `ungrounded_number`). */
      numbers: number[];
    };

export function checkKnowledgeNumbers(
  text: string,
  input: {
    passageIds: readonly string[];
    flags?: readonly SafetyFlag[];
    /** Numbers the feature computed or read from the user's own data. */
    extraNumbers?: readonly number[];
  },
): KnowledgeNumbersCheck {
  for (const id of input.passageIds) {
    const passage = knowledgePassage(id);
    if (!passage) return { ok: false, reason: 'unknown_passage', numbers: [] };
    if (input.flags && isPassageWithheld(passage, input.flags)) {
      return { ok: false, reason: 'withheld_passage', numbers: [] };
    }
  }
  const allowed = new Set(
    [
      ...ALWAYS_ALLOWED,
      ...(numbersOfPassages(input.passageIds) ?? []),
      ...(input.extraNumbers ?? []),
    ].map(numberKey),
  );
  const ungrounded = numberTokens(text)
    .filter((readings) => !readings.some((n) => allowed.has(numberKey(n))))
    .map((readings) => readings[0]!);
  return ungrounded.length === 0
    ? { ok: true }
    : { ok: false, reason: 'ungrounded_number', numbers: ungrounded };
}
