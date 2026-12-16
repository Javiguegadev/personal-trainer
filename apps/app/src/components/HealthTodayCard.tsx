import type { Profile } from '@pt/contracts';
import { tokens } from '@pt/ui';
import { useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { useHealthAvailability } from '@/hooks/useHealthAvailability';
import { useHealthCopy } from '@/hooks/useHealthCopy';
import { useI18n } from '@/hooks/useI18n';
import { updateHealthState, useHealthState } from '@/lib/health/state';
import { AppText } from './AppText';
import { Button } from './Button';
import { Card } from './Card';

/**
 * "Rellena tu sueño, peso y entrenamientos desde Salud" (spec 027 Assumptions): once on Today, in the
 * installed app only, until the user connects or taps "Ahora no".
 */
export function HealthTodayCard({ profile }: { profile: Profile }) {
  const { t, format } = useI18n();
  const c = t.health.todayCard;
  const copy = useHealthCopy();
  const router = useRouter();
  const { availability, store } = useHealthAvailability();
  const state = useHealthState();
  if (!store || availability === null || availability === 'unavailable') return null;
  if (state.platform !== null || state.cardDismissed) return null;

  const platform = copy.platformName(store.platform);
  const hideWeight = profile.safetyFlags.includes('ed_soft_stop');
  return (
    <Card title={format(c.title, { platform })} testID="health-today-card">
      <AppText>{format(hideWeight ? c.textNoWeight : c.text, { platform })}</AppText>
      <View style={styles.actions}>
        <Button
          variant="primary"
          label={c.connect}
          onPress={() => router.push('/settings/health')}
          testID="health-today-connect"
        />
        <Button
          variant="ghost"
          label={c.later}
          onPress={() => updateHealthState({ cardDismissed: true })}
          testID="health-today-later"
        />
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: tokens.space.sm },
});
