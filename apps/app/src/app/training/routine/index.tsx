import { saveProgramVariables } from '@pt/api-client';
import type { Profile, Program, VoiceOperation } from '@pt/contracts';
import {
  canSaveProgram,
  programToDraft,
  programToRequest,
  routineSafety,
  voiceRoutineFromEditor,
  type ProgramDraft,
  type VoiceEditResult,
} from '@pt/core';
import { tokens } from '@pt/ui';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { AppText } from '@/components/AppText';
import { BlockingState } from '@/components/BlockingState';
import { Button } from '@/components/Button';
import { Notice } from '@/components/Notice';
import { OfflineBanner } from '@/components/OfflineBanner';
import { RoutineEditorFields } from '@/components/RoutineEditorFields';
import { Screen } from '@/components/Screen';
import { SyncBadge } from '@/components/SyncBadge';
import { EditFailure, VoiceEditorGone } from '@/components/VoiceEditors';
import { useI18n } from '@/hooks/useI18n';
import { useProgramAiEntry } from '@/hooks/useProgramAiEntry';
import { useTheme } from '@/hooks/useTheme';
import { useExerciseLookups } from '@/hooks/useTraining';
import {
  useDeleteProgram,
  useMe,
  usePendingTrainingIds,
  useProgram,
  useSaveProgram,
} from '@/lib/api';
import { dispatchRoutineDraft, setRoutineDraft, useRoutineDraft } from '@/lib/routineDraft';
import { readVoiceLine, replaceVoiceRow } from '@/lib/voiceDraft';

type VoiceEditFailure = Extract<VoiceEditResult<unknown>, { ok: false }>['reason'];

/**
 * "Mi rutina" (spec 010 AC16, AC20): the draft the wizard or "Mi rutina" put in `routineDraft` (the
 * proposal, or a copy of the saved routine), with its name, its sessions and their exercises, sets and
 * reps. "Guardar rutina" is one queued write, so it works offline (AC21); a new routine replaces the
 * old one after a confirmation.
 */
export default function RoutineRoute() {
  const me = useMe();
  const router = useRouter();
  const program = useProgram();
  const draft = useRoutineDraft();
  // A line of a voice command's summary (spec 021 D27): its routine is the draft, "Listo" puts it back.
  const params = useLocalSearchParams<{ voice?: string }>();
  const [voiceOp] = useState(() =>
    params.voice ? readVoiceLine(params.voice, ['edit_routine']) : null,
  );

  // A voice command's draft goes with the screen, so "Mi rutina" never opens on it later.
  useEffect(() => {
    if (!params.voice) return;
    return () => setRoutineDraft(null);
  }, [params.voice]);

  // Opened by a link or a reload: no draft in memory yet, so start from the saved routine.
  useEffect(() => {
    if (!params.voice && !draft && program.data) setRoutineDraft(programToDraft(program.data));
  }, [params.voice, draft, program.data]);

  if (params.voice && (!voiceOp || !draft)) {
    return (
      <VoiceEditorGone
        onClose={() => (router.canGoBack() ? router.back() : router.replace('/training'))}
      />
    );
  }
  if (!me.data?.profile) return <BlockingState />;
  return (
    <RoutineScreen
      profile={me.data.profile}
      saved={program.data ?? null}
      loading={!draft && (program.isPending || Boolean(program.data))}
      failed={!draft && program.isError && !program.data}
      onRetry={() => void program.refetch()}
      voice={params.voice && voiceOp ? { key: params.voice, op: voiceOp } : null}
    />
  );
}

type VoiceRoutine = { key: string; op: Extract<VoiceOperation, { kind: 'edit_routine' }> };

