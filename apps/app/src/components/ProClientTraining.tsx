import type { ExerciseStats, ProClientTraining as Training, Units } from '@pt/contracts';
import { exerciseName, formatShortDate, type BestKind } from '@pt/core';
import { tokens } from '@pt/ui';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useI18n } from '@/hooks/useI18n';
import { useProgramText } from '@/hooks/useProgramText';
import { useSetFormat } from '@/hooks/useSetFormat';
import { useExerciseCatalog } from '@/lib/api';
import { AppText } from './AppText';
import { Button } from './Button';
import { Card } from './Card';

const BEST_KINDS: readonly BestKind[] = [
  'heaviestKg',
  'oneRepMaxKg',
  'mostReps',
  'longestS',
  'longestM',
];
/** Records shown before "Ver todos". */
const RECORDS_SHOWN = 8;

/**
 * The training scope of a client's screen (spec 022 AC8): the routine with each exercise's target and
 * the records, read only. A record of an exercise not in the catalog takes its name from the routine
 * or the workouts read; a client's own exercise not found there shows as such (D24).
 */
export function ProClientTraining({ training, units }: { training: Training; units: Units }) {
  const { t, format } = useI18n();
  const programText = useProgramText();
  const k = t.pro.client;
  const program = training.program;

  return (
    <>
      <Card title={k.routine} testID="pro-client-routine">
        {program ? (
          <View style={styles.list}>
            <AppText weight="bold">{program.name}</AppText>
            {program.sessions.map((session) => (
              <View key={session.id} style={styles.session}>
                <AppText weight="semibold">
                  {format(session.exercises.length === 1 ? k.sessionOne : k.sessionOther, {
                    name: session.name,
                    count: session.exercises.length,
                  })}
                </AppText>
                {session.exercises.map((exercise, index) => (
                  <AppText key={`${session.id}-${index}`} variant="caption" tone="muted">
                    {`${exercise.label} · ${programText.target(exercise)}`}
                  </AppText>
                ))}
              </View>
            ))}
          </View>
        ) : (
          <AppText tone="muted">{k.noRoutine}</AppText>
        )}
      </Card>
      <Records training={training} units={units} />
    </>
  );
}

function Records({ training, units }: { training: Training; units: Units }) {
  const { t, format, locale } = useI18n();
  const setFormat = useSetFormat(units);
  const catalog = useExerciseCatalog();
  const [all, setAll] = useState(false);
  const k = t.pro.client;
  const e = t.training.exercise;

  // Names: the catalog first, then the labels the routine and the workouts read carry.
  const labels = new Map<string, string>();
  for (const workout of training.workouts) {
    for (const exercise of workout.exercises) {
      if (exercise.exerciseId) labels.set(exercise.exerciseId, exercise.label);
    }
  }
  for (const session of training.program?.sessions ?? []) {
    for (const exercise of session.exercises) {
      if (exercise.exerciseId) labels.set(exercise.exerciseId, exercise.label);
    }
  }
  const nameOf = (stats: ExerciseStats) => {
    const known = catalog.data?.exercises.find((x) => x.id === stats.exerciseId);
    return known ? exerciseName(known, locale) : (labels.get(stats.exerciseId) ?? k.customExercise);
  };
  const lines = (stats: ExerciseStats) =>
    BEST_KINDS.flatMap((kind) => {
      const best = stats.bests[kind];
      return best
        ? [
            `${e[kind]}: ${format(e.bestValue, {
              value: setFormat.best(kind, best.value),
              date: formatShortDate(best.localDate, locale),
            })}`,
          ]
        : [];
    });
  const records = training.records.filter((stats) => lines(stats).length > 0);
  const shown = all ? records : records.slice(0, RECORDS_SHOWN);

  return (
    <Card title={k.records} testID="pro-client-records">
      {records.length === 0 ? (
        <AppText tone="muted">{k.noRecords}</AppText>
      ) : (
        <View style={styles.list}>
          {shown.map((stats) => (
            <View key={stats.exerciseId} style={styles.record}>
              <AppText weight="semibold">{nameOf(stats)}</AppText>
              {lines(stats).map((line) => (
                <AppText key={line} variant="caption" tone="muted">
                  {line}
                </AppText>
              ))}
            </View>
          ))}
          {records.length > RECORDS_SHOWN && !all ? (
            <Button
              variant="ghost"
              label={format(k.recordsAll, { count: records.length })}
              onPress={() => setAll(true)}
              testID="pro-client-records-all"
            />
          ) : null}
        </View>
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  list: { gap: tokens.space.sm },
  session: { gap: tokens.space.xs },
  record: { gap: 2 },
});
