import type { Profile } from '@pt/contracts';
import { tokens } from '@pt/ui';
import { useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { useHealthAvailability } from '@/hooks/useHealthAvailability';
import { useHealthCopy } from '@/hooks/useHealthCopy';
import { useI18n } from '@/hooks/useI18n';
import { hideHealthPrompt, useHealthPromptHidden } from '@/lib/health/prompt';
import { useHealthState } from '@/lib/health/state';
import { AppText } from './AppText';
import { Button } from './Button';
import { Card } from './Card';

/** The store to offer on Today, or null (spec 027 D35). */
export function useHealthOffer() {
  const { availability, store } = useHealthAvailability();
  const state = useHealthState();
  const hidden = useHealthPromptHidden();
  const reachable = availability !== null && availability !== 'unavailable';
  return store && reachable && state.platform === null && !hidden ? store : null;
}

/**
 * "Rellena tu sueño, peso y entrenamientos desde Salud" (spec 027 D35): first on Today, in the installed
 * app only, each time the user opens it until they connect. "Ahora no" hides it for this visit.
 */
export function HealthTodayCard({ profile }: { profile: Profile }) {
  const { t, format } = useI18n();
  const c = t.health.todayCard;
  const copy = useHealthCopy();
  const router = useRouter();
  const store = useHealthOffer();
  if (!store) return null;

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
          onPress={hideHealthPrompt}
          testID="health-today-later"
        />
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: tokens.space.sm },
});
