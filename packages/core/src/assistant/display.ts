import type { GuidelineSource } from './guidelines';

/** The reference of a guideline source as "Fuentes de datos" shows it (spec 015 AC19). */
export function guidelineReference(
  source: Pick<GuidelineSource, 'authors' | 'title' | 'publication' | 'year'>,
): string {
  const sentence = (text: string) => (/[.!?]$/.test(text) ? text : `${text}.`);
  return `${sentence(source.authors)} ${sentence(source.title)} ${source.publication}, ${source.year}.`;
}

/**
 * A number with its separators and, when it follows at once, a unit the app uses for energy, mass or a
 * share ("1,4", "2.150 kcal", "120g", "0.5 %"). The unit must end there: "2 gramos" hides only the 2.
 */
const NUMBER_WITH_UNIT = /\d+(?:[.,]\d+)*(?:\s?(?:kcal|cal|kg|lbs?|g|%)(?![\p{L}\d]))?/gu;

/**
 * An answer kept on the device as it shows once `ed_soft_stop` is set (spec 015 AC14, decided with the
 * human on 2026-11-30): new answers have no digits, and older ones show theirs hidden, as every other
 * screen hides the numbers with that flag (spec 003 AC11).
 */
export function maskAnswerNumbers(text: string): string {
  return text.replace(NUMBER_WITH_UNIT, '…');
}
