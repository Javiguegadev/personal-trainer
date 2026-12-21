import type { WorkoutProgramAiFallback } from '@pt/api-client';
import type {
  InjuryScreenResult,
  ProgramExercise,
  WorkoutProgramAiNotice,
  WorkoutProgramAiReason,
  WorkoutProgramAiScheduleDay,
  WorkoutProgramAiSummary,
} from '@pt/contracts';
import {
  canSaveProgram,
  formatMinuteOfDay,
  KNOWLEDGE_SOURCES,
  knowledgePassage,
  knowledgeShortName,
  type ProgramAction,
  type ProgramDraft,
} from '@pt/core';
import { tokens } from '@pt/ui';
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { useI18n } from '@/hooks/useI18n';
import { AppText } from './AppText';
import { Button } from './Button';
import { Card } from './Card';
import { InjuryLines } from './InjuryScreenFields';
import { Notice } from './Notice';
import { RoutineEditorFields } from './RoutineEditorFields';
import { Screen } from './Screen';
import type { WeekdayKey } from './WeekdayChips';

/**
 * The AI program's preview (spec 030 AC10, AC13): the gym days with their sessions, the summary and its
 * sources, a reason per session, "Orientativo", the lines that apply, and the routine in the editor of
 * spec 010 (rename, add, remove, reorder, change sets, reps and rest). Nothing is written before
 * "Guardar programa"; replacing a routine asks first (AC11).
 */
export function ProgramAiPreview({
  draft,
  dispatch,
  schedule,
  daysChosen,
  reasons,
  summary,
  notices,
  injury,
  fallback,
  lines,
  confirm,
  onAddExercise,
  exerciseNote,
  onSave,
  onCancelConfirm,
  onBack,
}: {
  draft: ProgramDraft;
  dispatch: (action: ProgramAction) => void;
  schedule: readonly WorkoutProgramAiScheduleDay[];
  daysChosen: boolean;
  reasons: readonly WorkoutProgramAiReason[];
  summary: WorkoutProgramAiSummary | null;
  notices: readonly WorkoutProgramAiNotice[];
  injury: InjuryScreenResult;
  /** Why the starter routine is shown in place of the AI's (AC13); null for the AI's. */
  fallback: WorkoutProgramAiFallback | null;
  /** The pain and training-load lines of the profile. */
  lines: ReactNode;
  /** "Tu rutina actual se borrará…" once "Guardar programa" was tapped over a routine; else null. */
  confirm: string | null;
  onAddExercise: (sessionId: string) => void;
  exerciseNote: (exercise: ProgramExercise) => string | null;
  onSave: () => void;
  onCancelConfirm: () => void;
  onBack: () => void;
}) {
  const { t, format, locale } = useI18n();
  const a = t.programAi;
  const p = a.preview;
  const sessionName = (id: string) => draft.sessions.find((s) => s.id === id)?.name ?? null;
  const sources = [
    ...new Set(
      (summary?.cited ?? []).flatMap((id) => {
        const passage = knowledgePassage(id);
        return passage ? [passage.sourceId] : [];
      }),
    ),
  ];
  const canSave = canSaveProgram(draft);

  return (
    <Screen
      testID="program-ai-preview"
      footer={
        <>
          {confirm ? (
            <Notice tone="warning" message={confirm} testID="program-ai-replace-confirm" />
          ) : null}
          {!canSave ? (
            <AppText variant="caption" tone="muted">
              {t.routine.editor.cantSave}
            </AppText>
          ) : null}
          <Button
            label={confirm ? p.replaceYes : p.save}
            disabled={!canSave}
            onPress={onSave}
            testID="program-ai-save"
          />
          <Button
            variant="ghost"
            label={confirm ? a.cancel : p.back}
            onPress={confirm ? onCancelConfirm : onBack}
            testID="program-ai-back"
          />
        </>
      }
    >
      <AppText variant="title" accessibilityRole="header">
        {p.title}
      </AppText>
      {fallback ? (
        <Notice tone="info" message={a.fallback[fallback]} testID="program-ai-fallback" />
      ) : (
        <AppText variant="caption" tone="muted" testID="program-ai-approximate">
          {p.approximate}
        </AppText>
      )}
      <Card title={p.schedule} testID="program-ai-schedule">
        {schedule.map((day) => {
          const session = sessionName(day.sessionId);
          if (session === null) return null;
          return (
            <AppText key={day.weekday} testID={`program-ai-schedule-${day.weekday}`}>
              {day.startMinute === null
                ? format(p.scheduleLine, { day: a.weekday[day.weekday as WeekdayKey], session })
                : format(p.scheduleLineTime, {
                    day: a.weekday[day.weekday as WeekdayKey],
                    session,
                    time: formatMinuteOfDay(day.startMinute, locale),
                  })}
            </AppText>
          );
        })}
        {daysChosen ? (
          <AppText variant="caption" tone="muted">
            {fallback ? p.chosenDaysApp : p.chosenDays}
          </AppText>
        ) : null}
      </Card>
      {summary ? (
        <Card title={p.summary} testID="program-ai-summary">
          <AppText>{summary.text}</AppText>
          {sources.map((id) => {
            const name = knowledgeShortName(id);
            return (
              <AppText key={id} variant="caption" tone="muted" testID={`program-ai-source-${id}`}>
                {name === null
                  ? p.sourceRules
                  : format(p.source, {
                      evidence: p.evidence[KNOWLEDGE_SOURCES[id].evidence],
                      name,
                    })}
              </AppText>
            );
          })}
        </Card>
      ) : null}
      {reasons.length > 0 ? (
        <Card title={p.sessions} testID="program-ai-reasons">
          {reasons.map((reason) => {
            const session = sessionName(reason.sessionId);
            return session === null ? null : (
              <AppText key={reason.sessionId}>
                {format(p.reason, { session, reason: reason.text })}
              </AppText>
            );
          })}
        </Card>
      ) : null}
      <InjuryLines result={injury} />
      {notices.map((notice) => (
        <Notice
          key={notice}
          tone="info"
          message={p.notices[notice]}
          testID={`program-ai-notice-${notice}`}
        />
      ))}
      {lines}
      <View style={styles.routine}>
        <AppText variant="subtitle" accessibilityRole="header">
          {p.routine}
        </AppText>
        <AppText variant="caption" tone="muted">
          {p.routineHint}
        </AppText>
      </View>
      <RoutineEditorFields
        draft={draft}
        dispatch={dispatch}
        onAddExercise={onAddExercise}
        exerciseNote={exerciseNote}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  routine: { gap: tokens.space.xs, marginTop: tokens.space.md },
});
