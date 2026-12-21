import { IsoDateSchema, type PlannedWorkout, type VoiceOperation } from '@pt/contracts';
import { canPlan, voicePlanFromSheet, voicePlannedSession, type VoiceEditResult } from '@pt/core';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { BlockingState } from '@/components/BlockingState';
import { Button } from '@/components/Button';
import { Notice } from '@/components/Notice';
import { PlannedSessionSheet } from '@/components/PlannedSessionSheet';
import { Screen } from '@/components/Screen';
import { EditFailure, VoiceEditorGone } from '@/components/VoiceEditors';
import { useCheckinList } from '@/hooks/useCheckin';
import { useI18n } from '@/hooks/useI18n';
import { usePlanActions } from '@/hooks/usePlanActions';
import { usePlanText } from '@/hooks/usePlanText';
import { useToday } from '@/hooks/useToday';
import { useTrainingPlanRemoval } from '@/hooks/useTrainingPlanRemoval';
import { useMe, usePlan, useProgram, useWorkouts } from '@/lib/api';
import { newId } from '@/lib/id';
import { MENU_UNDO_MS } from '@/lib/planUndo';
import { readVoiceLine, replaceVoiceRow } from '@/lib/voiceDraft';
import { profileActivities, profileWeek } from '@/lib/week';

const VOICE_KINDS = ['plan_workout', 'plan_activity', 'edit_planned_workout'] as const;
type VoicePlan = {
  key: string;
  op: Extract<VoiceOperation, { kind: (typeof VOICE_KINDS)[number] }>;
  /** The session the sheet opens with. */
  start: PlannedWorkout;
};

/**
 * "Planificar entreno" (spec 013 AC10) and a planned session changed or removed (AC12), opened over
 * the day screen: `?date=` plans a new one, `?id=` opens a planned one. The quiet notices of AC13
 * follow the draft; nothing here blocks except the 4 sessions a day.
 */
export default function PlanWorkoutRoute() {
  const { t, format } = useI18n();
  const router = useRouter();
  const me = useMe();
  const today = useToday();
  const plan = usePlan(today);
  const program = useProgram();
  const log = useWorkouts(today);
  const actions = usePlanActions();
  const planText = usePlanText();
  const { checkins } = useCheckinList();
  const params = useLocalSearchParams<{ date?: string; id?: string; voice?: string }>();
  const w = t.plan.workout;
  const close = () => (router.canGoBack() ? router.back() : router.replace('/'));
  // A line of a voice command's summary (spec 021 D9): "Listo" puts the session back into it.
  const [voice] = useState((): VoicePlan | null => {
    const op = params.voice ? readVoiceLine(params.voice, VOICE_KINDS) : null;
    return op && params.voice
      ? { key: params.voice, op, start: voicePlannedSession(op, newId(), new Date().toISOString()) }
      : null;
  });
  const [voiceFailure, setVoiceFailure] = useState<
    Extract<VoiceEditResult<unknown>, { ok: false }>['reason'] | null
  >(null);
  const found = params.id ? plan.data?.workouts.find((p) => p.id === params.id) : undefined;
  // A removed session leaves the plan at once: keep showing it while the sheet closes.
  const [last, setLast] = useState(found);
  if (found && found !== last) setLast(found);
  const editing = found ?? last ?? null;

  if (params.voice && !voice) return <VoiceEditorGone onClose={close} />;
  if (!me.data?.profile || plan.isPending || program.isPending) return <BlockingState />;
  const profile = me.data.profile;
  const missing = (message: string, testID: string) => (
    <Screen testID="plan-workout-sheet">
      <Notice tone="info" message={message} testID={testID} />
      <Button variant="secondary" label={w.close} onPress={close} />
    </Screen>
  );
  if (params.id && !editing) return missing(w.notFound, 'plan-workout-missing');
  const requested = IsoDateSchema.safeParse(params.date);
  const date =
    voice?.start.localDate ?? editing?.localDate ?? (requested.success ? requested.data : today);
  if (!canPlan(date, today)) return missing(w.pastDay, 'plan-workout-past');
  // A planned session changed by voice stays what it is: only its day, time and minutes change.
  const locked = voice?.op.kind === 'edit_planned_workout';

  const save = (row: PlannedWorkout) => {
    if (voice) {
      const edited = voicePlanFromSheet(voice.op, row, today);
      if (!edited.ok) return setVoiceFailure(edited.reason);
      replaceVoiceRow(voice.key, edited.value);
      close();
      return;
    }
    actions.saveSession({ ...row, recordedAt: new Date().toISOString() });
    close();
  };

  return (
    <PlannedSessionSheet
      plannedActivities={profileActivities(profile)}
      workBlocks={profileWeek(profile).workBlocks}
      checkins={checkins}
      program={program.data ?? null}
      workouts={log.data ?? []}
      planned={plan.data?.workouts ?? []}
      editing={voice?.start ?? editing}
      date={date}
      today={today}
      title={(voice ? locked : editing) ? w.editTitle : w.title}
      locked={locked}
      submitLabel={voice ? t.voice.command.editor.done : w.save}
      onSave={save}
      onRemove={
        editing && !voice
          ? () => {
              actions.removeSessions(
                [editing],
                format(w.removed, { session: planText.name(editing) }),
              );
              close();
            }
          : undefined
      }
      onCancel={close}
    >
      {voice ? (
        <EditFailure failure={voiceFailure} />
      ) : (
        <RemovePlan session={editing} close={close} />
      )}
    </PlannedSessionSheet>
  );
}

/**
 * "Quitar este plan" (spec 030 AC12): asks first, naming how many pending sessions go and the plan's
 * days; then removes them and the plan, with 10 s to undo. The routine stays. Hidden when the session
 * is not in a training plan or nothing of it is pending.
 */
function RemovePlan({ session, close }: { session: PlannedWorkout | null; close: () => void }) {
  const { t } = useI18n();
  const actions = usePlanActions();
  const removal = useTrainingPlanRemoval(session);
  const [confirming, setConfirming] = useState(false);
  if (!removal) return null;
  const r = t.plan.removePlan;
  if (!confirming) {
    return (
      <Button
        variant="ghost"
        label={r.action}
        onPress={() => setConfirming(true)}
        testID="plan-workout-remove-plan"
      />
    );
  }
  return (
    <Notice tone="warning" message={removal.body} testID="plan-workout-remove-plan-confirm">
      <Button
        variant="danger"
        label={r.confirm}
        onPress={() => {
          const { changes, undo } = removal.build(new Date().toISOString());
          actions.saveWithUndo(changes, undo, r.done, MENU_UNDO_MS);
          close();
        }}
        testID="plan-workout-remove-plan-yes"
      />
      <Button variant="ghost" label={r.cancel} onPress={() => setConfirming(false)} />
    </Notice>
  );
}
