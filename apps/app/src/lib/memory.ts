import type { MemoryPattern, MemoryRefusal } from '@pt/contracts';
import { formatList } from '@pt/core';
import { format, type Locale, type Messages } from '@pt/i18n';

/** The device's zone, to read the hour the sessions started at (spec 032 AC5). */
export const deviceTimeZone = (): string =>
  Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

/** "Sueles desayunar avena": the fixed wording of a habit of the logs (spec 032 AC5). */
export function patternText(pattern: MemoryPattern, t: Messages, locale: Locale): string {
  const p = t.memory.patterns;
  switch (pattern.kind) {
    case 'usual_food': {
      const food = pattern.foodName.charAt(0).toLocaleLowerCase(locale) + pattern.foodName.slice(1);
      return format(p.usualFood[pattern.mealType], { food });
    }
    case 'training_time':
      return p.trainingTime[pattern.part];
    case 'training_days': {
      const names = pattern.weekdays.map(
        (day) => t.week.weekdayLong[day as keyof Messages['week']['weekdayLong']],
      );
      return format(p.trainingDays, { days: formatList(names, locale) });
    }
  }
}

/** Whether "Tus datos" has a field for what the memory refused (AC10). */
export const refusalHasField = (reason: MemoryRefusal): boolean =>
  reason === 'health' || reason === 'field';
