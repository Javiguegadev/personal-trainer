import { formatHoursMinutes, formatNumber, nightSegments, type SleepNight } from '@pt/core';
import { tokens } from '@pt/ui';
import { StyleSheet, View } from 'react-native';
import { useHealthCopy } from '@/hooks/useHealthCopy';
import { useHealthMetricsView } from '@/hooks/useHealthMetrics';
import { useI18n } from '@/hooks/useI18n';
import { useTheme } from '@/hooks/useTheme';
import { AppText } from './AppText';
import { Button } from './Button';
import { HealthHelp, ValueRow, type HealthTopic } from './HealthValues';
import { PartsBar } from './PartsBar';

const STRENGTH = { deep: 1, light: 0.4, rem: 0.7, awake: null } as const;

/**
 * What the watch kept of a night (spec 040 AC15): start and end, the phases, the awakenings, the resting
 * heart rate and the variability. A missing value has no row. Beside a sleep the user typed it says "Según
 * tu reloj": their total stays theirs (AC7).
 */
export function NightDetails({ night }: { night: SleepNight }) {
  const { t, format, locale } = useI18n();
  const n = t.progress.sleep.night;
  const area = tokens.area[useTheme().scheme];
  const copy = useHealthCopy();
  const { data, loading, failed, retry } = useHealthMetricsView();
  const testID = `sleep-details-${night.localDate}`;

  if (!data) {
    return (
      <View style={styles.details} testID={testID}>
        <AppText tone="muted">{failed ? n.failed : loading ? n.loading : n.offline}</AppText>
        {failed ? (
          <Button variant="secondary" label={t.health.retry} onPress={retry} testID="night-retry" />
        ) : null}
      </View>
    );
  }
  const day = data.days.find((d) => d.localDate === night.localDate);
  if (!day) {
    return (
      <View style={styles.details} testID={testID}>
        <AppText tone="muted">{n.empty}</AppText>
      </View>
    );
  }
  const phases = day.night?.phases ?? null;
  const topics: HealthTopic[] = [
    ...(phases ? (['phases'] as const) : []),
    ...(day.restingHr !== null ? (['restingHr'] as const) : []),
    ...(day.hrv ? (['hrv'] as const) : []),
  ];
  return (
    <View style={styles.details} testID={testID}>
      {night.imported ? null : (
        <AppText variant="label" weight="semibold" testID="night-from-watch">
          {n.fromWatch}
        </AppText>
      )}
      {day.night ? (
        <ValueRow
          label={n.times}
          value={format(n.timesValue, {
            from: copy.clock(day.night.startedAt),
            to: copy.clock(day.night.endedAt),
          })}
          testID="night-times"
        />
      ) : null}
      {day.night && phases ? (
        <>
          <PartsBar
            color={area.sleep}
            parts={nightSegments(day.night).map(({ key, minutes }) => ({
              key,
              label: n.phases[key],
              value: formatHoursMinutes(minutes),
              amount: minutes,
              strength: STRENGTH[key],
            }))}
            testID="night-phases"
          />
          <ValueRow
            label={n.awakenings}
            value={formatNumber(phases.awakenings, locale)}
            testID="night-awakenings"
          />
        </>
      ) : null}
      {day.restingHr !== null ? (
        <ValueRow
          label={n.restingHr}
          value={format(t.health.bpm, { value: String(day.restingHr) })}
          testID="night-resting-hr"
        />
      ) : null}
      {day.hrv ? (
        <ValueRow
          label={n.hrv}
          value={format(n.hrvValue, {
            value: formatNumber(day.hrv.ms, locale),
            method: n.hrvMethod[day.hrv.method],
          })}
          testID="night-hrv"
        />
      ) : null}
      <HealthHelp topics={topics} />
    </View>
  );
}

const styles = StyleSheet.create({
  details: { gap: tokens.space.sm, paddingTop: tokens.space.xs, paddingBottom: tokens.space.sm },
});
