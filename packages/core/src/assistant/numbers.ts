import { roundTo } from '../units';
import { normalizeAssistantText } from './safety';

/**
 * The numbers of an answer and of its sources (spec 015 AC7), compared without their sign and with the
 * separators normalized: a group of exactly 3 digits after the last separator means thousands
 * ("2.000", "2,000" → 2000); otherwise the last separator is the decimal one ("1,6", "1.6" → 1.6,
 * "1.234,5" → 1234.5). PROVISIONAL: the eval measures how many good answers it refuses.
 */

const NUMBER_TOKEN = /\d+(?:[.,]\d+)*/g;

export function parseNumberToken(token: string): number {
  const groups = token.split(/[.,]/);
  if (groups.length === 1) return Number(token);
  const last = groups[groups.length - 1]!;
  if (last.length === 3) return Number(groups.join(''));
  return Number(`${groups.slice(0, -1).join('')}.${last}`);
}

/**
 * Every way a token can be read: "1,614" is 1614 or the factor 1.614 (the slice keeps 3 decimals for
 * the activity factors), so an answer is grounded when either reading is. A group ending in 0 is only
 * thousands ("1.800" is never 1.8: the slice would say "1,8").
 */
export function numberReadings(token: string): number[] {
  const groups = token.split(/[.,]/);
  const primary = parseNumberToken(token);
  const last = groups[1];
  if (groups.length !== 2 || last?.length !== 3 || last.endsWith('0')) return [primary];
  return [primary, Number(`${groups[0]}.${groups[1]}`)];
}

/** Every number written in a text, in order (the first reading of each). */
export function numbersInText(text: string): number[] {
  return [...text.matchAll(NUMBER_TOKEN)].map((match) => parseNumberToken(match[0]));
}

/** Every number token of a text with its possible readings. */
export function numberTokens(text: string): number[][] {
  return [...text.matchAll(NUMBER_TOKEN)].map((match) => numberReadings(match[0]));
}

/** The comparison key of a number: its absolute value, rounded to 4 decimals. */
export const numberKey = (value: number): string => String(roundTo(Math.abs(value), 4));

/**
 * Every number in a value: its numbers, the numbers written in its strings (names, dates) and, for a
 * field in minutes, the same time in hours ("330" → 5.5, and 5 h 30 min), as an answer says it; for one
 * in seconds (`durationS`), the same time in minutes.
 */
export function numbersInValue(value: unknown, key = ''): number[] {
  if (typeof value === 'number') {
    if (key === 'durationS') return [value, Math.floor(value / 60), value % 60];
    if (!/minutes/i.test(key)) return [value];
    return [value, roundTo(value / 60, 1), Math.floor(value / 60), value % 60];
  }
  if (typeof value === 'string') return numbersInText(value);
  if (Array.isArray(value)) return value.flatMap((item) => numbersInValue(item, key));
  if (value !== null && typeof value === 'object') {
    return Object.entries(value).flatMap(([k, v]) => numbersInValue(v, k));
  }
  return [];
}

// ── Amounts in words (domain review 2026-11-27) ────────────────────────────────────────────────────

const NUMBER_WORDS = [
  // es ("un"/"una" are left out: "un 20 %" is a digit amount)
  'dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|doce|trece|catorce|quince',
  'dieci\\w+|veinte|veinti\\w+|treinta|cuarenta|cincuenta|sesenta|setenta|ochenta|noventa',
  'cien|ciento|doscient[oa]s|trescient[oa]s|cuatrocient[oa]s|quinient[oa]s|seiscient[oa]s',
  'setecient[oa]s|ochocient[oa]s|novecient[oa]s|mil',
  // en
  'two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|\\w+teen|twenty|thirty|forty',
  'fifty|sixty|seventy|eighty|ninety|hundred|thousand|half',
].join('|');
const AMOUNT_UNITS =
  '(kcal|kilocalorias|calorias|calories|kilos?|kg|gramos?|grams?|g|libras?|pounds?|lbs?|%|por ciento|percent)';
const SPELLED_AMOUNT = new RegExp(
  // The unit starts a word: "three moderate runnin|g" is not "g".
  `\\b(${NUMBER_WORDS})\\b( [^\\s\\d]+){0,2}? ?(?<![\\w])${AMOUNT_UNITS}(?![\\w])`,
);
/**
 * "Medio kilo", "media libra", "once kilos": only right before the unit, so "la media de calorías" (the
 * average) and the English "once" are fine.
 */
const SPELLED_HALF = new RegExp(`\\b(medio|media|once) ${AMOUNT_UNITS}(?![\\w])`);

/**
 * An amount written in words ("mil doscientas calorías", "baja tres kilos", "two thousand calories"):
 * the digit checks cannot see it, so an answer with one is refused (the prompt asks for digits).
 */
export function hasSpelledAmount(text: string): boolean {
  const plain = normalizeAssistantText(text);
  return SPELLED_AMOUNT.test(plain) || SPELLED_HALF.test(plain);
}
