import { WATER_LIMITS, type Units } from '@pt/contracts';
import { formatShortDate } from '@pt/core';
import { tokens } from '@pt/ui';
import { StyleSheet, View } from 'react-native';
import { useI18n } from '@/hooks/useI18n';
import { useWaterFormat } from '@/hooks/useWaterFormat';
import { useRejectedWaterWrite } from '@/lib/api';
import { Button } from './Button';
import { Notice } from './Notice';

/**
 * A queued water write the API refused (spec 023 AC10, AC12): it was undone, and this says why. An
 * entry or the hot day names its day; the own target has none.
 */
export function WaterRejectedNotice({ units }: { units: Units }) {
  const { t, format, locale } = useI18n();
  const fmt = useWaterFormat(units);
  const { rejected, dismiss } = useRejectedWaterWrite();
  if (!rejected) return null;
  const code = Object.values(rejected.fields)[0];
  const waterErrors: Record<string, string> = t.water.errors;
  const formErrors: Record<string, string> = t.onboarding.form.errors;
  const apiErrors: Record<string, string> = t.errors;
  const max = fmt.parts(WATER_LIMITS.dayMaxMl);
  const reason =
    (code === 'day_limit'
      ? format(t.water.amount.errors.day_limit, { max: max.value, unit: max.unit })
      : undefined) ??
    (code ? (waterErrors[code] ?? formErrors[code]) : undefined) ??
    apiErrors[rejected.code] ??
    t.errors.unknown;
  return (
    <Notice
      tone="danger"
      message={
        rejected.localDate === null
          ? format(t.water.rejectedTarget, { reason })
          : format(t.water.rejected, {
              date: formatShortDate(rejected.localDate, locale),
              reason,
            })
      }
      testID="water-rejected-notice"
    >
      <View style={styles.actions}>
        <Button variant="ghost" label={t.today.dismiss} onPress={dismiss} />
      </View>
    </Notice>
  );
}

const styles = StyleSheet.create({
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: tokens.space.sm },
});
