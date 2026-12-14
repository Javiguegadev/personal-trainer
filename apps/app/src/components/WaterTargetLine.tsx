import type { Units } from '@pt/contracts';
import { tokens } from '@pt/ui';
import { useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { useI18n } from '@/hooks/useI18n';
import { useToday } from '@/hooks/useToday';
import { useWaterFormat } from '@/hooks/useWaterFormat';
import { useWaterDay } from '@/lib/api';
import { AppText } from './AppText';
import { Button } from './Button';

/**
 * Today's water target under the targets of "Tus datos" (spec 023 UI), with a link to the day's
 * detail. Nothing until the day is known.
 */
export function WaterTargetLine({ units }: { units: Units }) {
  const { t, format } = useI18n();
  const router = useRouter();
  const today = useToday();
  const fmt = useWaterFormat(units);
  const day = useWaterDay(today, today).data;
  if (!day) return null;
  const { target } = day;
  const w = t.water.profile;
  const text =
    target.ml === null
      ? w.lineNone
      : format(target.source === 'custom' ? w.lineOwn : w.line, fmt.parts(target.ml));
  return (
    <View style={styles.line} testID="water-target-line">
      <AppText style={styles.text}>{text}</AppText>
      <Button
        variant="ghost"
        label={w.open}
        onPress={() => router.push({ pathname: '/water/[date]', params: { date: today } })}
        testID="water-target-open"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  line: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: tokens.space.sm },
  text: { flex: 1, minWidth: 180 },
});
