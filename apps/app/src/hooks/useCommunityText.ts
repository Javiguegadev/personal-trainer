import type { RatingCount } from '@pt/contracts';
import { formatNumber } from '@pt/core';
import { useI18n } from './useI18n';

/**
 * The words of the community's numbers (spec 026 AC5, AC6): "4,6 de 5 · 12 valoraciones", "Guardada 3
 * veces", "20 recetas".
 */
export function useCommunityText() {
  const { t, format, locale } = useI18n();
  const c = t.community;
  const b = c.browse;
  const count = (n: number) => formatNumber(n, locale);
  return {
    rating: (rating: RatingCount): string =>
      rating.mean === null || rating.count === 0
        ? c.ratingNone
        : format(c.rating, {
            mean: formatNumber(rating.mean, locale, 1),
            count:
              rating.count === 1
                ? c.ratingsOne
                : format(c.ratingsOther, { count: count(rating.count) }),
          }),
    saves: (saveCount: number): string =>
      saveCount === 0
        ? c.savesNone
        : saveCount === 1
          ? c.savesOne
          : format(c.savesOther, { count: count(saveCount) }),
    recipes: (total: number): string =>
      total === 0
        ? b.countNone
        : total === 1
          ? b.countOne
          : format(b.countOther, { count: count(total) }),
  };
}
