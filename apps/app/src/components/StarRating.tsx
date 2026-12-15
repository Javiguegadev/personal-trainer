import { COMMUNITY_LIMITS, type RatingSummary } from '@pt/contracts';
import { formatNumber } from '@pt/core';
import { tokens } from '@pt/ui';
import { Pressable, StyleSheet, View } from 'react-native';
import { useCommunityText } from '@/hooks/useCommunityText';
import { useI18n } from '@/hooks/useI18n';
import { useOnline } from '@/hooks/useOnline';
import { errorMessage } from '@/lib/errors';
import { AppText } from './AppText';
import { Button } from './Button';

const STARS = Array.from(
  { length: COMMUNITY_LIMITS.starsMax - COMMUNITY_LIMITS.starsMin + 1 },
  (_, index) => COMMUNITY_LIMITS.starsMin + index,
);

interface StarRatingProps {
  rating: RatingSummary;
  /** The user's own recipe: the aggregate only (AC9). */
  own: boolean;
  /** 1–5, or null for "Quitar mi valoración". */
  onRate: (stars: number | null) => void;
  pending: boolean;
  error: unknown;
  testID?: string;
}

/**
 * The stars of a recipe or a dish (spec 026 AC9): the mean to one decimal and the count, and five
 * buttons of 44 pt with their words ("4 estrellas de 5") to give or change the user's own, with "Quitar
 * mi valoración". Needs a connection.
 */
export function StarRating({ rating, own, onRate, pending, error, testID }: StarRatingProps) {
  const { t, format, locale } = useI18n();
  const online = useOnline();
  const text = useCommunityText();
  const s = t.community.stars;
  const mine = rating.mine;
  const disabled = !online || pending;
  const starLabel = (stars: number) =>
    stars === 1 ? s.starOne : format(s.starOther, { stars: formatNumber(stars, locale) });

  return (
    <View style={styles.section} testID={testID}>
      <AppText variant="label" accessibilityRole="header">
        {s.title}
      </AppText>
      <AppText weight="bold" testID={testID ? `${testID}-summary` : undefined}>
        {text.rating(rating)}
      </AppText>
      {own ? (
        <AppText tone="muted">{s.own}</AppText>
      ) : (
        <>
          <AppText tone="muted" testID={testID ? `${testID}-mine` : undefined}>
            {mine === null ? s.rateHint : format(s.mine, { stars: starLabel(mine) })}
          </AppText>
          <View role="radiogroup" aria-label={s.yours} style={styles.stars}>
            {STARS.map((stars) => {
              const filled = mine !== null && stars <= mine;
              return (
                <Pressable
                  key={stars}
                  role="radio"
                  aria-checked={mine === stars}
                  aria-disabled={disabled}
                  accessibilityLabel={starLabel(stars)}
                  disabled={disabled}
                  onPress={() => {
                    if (stars !== mine) onRate(stars);
                  }}
                  testID={testID ? `${testID}-star-${stars}` : undefined}
                  style={({ pressed }) => [
                    styles.star,
                    { opacity: disabled ? 0.5 : pressed ? 0.6 : 1 },
                  ]}
                >
                  <AppText variant="title" tone={filled ? 'warning' : 'muted'}>
                    {filled ? '★' : '☆'}
                  </AppText>
                </Pressable>
              );
            })}
          </View>
          {mine !== null ? (
            <View style={styles.remove}>
              <Button
                variant="ghost"
                label={s.remove}
                onPress={() => onRate(null)}
                disabled={disabled}
                testID={testID ? `${testID}-remove` : undefined}
              />
            </View>
          ) : null}
          {!online ? (
            <AppText tone="muted" testID={testID ? `${testID}-offline` : undefined}>
              {s.offline}
            </AppText>
          ) : null}
          {error ? (
            <AppText tone="danger" role="alert" testID={testID ? `${testID}-error` : undefined}>
              {errorMessage(error, t)}
            </AppText>
          ) : null}
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: tokens.space.xs },
  stars: { flexDirection: 'row', gap: tokens.space.xs },
  star: {
    minWidth: tokens.layout.minTouchTarget,
    minHeight: tokens.layout.minTouchTarget,
    alignItems: 'center',
    justifyContent: 'center',
  },
  remove: { alignSelf: 'flex-start' },
});
