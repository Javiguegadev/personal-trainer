import { WORKOUT_LIMITS, type Workout } from '@pt/contracts';
import { lastDays } from '@pt/core';
import { useRouter } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { useI18n } from '@/hooks/useI18n';
import { useTrainingActions } from '@/hooks/useTraining';
import { moveToDay } from '@/lib/trainingTime';
import { Button } from './Button';
import { ChoiceGroup } from './ChoiceGroup';
import { DaySelector } from './DaySelector';
import { Screen } from './Screen';
import { TextField } from './TextField';

const RPE = Array.from({ length: WORKOUT_LIMITS.rpeMax }, (_, i) => String(i + 1));

/**
 * The form of a saved workout (spec 009 AC19, spec 042 AC15): its day, duration, effort and name, its
 * exercises and sets on the session screen, or delete it with 5 seconds to undo.
 */
export function WorkoutForm({
  workout,
  today,
  header,
  onCancel,
  close,
}: {
  workout: Workout;
  today: string;
  header: ReactNode;
  onCancel: () => void;
  close: () => void;
}) {
  const { t } = useI18n();
  const router = useRouter();
  const actions = useTrainingActions();
  const [day, setDay] = useState(workout.localDate);
  const [minutesText, setMinutesText] = useState(String(workout.minutes));
  const [rpe, setRpe] = useState<string | null>(
    workout.sessionRpe === null ? null : String(workout.sessionRpe),
  );
  const [name, setName] = useState(workout.name ?? '');
  const [showErrors, setShowErrors] = useState(false);
  const w = t.training.workout;
  const gym = workout.kind === 'gym';

  // Today and the 6 days before; an older workout keeps its own day as a choice.
  const recentDays = lastDays(today, WORKOUT_LIMITS.pastDaysUi);
  const days = recentDays.includes(workout.localDate)
    ? recentDays
    : [...recentDays, workout.localDate];
  const minutes = Number(minutesText);
  const minMinutes = gym ? WORKOUT_LIMITS.minutesMin : WORKOUT_LIMITS.activityMinutesMin;
  const minutesValid =
    Number.isInteger(minutes) && minutes >= minMinutes && minutes <= WORKOUT_LIMITS.minutesMax;

  const save = () => {
    if (!minutesValid) {
      setShowErrors(true);
      return;
    }
    actions.update(workout, {
      localDate: day,
      startedAt: day === workout.localDate ? workout.startedAt : moveToDay(workout.startedAt, day),
      minutes,
      sessionRpe: rpe === null ? null : Number(rpe),
      name: name.trim() || (gym ? null : workout.name),
    });
    close();
  };

  return (
    <Screen
      testID="workout-sheet"
      footer={
        <>
          <Button label={w.save} onPress={save} testID="workout-save" />
          <Button variant="ghost" label={w.cancel} onPress={onCancel} testID="workout-cancel" />
        </>
      }
    >
      {header}
      {gym ? (
        <Button
          variant="secondary"
          label={w.editSets}
          onPress={() => {
            actions.edit(workout);
            router.push({ pathname: '/training/session', params: { slot: 'draft' } });
          }}
          testID="workout-edit-sets"
        />
      ) : null}
      <DaySelector
        label={w.day}
        days={days}
        today={today}
        value={day}
        onChange={setDay}
        layout="scroll"
        testID="workout-day"
      />
      <TextField
        label={w.duration}
        value={minutesText}
        onChangeText={setMinutesText}
        keyboardType="number-pad"
        error={
          showErrors && !minutesValid
            ? gym
              ? t.training.finish.durationError
              : t.training.activity.minutesError
            : null
        }
        testID="workout-minutes"
      />
      <ChoiceGroup
        label={t.training.finish.rpe}
        hint={t.training.finish.rpeHint}
        options={RPE.map((value) => ({ value, label: value }))}
        value={rpe}
        onChange={(value) => setRpe(value === rpe ? null : value)}
        testID="workout-rpe"
      />
      <TextField
        label={w.name}
        value={name}
        onChangeText={setName}
        maxLength={WORKOUT_LIMITS.nameMax}
        testID="workout-name"
      />
      <Button
        // Deleted at once: the screen under this one offers 5 seconds to undo (AC19).
        variant="danger"
        label={w.delete}
        onPress={() => {
          actions.remove(workout);
          close();
        }}
        testID="workout-delete"
      />
    </Screen>
  );
}
