import type { MealPhoto, MealType } from '@pt/contracts';
import { formatWeekdayLongDay } from '@pt/core';
import { useI18n } from './useI18n';

/**
 * What a screen reader says of a photo: "Foto de la comida del martes 29", never what is on it (spec 043).
 * With more than one in the meal, also which one it is.
 */
export function useMealPhotoName() {
  const { t, format, locale } = useI18n();
  const p = t.food.photos;
  const nameOf = (photo: MealPhoto, index: number, count: number) => {
    const text = format(p.name, {
      meal: p.ofMeal[photo.mealType],
      day: formatWeekdayLongDay(photo.localDate, locale),
    });
    return count > 1
      ? `${text}, ${format(p.position, { index: String(index + 1), count: String(count) })}`
      : text;
  };
  const addTo = (mealType: MealType) => format(p.addLabel, { meal: t.food.meals[mealType] });
  return { nameOf, addTo };
}
