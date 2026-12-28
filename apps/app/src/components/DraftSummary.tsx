import { MEAL_DRAFT_LIMITS, type Nutrients } from '@pt/contracts';
import { formatDecimal, formatNumber } from '@pt/core';
import { tokens } from '@pt/ui';
import { StyleSheet, View } from 'react-native';
import { useI18n } from '@/hooks/useI18n';
import { useTheme } from '@/hooks/useTheme';
import { AppText } from './AppText';
import { Stepper } from './Stepper';

interface DraftSummaryProps {
  /** Null with `ed_soft_stop`: "Raciones" stays, without figures. */
  totals: Pick<Nutrients, 'kcal' | 'proteinG' | 'carbsG' | 'fatG'> | null;
  rations: number;
  onRations: (rations: number) => void;
  /** One more step would pass the limit of a food (spec 038 AC11). */
  atLimit: boolean;
}

/** The meal of a draft in figures, and "Raciones" for a plate eaten twice or shared (spec 038 AC10, AC11). */
export function DraftSummary({ totals, rations, onRations, atLimit }: DraftSummaryProps) {
  const { t, format, locale } = useI18n();
  const { colors, scheme } = useTheme();
  const d = t.food.draft;
  const grams = (value: number) =>
    format(t.food.summary.macroEaten, { eaten: formatNumber(value, locale, 0) });
  const macros = totals
    ? ([
        ['protein', t.targets.protein, totals.proteinG],
        ['carbs', t.targets.carbs, totals.carbsG],
        ['fat', t.targets.fat, totals.fatG],
      ] as const)
    : [];
  return (
    <View style={[styles.card, { backgroundColor: colors.surface }]} testID="draft-summary">
      {totals ? (
        <>
          <View>
            <AppText variant="caption" tone="muted">
              {d.totals}
            </AppText>
            <AppText variant="display" testID="draft-total">
              {format(t.food.kcal, { value: formatNumber(totals.kcal, locale, 0) })}
            </AppText>
          </View>
          <View style={styles.macros}>
            {macros.map(([key, label, value]) => (
              <View key={key} style={styles.macro} testID={`draft-${key}`}>
                <View style={[styles.dot, { backgroundColor: tokens.macro[scheme][key] }]} />
                <AppText variant="label">
                  {label}{' '}
                  <AppText variant="label" weight="bold">
                    {grams(value)}
                  </AppText>
                </AppText>
              </View>
            ))}
          </View>
        </>
      ) : null}
      <Stepper
        label={d.rations}
        value={rations}
        min={MEAL_DRAFT_LIMITS.rationsMin}
        max={atLimit ? rations : MEAL_DRAFT_LIMITS.rationsMax}
        step={MEAL_DRAFT_LIMITS.rationsStep}
        onChange={onRations}
        formatValue={(value) => formatDecimal(value, locale, 1)}
        decreaseLabel={d.rationsLess}
        increaseLabel={d.rationsMore}
        testID="draft-rations"
      />
      <AppText
        variant="caption"
        tone="muted"
        accessibilityLiveRegion="polite"
        testID="draft-rations-hint"
      >
        {atLimit ? d.rationsLimit : d.rationsHint}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: tokens.radius.lg, padding: tokens.space.md, gap: tokens.space.sm },
  macros: { flexDirection: 'row', flexWrap: 'wrap', columnGap: tokens.space.md, rowGap: 4 },
  macro: { flexDirection: 'row', alignItems: 'center', gap: tokens.space.xs },
  dot: { width: 10, height: 10, borderRadius: tokens.radius.full },
});