function RoutineScreen({
  profile,
  saved,
  loading,
  failed,
  onRetry,
  voice,
}: {
  profile: Profile;
  saved: Program | null;
  loading: boolean;
  failed: boolean;
  onRetry: () => void;
  voice: VoiceRoutine | null;
}) {
  const { t, locale } = useI18n();
  const { colors } = useTheme();
  const router = useRouter();
  const draft = useRoutineDraft();
  const { exercises } = useExerciseLookups();
  const save = useSaveProgram();
  const remove = useDeleteProgram();
  const pendingIds = usePendingTrainingIds();
  const [confirm, setConfirm] = useState<'replace' | 'delete' | null>(null);
  const [voiceFailure, setVoiceFailure] = useState<VoiceEditFailure | null>(null);
  const r = t.routine;
  const e = r.editor;
  const safety = routineSafety(profile.safetyFlags);
  const programAi = useProgramAiEntry(profile);

  const close = () => {
    // A voice command's draft goes when the screen does (RoutineRoute), so it never shows "Ninguna".
    if (!voice) setRoutineDraft(null);
    if (router.canGoBack()) router.back();
    else router.replace('/training');
  };

  if (loading) {
    return (
      <Screen testID="routine-screen">
        <ActivityIndicator color={colors.primary} accessibilityLabel={t.common.loading} />
      </Screen>
    );
  }
  if (!draft) {
    return (
      <Screen testID="routine-screen">
        <AppText variant="title">{e.title}</AppText>
        {failed ? (
          <>
            <Notice tone="danger" message={e.loadError} />
            <Button variant="secondary" label={t.common.retry} onPress={onRetry} />
          </>
        ) : (
          <>
            <AppText tone="muted" testID="routine-none">
              {e.none}
            </AppText>
            <Button
              label={r.create}
              onPress={() => router.replace('/training/routine/new')}
              testID="routine-none-create"
            />
          </>
        )}
        <Button variant="ghost" label={e.cancel} onPress={close} />
      </Screen>
    );
  }

  const isNew = saved?.id !== draft.id;
  const replacing = isNew && saved !== null;
  const canSave = canSaveProgram(draft);

  const write = (current: ProgramDraft) => {
    const recordedAt = new Date().toISOString();
    // "Cambiar de rutina" (AC20): the delete goes first in the same queue, so the API never sees two.
    if (saved && saved.id !== current.id) remove.mutate({ id: saved.id, recordedAt });
    const request = programToRequest(current, { recordedAt, locale });
    save.mutate(saveProgramVariables(current.id, request, exercises, saved));
    close();
  };

  const onSave = () => {
    if (!canSave) return;
    if (replacing && confirm !== 'replace') {
      setConfirm('replace');
      return;
    }
    write(draft);
  };

  const onDelete = () => {
    if (!saved) return;
    remove.mutate({ id: saved.id, recordedAt: new Date().toISOString() });
    close();
  };

  // "Listo" puts the routine back into the command's summary; nothing is saved here (D27).
  const onDone = (line: VoiceRoutine) => {
    const edited = voiceRoutineFromEditor(line.op, draft);
    if (!edited.ok) return setVoiceFailure(edited.reason);
    replaceVoiceRow(line.key, edited.value);
    close();
  };

  return (
    <Screen
      testID="routine-screen"
      footer={
        voice ? (
          <>
            <EditFailure failure={voiceFailure} />
            {!canSave ? (
              <AppText variant="caption" tone="muted" testID="routine-cant-save">
                {e.cantSave}
              </AppText>
            ) : null}
            <Button
              label={t.voice.command.editor.done}
              disabled={!canSave}
              onPress={() => onDone(voice)}
              testID="routine-save"
            />
            <Button variant="ghost" label={e.cancel} onPress={close} testID="routine-cancel" />
          </>
        ) : (
          <>
            {confirm === 'replace' ? (
              <Notice tone="warning" message={e.replaceConfirm} testID="routine-replace-confirm" />
            ) : null}
            {!canSave ? (
              <AppText variant="caption" tone="muted" testID="routine-cant-save">
                {e.cantSave}
              </AppText>
            ) : null}
            <Button
              label={confirm === 'replace' ? e.replaceYes : e.save}
              disabled={!canSave}
              onPress={onSave}
              testID="routine-save"
            />
            <Button
              variant="ghost"
              label={e.cancel}
              onPress={confirm === 'replace' ? () => setConfirm(null) : close}
              testID="routine-cancel"
            />
          </>
        )
      }
    >
      <View style={styles.title}>
        <AppText variant="title" style={styles.flex}>
          {isNew ? e.newTitle : e.title}
        </AppText>
        {saved && pendingIds.includes(saved.id) ? <SyncBadge /> : null}
      </View>
      <OfflineBanner />
      {draft.origin === 'template' ? (
        <AppText variant="caption" tone="muted" testID="routine-provisional">
          {e.provisional}
        </AppText>
      ) : null}
      {safety.showsPainLine ? (
        <AppText variant="caption" tone="muted" testID="routine-pain-line">
          {r.painLine}
        </AppText>
      ) : null}
      <RoutineEditorFields
        draft={draft}
        dispatch={dispatchRoutineDraft}
        onAddExercise={(sessionId) =>
          router.push({ pathname: '/training/picker', params: { routine: sessionId } })
        }
      />
      {/* "Cambiar de rutina" and "Borrar rutina" are not edits of a voice command (D27). */}
      {isNew || voice ? null : (
        <View style={styles.danger}>
          <Button
            variant="ghost"
            label={e.change}
            onPress={() => router.replace('/training/routine/new')}
            testID="routine-change"
          />
          {/* Spec 030 AC1: an AI program in place of this routine, asked before it is replaced. */}
          {programAi ? (
            <Button
              variant="ghost"
              label={t.programAi.change}
              accessibilityLabel={t.programAi.openLabel}
              onPress={() => router.replace('/training/program-ai')}
              testID="routine-change-ai"
            />
          ) : null}
          {confirm === 'delete' ? (
            <Notice tone="warning" message={e.deleteConfirm} testID="routine-delete-confirm">
              <View style={styles.confirm}>
                <Button
                  variant="danger"
                  label={e.deleteYes}
                  onPress={onDelete}
                  testID="routine-delete-yes"
                />
                <Button variant="ghost" label={e.cancel} onPress={() => setConfirm(null)} />
              </View>
            </Notice>
          ) : (
            <Button
              variant="ghost"
              label={e.delete}
              onPress={() => setConfirm('delete')}
              testID="routine-delete"
            />
          )}
        </View>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  title: { flexDirection: 'row', alignItems: 'center', gap: tokens.space.sm },
  flex: { flex: 1 },
  danger: { gap: tokens.space.xs, marginTop: tokens.space.md },
  confirm: { flexDirection: 'row', gap: tokens.space.sm, marginTop: tokens.space.sm },
});
