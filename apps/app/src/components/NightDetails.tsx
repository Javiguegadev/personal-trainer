import type { HealthNight } from '@pt/contracts';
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
      {day.night ? (
        <NightTimesAndPhases night={day.night} fromWatch={!night.imported} />
      ) : night.imported ? null : (
        <FromWatch />
      )}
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

function FromWatch() {
  const { t } = useI18n();
  return (
    <AppText variant="label" weight="semibold" testID="night-from-watch">
      {t.progress.sleep.night.fromWatch}
    </AppText>
  );
}

/** The values of a night in words, for the rows and for a screen reader. */
export function useNightText() {
  const { t, format, locale } = useI18n();
  const copy = useHealthCopy();
  const n = t.progress.sleep.night;
  const rows = (night: HealthNight) => ({
    times: format(n.timesValue, {
      from: copy.clock(night.startedAt),
      to: copy.clock(night.endedAt),
    }),
    awakenings: night.phases ? formatNumber(night.phases.awakenings, locale) : null,
  });
  return {
    rows,
    /** One sentence per value: the last night card is one button (spec 041 AC3). */
    sentences(night: HealthNight): string[] {
      const { times, awakenings } = rows(night);
      return [
        `${n.times} ${times}.`,
        ...nightSegments(night).map(
          ({ key, minutes }) => `${n.phases[key]}: ${formatHoursMinutes(minutes)}.`,
        ),
        ...(awakenings === null ? [] : [`${n.awakenings}: ${awakenings}.`]),
      ];
    },
  };
}

/** Start and end, the phases as one bar and the awakenings; a missing value has no row. */
export function NightTimesAndPhases({
  night,
  fromWatch,
}: {
  night: HealthNight;
  /** The hours are the user's own: these values are the watch's (spec 040 AC7). */
  fromWatch: boolean;
}) {
  const { t } = useI18n();
  const n = t.progress.sleep.night;
  const area = tokens.area[useTheme().scheme];
  const { times, awakenings } = useNightText().rows(night);
  return (
    <>
      {fromWatch ? <FromWatch /> : null}
      <ValueRow label={n.times} value={times} testID="night-times" />
      {awakenings !== null ? (
        <>
          <PartsBar
            color={area.sleep}
            parts={nightSegments(night).map(({ key, minutes }) => ({
              key,
              label: n.phases[key],
              value: formatHoursMinutes(minutes),
              amount: minutes,
              strength: STRENGTH[key],
            }))}
            testID="night-phases"
          />
          <ValueRow label={n.awakenings} value={awakenings} testID="night-awakenings" />
        </>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  details: { gap: tokens.space.sm, paddingTop: tokens.space.xs, paddingBottom: tokens.space.sm },
});
