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
  /** Energy with no macros known (a quick add of kcal only). */
  otherKcal: number;
}

export interface FoodWeek {
  days: FoodDayBar[];
  /** Mean kcal of the days with something logged; null when there is none. */
  averageKcal: number | null;
}

/**
 * The kcal of each day split by macro. Each item's kcal is shared by the energy of its macros (4, 4 and
 * 9 kcal per gram), so the bar is as tall as the day's kcal even when a label does not add up.
 */
export function foodWeek(
  items: readonly Pick<MealItem, 'localDate' | 'nutrients'>[],
  dates: readonly string[],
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
      if (energy === 0) {
        bar.otherKcal += n.kcal;
        continue;
      }
      bar.proteinKcal += (n.kcal * protein) / energy;
      bar.carbsKcal += (n.kcal * carbs) / energy;
      bar.fatKcal += (n.kcal * fat) / energy;
    }
    return bar;
  });
  const logged = days.filter((day) => day.logged);
  return {
    days,
    averageKcal:
      logged.length === 0
        ? null
        : Math.round(logged.reduce((sum, day) => sum + day.kcal, 0) / logged.length),
  };
}
