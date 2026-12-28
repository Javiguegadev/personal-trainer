import type { MealItem } from '@pt/contracts';

/** One bar of the week in Comida (spec 038 AC19). The four parts add up to `kcal`. */
export interface FoodDayBar {
  date: string;
  /** Something was logged: an empty day is not a day of zero. */
  logged: boolean;
  kcal: number;
  proteinKcal: number;
  carbsKcal: number;
  fatKcal: number;
  /** Energy no known macro explains: a quick add of kcal only, or alcohol. */
  otherKcal: number;
}

export interface FoodWeek {
  days: FoodDayBar[];
  /** Mean kcal of the finished days with something logged; null when there is none. */
  averageKcal: number | null;
}

/** How far the kcal of a label may be above the energy of its macros (rounding, fibre). */
const LABEL_TOLERANCE = 0.2;

/**
 * The kcal of each day split by macro, at 4, 4 and 9 kcal per gram. Small differences of a label are
 * shared among the macros; a larger rest (the alcohol of a wine, a quick add with only its protein) is
 * energy with no known macro, so the chart never shows protein nobody ate. The parts add up to the day.
 * Today is not in the average: it is still incomplete.
 */
export function foodWeek(
  items: readonly Pick<MealItem, 'localDate' | 'nutrients'>[],
  dates: readonly string[],
  today: string,
): FoodWeek {
  const days = dates.map((date): FoodDayBar => {
    const ofDay = items.filter((item) => item.localDate === date);
    const bar: FoodDayBar = {
      date,
      logged: ofDay.length > 0,
      kcal: 0,
      proteinKcal: 0,
      carbsKcal: 0,
      fatKcal: 0,
      otherKcal: 0,
    };
    for (const { nutrients: n } of ofDay) {
      bar.kcal += n.kcal;
      const protein = 4 * n.proteinG;
      const carbs = 4 * n.carbsG;
      const fat = 9 * n.fatG;
      const energy = protein + carbs + fat;
      const explained = n.kcal > energy * (1 + LABEL_TOLERANCE) ? energy : n.kcal;
      bar.otherKcal += n.kcal - explained;
      if (energy === 0) continue;
      bar.proteinKcal += (explained * protein) / energy;
      bar.carbsKcal += (explained * carbs) / energy;
      bar.fatKcal += (explained * fat) / energy;
    }
    return bar;
  });
  const logged = days.filter((day) => day.logged && day.date !== today);
  return {
    days,
    averageKcal:
      logged.length === 0
        ? null
        : Math.round(logged.reduce((sum, day) => sum + day.kcal, 0) / logged.length),
  };
}
