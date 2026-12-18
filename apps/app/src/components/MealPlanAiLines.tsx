import type { MealPlanAiFallback } from '@pt/api-client';
import type { MealPlanAiPreferenceRules } from '@pt/contracts';
import { formatList } from '@pt/core';
import { tokens } from '@pt/ui';
import { useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { useI18n } from '@/hooks/useI18n';
import { Button } from './Button';
import { Notice } from './Notice';

/**
 * The lines of a menu asked with the AI (spec 025 part c), before its days: why it is the free menu
 * (AC12), "Orientativo" on the AI's, what the preference ruled out with a way to add it to the
 * profile (D33), and that the menu keeps the targets when the preference asked for less (D36).
 */
export function MealPlanAiLines({
  fallback,
  fromAi,
  rules,
  restrictionAsked,
}: {
  fallback: MealPlanAiFallback | null;
  fromAi: boolean;
  rules: MealPlanAiPreferenceRules;
  restrictionAsked: boolean;
}) {
  const { t, format, locale } = useI18n();
  const router = useRouter();
  const a = t.mealPlan.ai;
  const asked = [
    ...rules.allergies.map((term) => format(a.ruleAllergy, { term })),
    ...(rules.dietType
      ? [format(a.ruleDiet, { diet: t.onboarding.form.dietOptions[rules.dietType].toLowerCase() })]
      : []),
  ];
  return (
    <>
      {fallback ? (
        <Notice
          tone="info"
          message={a.fallback[fallback]}
          testID={`meal-plan-ai-fallback-${fallback}`}
        />
      ) : null}
      {fromAi ? (
        <Notice tone="info" message={a.approximate} testID="meal-plan-ai-approximate" />
      ) : null}
      {asked.length > 0 ? (
        <Notice
          tone="info"
          message={format(a.rules, { list: formatList(asked, locale) })}
          testID="meal-plan-ai-rules"
        >
          <View style={styles.link}>
            <Button
              variant="ghost"
              label={`${t.mealPlan.form.changeProfile} ›`}
              onPress={() => router.push('/settings/profile')}
              testID="meal-plan-ai-rules-profile"
            />
          </View>
        </Notice>
      ) : null}
      {restrictionAsked ? (
        <Notice tone="info" message={a.restriction} testID="meal-plan-ai-restriction" />
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  link: { alignSelf: 'flex-start', marginLeft: -tokens.space.md },
});
