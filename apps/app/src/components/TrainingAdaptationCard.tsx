import type { Profile } from '@pt/contracts';
import { adaptationToShow } from '@pt/core';
import { tokens } from '@pt/ui';
import { useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { useAdaptation } from '@/hooks/useAdaptation';
import { useAdaptationText } from '@/hooks/useAdaptationText';
import { useI18n } from '@/hooks/useI18n';
import { dismissTrainingAdaptation, useDismissedAdaptationWeek } from '@/lib/reviewPrefs';
import { AppText } from './AppText';
import { Button } from './Button';
import { Card } from './Card';

/**
 * "Tu entreno de esta semana" on Today and the Training tab (spec 031 AC1): the proposal in one line with
 * "Ver" until the user decides or closes it; "Sigue igual esta semana" with its main reason and
 * "Entendido" (AC3). With a professional who manages the training, the Training tab says so (AC6).
 */
export function TrainingAdaptationCard({
  profile,
  showManaged = false,
}: {
  profile: Profile;
  showManaged?: boolean;
}) {
  const { t } = useI18n();
  const router = useRouter();
  const { data } = useAdaptation(profile);
  const text = useAdaptationText(profile.units);
  const adaptation = adaptationToShow(data, useDismissedAdaptationWeek());
  const a = t.adaptation;
  if (data?.managedByProfessional) {
    return showManaged ? (
      <AppText variant="caption" tone="muted" testID="adaptation-managed">
        {a.managed}
      </AppText>
    ) : null;
  }
  if (!adaptation) return null;

  const proposed = adaptation.status === 'proposed';
  const main = adaptation.reasons[0];
  return (
    <Card title={a.card.title} testID="adaptation-card">
      <AppText testID="adaptation-card-line">{text.headline(adaptation)}</AppText>
      {!proposed && main ? (
        <AppText tone="muted" testID="adaptation-card-reason">
          {text.reason(main, adaptation)}
        </AppText>
      ) : null}
      <View style={styles.actions}>
        {proposed ? (
          <Button
            label={a.card.open}
            accessibilityLabel={a.card.openLabel}
            onPress={() => router.push('/training/adaptation')}
            testID="adaptation-open"
          />
        ) : null}
        {!proposed && main === 'few_sessions' ? (
          <Button
            variant="secondary"
            label={a.weekLink}
            onPress={() => router.push('/settings/week')}
            testID="adaptation-card-week"
          />
        ) : null}
        <Button
          variant="ghost"
          label={proposed ? a.card.close : a.gotIt}
          accessibilityLabel={proposed ? a.card.closeLabel : undefined}
          onPress={() => dismissTrainingAdaptation(adaptation.weekStart)}
          testID="adaptation-dismiss"
        />
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: tokens.space.sm },
});
