import { tokens } from '@pt/ui';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useI18n } from '@/hooks/useI18n';
import { AppText } from './AppText';
import { Button } from './Button';

/** One value: its name at the left, the figure at the right. */
export function ValueRow({
  label,
  value,
  testID,
}: {
  label: string;
  value: string;
  testID?: string;
}) {
  return (
    <View accessible accessibilityLabel={`${label}: ${value}`} style={styles.row} testID={testID}>
      <AppText>{label}</AppText>
      <AppText weight="semibold">{value}</AppText>
    </View>
  );
}

export type HealthTopic = 'phases' | 'restingHr' | 'hrv' | 'heartRate' | 'zones';

/**
 * "¿Qué es esto?" (spec 040 AC17): two plain sentences on each value shown, that it is not a diagnosis, and
 * that a value that worries the user is for their doctor. It judges no value.
 */
export function HealthHelp({ topics }: { topics: readonly HealthTopic[] }) {
  const { t } = useI18n();
  const h = t.health.help;
  const [open, setOpen] = useState(false);
  if (topics.length === 0) return null;
  return (
    <View style={styles.help}>
      <View style={styles.link}>
        <Button
          variant="ghost"
          label={open ? h.close : h.open}
          onPress={() => setOpen(!open)}
          testID="health-help"
        />
      </View>
      {open ? (
        <View style={styles.help} testID="health-help-text">
          {topics.map((topic) => (
            <View key={topic}>
              <AppText variant="label" weight="semibold">
                {h.topics[topic].title}
              </AppText>
              <AppText variant="label" tone="muted">
                {h.topics[topic].text}
              </AppText>
            </View>
          ))}
          <AppText variant="label">{h.notDiagnosis}</AppText>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: tokens.space.sm },
  help: { gap: tokens.space.sm },
  link: { alignSelf: 'flex-start', marginLeft: -tokens.space.md },
});
