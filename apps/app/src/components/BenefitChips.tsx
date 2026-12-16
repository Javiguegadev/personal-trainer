import type { RecipeBenefit, SafetyFlag } from '@pt/contracts';
import { visibleBenefits } from '@pt/core';
import { tokens } from '@pt/ui';
import { StyleSheet, View } from 'react-native';
import { useI18n } from '@/hooks/useI18n';
import { useTheme } from '@/hooks/useTheme';
import { AppText } from './AppText';

/**
 * What a recipe brings per serving as text chips (spec 026 AC5, AC8): never colour alone. "Hasta 400
 * kcal por ración" is left out for the users the calorie filters are not offered to (AC14).
 */
export function BenefitChips({
  benefits,
  safetyFlags,
  testID,
}: {
  benefits: readonly RecipeBenefit[];
  safetyFlags: readonly SafetyFlag[];
  testID?: string;
}) {
  const { t } = useI18n();
  const { colors } = useTheme();
  const shown = visibleBenefits(benefits, safetyFlags);
  if (shown.length === 0) return null;
  return (
    <View style={styles.chips} testID={testID}>
      {shown.map((benefit) => (
        <View
          key={benefit}
          style={[
            styles.chip,
            { backgroundColor: colors.surfaceMuted, borderColor: colors.border },
          ]}
        >
          <AppText variant="caption" weight="semibold">
            {t.community.benefits[benefit]}
          </AppText>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: tokens.space.xs },
  chip: {
    borderWidth: 1,
    borderRadius: tokens.radius.full,
    paddingHorizontal: tokens.space.sm,
    paddingVertical: 2,
  },
});
