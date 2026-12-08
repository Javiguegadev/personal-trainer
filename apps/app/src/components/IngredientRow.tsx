import type { RecipeIngredient } from '@pt/contracts';
import { formatNumber, formatPortion } from '@pt/core';
import { tokens } from '@pt/ui';
import { Pressable, StyleSheet, View } from 'react-native';
import { useI18n } from '@/hooks/useI18n';
import { useTheme } from '@/hooks/useTheme';
import { AppText } from './AppText';

interface IngredientRowProps {
  ingredient: RecipeIngredient;
  /** False with an eating-disorder signal: the portion without kcal (spec 020 AC20). */
  showNumbers: boolean;
  /** The food is gone (AC16): the ingredient keeps its snapshot and can only be removed. */
  gone: boolean;
  /** Opens its portion; null while its food is not on the device, or when it is gone. */
  onPress: (() => void) | null;
  onRemove: () => void;
  testID: string;
}

/** An ingredient of the recipe screen (spec 020 AC9): its name, portion and kcal, and "Quitar". */
export function IngredientRow({
  ingredient,
  showNumbers,
  gone,
  onPress,
  onRemove,
  testID,
}: IngredientRowProps) {
  const { t, format, locale } = useI18n();
  const { colors } = useTheme();
  const r = t.food.recipe;
  const portion = formatPortion({ ...ingredient, grams: ingredient.quantity }, locale);
  const detail =
    portion && showNumbers
      ? format(t.food.add.portionKcal, {
          portion,
          kcal: formatNumber(Math.round(ingredient.nutrients.kcal), locale),
        })
      : portion;
  const caption = [detail, gone ? r.gone : null].filter(Boolean).join(' · ');

  const body = (
    <>
      <AppText>{ingredient.label}</AppText>
      {caption ? (
        <AppText variant="caption" tone="muted">
          {caption}
        </AppText>
      ) : null}
    </>
  );
  return (
    <View style={[styles.row, { borderBottomColor: colors.border }]} testID={testID}>
      {onPress ? (
        <Pressable
          role="button"
          accessibilityLabel={format(r.editLabel, { food: ingredient.label })}
          onPress={onPress}
          testID={`${testID}-open`}
          style={({ pressed }) => [styles.main, { opacity: pressed ? 0.6 : 1 }]}
        >
          {body}
        </Pressable>
      ) : (
        <View style={styles.main}>{body}</View>
      )}
      <Pressable
        role="button"
        accessibilityLabel={format(r.removeLabel, { food: ingredient.label })}
        onPress={onRemove}
        testID={`${testID}-remove`}
        style={({ pressed }) => [styles.remove, { opacity: pressed ? 0.6 : 1 }]}
      >
        <AppText tone="primary" weight="bold">
          {r.remove}
        </AppText>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  main: {
    flex: 1,
    minHeight: tokens.layout.minTouchTarget,
    justifyContent: 'center',
    paddingVertical: tokens.space.sm,
    gap: 2,
  },
  remove: {
    minWidth: tokens.layout.minTouchTarget,
    minHeight: tokens.layout.minTouchTarget,
    paddingHorizontal: tokens.space.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
