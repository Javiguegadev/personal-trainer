import type { Profile, Workout } from '@pt/contracts';
import { canRewriteWorkout, formatLongDate, toLocalTime } from '@pt/core';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { AppText } from '@/components/AppText';
import { BlockingState } from '@/components/BlockingState';
import { Button } from '@/components/Button';
import { Notice } from '@/components/Notice';
import { Screen } from '@/components/Screen';
import { SyncBadge } from '@/components/SyncBadge';
import { WorkoutDetails } from '@/components/WorkoutDetails';
import { WorkoutForm } from '@/components/WorkoutForm';
import { useEffortAnswer } from '@/hooks/useEffortAnswer';
import { useHealthCopy } from '@/hooks/useHealthCopy';
import { useI18n } from '@/hooks/useI18n';
import { useToday } from '@/hooks/useToday';
import { useTrainingActions } from '@/hooks/useTraining';
import { useWorkoutText } from '@/hooks/useWorkoutText';
import { useMe, usePendingTrainingIds, useWorkouts } from '@/lib/api';

/**
 * A saved session or activity (spec 042 AC12–AC15): it opens to read, and "Editar" opens the form of spec
 * 009 AC19 in place.
 */
export default function WorkoutRoute() {
  const { t } = useI18n();
  const router = useRouter();
  const me = useMe();
  const today = useToday();
  const log = useWorkouts(today);
  const { id } = useLocalSearchParams<{ id: string }>();
  const found = log.data?.find((w) => w.id === id);
  // A deleted workout leaves the log at once: keep showing it while the sheet closes.
  const [last, setLast] = useState(found);
  if (found && found !== last) setLast(found);
  const workout = found ?? last;
  const close = () => (router.canGoBack() ? router.back() : router.replace('/training'));

  if (!me.data?.profile || log.isPending) return <BlockingState />;
  if (!workout) {
    return (
      <Screen testID="workout-sheet">
        <Notice tone="info" message={t.training.workout.notFound} testID="workout-missing" />
        <Button variant="secondary" label={t.training.workout.close} onPress={close} />
      </Screen>
    );
  }
  return (
    <WorkoutScreen key={workout.id} workout={workout} profile={me.data.profile} close={close} />
  );
}

function WorkoutScreen({
  workout,
  profile,
  close,
}: {
  workout: Workout;
  profile: Profile;
  close: () => void;
}) {
  const { t, locale } = useI18n();
  const today = useToday();
  const actions = useTrainingActions();
  const effort = useEffortAnswer();
  const pending = usePendingTrainingIds().includes(workout.id);
  const text = useWorkoutText();
  // Kept after an edit: where it was first imported from (spec 027 AC15).
  const source = useHealthCopy().workoutSource(workout);
  const [editing, setEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const w = t.training.workout;
  // An exercise that no longer exists cannot be sent again: editing would erase its sets.
  const editable = canRewriteWorkout(workout);
  // An activity logged by hand keeps the time it was logged at, not when it was done.
  const timed = workout.kind === 'gym' || workout.importPlatform !== null;

  const header = (
    <View>
      <AppText variant="title">{text.label(workout)}</AppText>
      <AppText tone="muted" testID="workout-when">
        {[
          formatLongDate(workout.localDate, locale),
          timed ? toLocalTime(new Date(workout.startedAt)) : null,
        ]
          .filter(Boolean)
          .join(' · ')}
      </AppText>
      {source ? (
        <AppText variant="caption" tone="muted" testID="workout-source">
          {source}
        </AppText>
      ) : null}
    </View>
  );

  if (editing && editable) {
    return (
      <WorkoutForm
        workout={workout}
        today={today}
        header={header}
        onCancel={() => setEditing(false)}
        close={close}
      />
    );
  }
  return (
    <Screen
      testID="workout-sheet"
      footer={
        <>
          {effort.toast}
          {editable ? (
            <Button label={w.edit} onPress={() => setEditing(true)} testID="workout-edit" />
          ) : null}
          <Button variant="ghost" label={w.close} onPress={close} testID="workout-close" />
        </>
      }
    >
      {header}
      {pending ? <SyncBadge /> : null}
      {editable ? null : <Notice tone="info" message={w.locked} testID="workout-locked" />}
      <WorkoutDetails
        workout={workout}
        profile={profile}
        today={today}
        onEffort={(rpe) => effort.answer(workout, rpe)}
        onEdit={() => setEditing(true)}
      />
      {editable ? null : confirmDelete ? (
        <Notice tone="warning" message={w.deleteConfirm} testID="workout-delete-confirm">
          <Button
            variant="danger"
            label={w.delete}
            onPress={() => {
              actions.remove(workout);
              close();
            }}
            testID="workout-delete-yes"
          />
          <Button
            variant="secondary"
            label={t.training.session.cancel}
            onPress={() => setConfirmDelete(false)}
          />
        </Notice>
      ) : (
        <Button
          variant="danger"
          label={w.delete}
          onPress={() => setConfirmDelete(true)}
          testID="workout-delete"
        />
      )}
    </Screen>
  );
}
