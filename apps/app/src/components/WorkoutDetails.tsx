import { WORKOUT_LIMITS, type Profile, type Workout } from '@pt/contracts';
import {
  canRewriteWorkout,
  formatDistance,
  formatPace,
  loadView,
  paceOf,
  zoneRows,
} from '@pt/core';
import { tokens } from '@pt/ui';
import { StyleSheet, View } from 'react-native';
import { useHealthMetricsView } from '@/hooks/useHealthMetrics';
import { useI18n } from '@/hooks/useI18n';
import { useSetFormat } from '@/hooks/useSetFormat';
import { useTheme } from '@/hooks/useTheme';
import { useWorkoutText } from '@/hooks/useWorkoutText';
import { useZoneText } from '@/hooks/useZoneText';
import { AppText } from './AppText';
import { Button } from './Button';
import { Card } from './Card';
import { EffortQuestion } from './EffortQuestion';
import { HealthHelp, ValueRow } from './HealthValues';
import { PartsBar } from './PartsBar';

/**
 * A saved workout to read (spec 042 AC12–AC14): its figures with what the watch measured (spec 040 AC16),
 * the effort answered with one tap, the zones and the exercises. A missing value has no row.
 */
export function WorkoutDetails({
  workout,
  profile,
  today,
  onEffort,
  onEdit,
}: {
  workout: Workout;
  profile: Profile;
  today: string;
  onEffort: (rpe: number) => void;
  onEdit: () => void;
}) {
  const { t, format, locale } = useI18n();
  const m = t.training.metrics;
  const w = t.training.workout;
  const { colors, scheme } = useTheme();
  const text = useWorkoutText();
  const zoneText = useZoneText();
  const fmt = useSetFormat(profile.units);
  const { data, failed, retry } = useHealthMetricsView();
  const metrics = data?.workouts.find((x) => x.workoutId === workout.id) ?? null;
  const editable = canRewriteWorkout(workout);
  const pace = paceOf(workout, metrics?.distanceM ?? null, profile.units);
  const bpm = (value: number) => format(t.health.bpm, { value: String(value) });
  const heart = metrics !== null && (metrics.avgHr !== null || metrics.maxHr !== null);
  const zones = metrics?.zones ?? null;
  const rpe = workout.sessionRpe;
  return (
    <>
      <Card title={w.figures} testID="workout-figures">
        <ValueRow label={w.time} value={text.minutes(workout.minutes)} testID="workout-duration" />
        {metrics && metrics.distanceM !== null ? (
          <ValueRow
            label={m.distance}
            value={formatDistance(metrics.distanceM, profile.units, locale)}
            testID="workout-distance"
          />
        ) : null}
        {pace ? (
          <ValueRow
            label={pace.kind === 'pace' ? w.pace : w.speed}
            value={formatPace(pace, locale)}
            testID="workout-pace"
          />
        ) : null}
        {metrics && metrics.avgHr !== null ? (
          <ValueRow label={m.avgHr} value={bpm(metrics.avgHr)} testID="workout-avg-hr" />
        ) : null}
        {metrics && metrics.maxHr !== null ? (
          <ValueRow label={m.maxHr} value={bpm(metrics.maxHr)} testID="workout-max-hr" />
        ) : null}
        {rpe !== null ? (
          <View>
            <ValueRow
              label={w.effort}
              value={format(w.effortValue, { value: rpe, max: WORKOUT_LIMITS.rpeMax })}
              testID="workout-effort"
            />
            {editable ? (
              <View style={styles.change}>
                <Button
                  variant="ghost"
                  label={w.change}
                  accessibilityLabel={w.changeEffort}
                  onPress={onEdit}
                  testID="workout-effort-change"
                />
              </View>
            ) : null}
          </View>
        ) : editable && loadView(profile.safetyFlags) !== 'hidden' ? (
          <EffortQuestion workout={workout} today={today} onAnswer={onEffort} bare />
        ) : null}
        {heart && !zones ? <HealthHelp topics={['heartRate']} /> : null}
      </Card>
      {/* The values of an imported workout could not be loaded: the rest is there all the same (AC18). */}
      {!data && failed && workout.importPlatform !== null ? (
        <Card title={m.title} testID="workout-metrics-failed">
          <AppText tone="muted">{m.failed}</AppText>
          <Button variant="secondary" label={t.health.retry} onPress={retry} />
        </Card>
      ) : null}
      {zones ? (
        <Card title={w.zones} testID="workout-zones-card">
          <PartsBar
            color={tokens.area[scheme].heart}
            parts={zoneRows(zones).map((row) => ({
              key: String(row.zone),
              label: format(row.to === null ? m.lastZone : m.zone, {
                zone: String(row.zone),
                from: String(row.from),
                to: String(row.to ?? ''),
              }),
              value: zoneText.time(row.seconds),
              amount: row.seconds,
              strength: zoneText.strength(row.zone),
            }))}
            testID="workout-zones"
          />
          <AppText variant="caption" tone="muted" testID="workout-zones-note">
            {format(m.zonesNote, { value: String(zones.estimatedMaxHr) })}
          </AppText>
          <HealthHelp topics={heart ? ['heartRate', 'zones'] : ['zones']} />
        </Card>
      ) : null}
      {workout.exercises.length > 0 ? (
        <Card title={w.exercises} testID="workout-exercises">
          {workout.exercises.map((exercise, index) => (
            <View
              key={`${exercise.exerciseId ?? exercise.label}-${index}`}
              style={[styles.exercise, index > 0 && styles.line, { borderColor: colors.border }]}
            >
              <AppText weight="bold">{exercise.label}</AppText>
              <AppText tone="muted">{fmt.sets(exercise.sets, exercise.tracking)}</AppText>
            </View>
          ))}
        </Card>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  change: { alignSelf: 'flex-start', marginLeft: -tokens.space.md },
  exercise: { gap: 2 },
  line: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: tokens.space.sm },
});
