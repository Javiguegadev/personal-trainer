import type { Profile, Workout } from '@pt/contracts';
import { formatDistance, formatHoursMinutes, zoneRows } from '@pt/core';
import { tokens } from '@pt/ui';
import { useHealthMetricsView } from '@/hooks/useHealthMetrics';
import { useI18n } from '@/hooks/useI18n';
import { useTheme } from '@/hooks/useTheme';
import { AppText } from './AppText';
import { Button } from './Button';
import { Card } from './Card';
import { HealthHelp, ValueRow, type HealthTopic } from './HealthValues';
import { PartsBar } from './PartsBar';

/**
 * What the watch measured in a workout (spec 040 AC16): distance, average and maximum heart rate and the
 * time in each zone. Nothing without values. An imported workout says when they could not be loaded.
 */
export function WorkoutMetrics({ workout, profile }: { workout: Workout; profile: Profile }) {
  const { t, format, locale } = useI18n();
  const m = t.training.metrics;
  const area = tokens.area[useTheme().scheme];
  const { data, failed, retry } = useHealthMetricsView();
  if (!data) {
    if (!failed || workout.importPlatform === null) return null;
    return (
      <Card title={m.title} testID="workout-metrics-failed">
        <AppText tone="muted">{m.failed}</AppText>
        <Button variant="secondary" label={t.health.retry} onPress={retry} />
      </Card>
    );
  }
  const metrics = data.workouts.find((w) => w.workoutId === workout.id);
  if (!metrics) return null;

  const bpm = (value: number) => format(t.health.bpm, { value: String(value) });
  const minutes = (seconds: number) =>
    seconds > 0 && seconds < 60 ? m.underMinute : formatHoursMinutes(Math.round(seconds / 60));
  const heart = metrics.avgHr !== null || metrics.maxHr !== null;
  const topics: HealthTopic[] = [
    ...(heart ? (['heartRate'] as const) : []),
    ...(metrics.zones ? (['zones'] as const) : []),
  ];
  return (
    <Card title={m.title} testID="workout-metrics">
      {metrics.distanceM !== null ? (
        <ValueRow
          label={m.distance}
          value={formatDistance(metrics.distanceM, profile.units, locale)}
          testID="workout-distance"
        />
      ) : null}
      {metrics.avgHr !== null ? (
        <ValueRow label={m.avgHr} value={bpm(metrics.avgHr)} testID="workout-avg-hr" />
      ) : null}
      {metrics.maxHr !== null ? (
        <ValueRow label={m.maxHr} value={bpm(metrics.maxHr)} testID="workout-max-hr" />
      ) : null}
      {metrics.zones ? (
        <>
          <PartsBar
            color={area.heart}
            parts={zoneRows(metrics.zones).map((row) => ({
              key: String(row.zone),
              label: format(row.to === null ? m.lastZone : m.zone, {
                zone: String(row.zone),
                from: String(row.from),
                to: String(row.to ?? ''),
              }),
              value: minutes(row.seconds),
              amount: row.seconds,
              strength: 0.2 + 0.16 * row.zone,
            }))}
            testID="workout-zones"
          />
          <AppText variant="caption" tone="muted" testID="workout-zones-note">
            {format(m.zonesNote, { value: String(metrics.zones.estimatedMaxHr) })}
          </AppText>
        </>
      ) : null}
      <HealthHelp topics={topics} />
    </Card>
  );
}
