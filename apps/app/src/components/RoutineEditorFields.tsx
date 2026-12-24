import { PROGRAM_LIMITS } from '@pt/contracts';
import type { ProgramExercise } from '@pt/contracts';
import type { ProgramAction, ProgramDraft } from '@pt/core';
import { useState } from 'react';
import { useI18n } from '@/hooks/useI18n';
import { newId } from '@/lib/id';
import { AppText } from './AppText';
import { Button } from './Button';
import { Card } from './Card';
import { ProgramExerciseRow } from './ProgramExerciseRow';
import { TextField } from './TextField';

/**
 * The routine editor's fields (spec 010 AC16): the routine's name, its sessions with their exercises,
 * sets, reps and rest, and the sessions added or removed. "Mi rutina" and a professional's routine
 * proposal (spec 022 AC12) share them; each screen keeps its draft and adds exercises its own way.
 */
export function RoutineEditorFields({
  draft,
  dispatch,
  onAddExercise,
  exerciseNote,
}: {
  draft: ProgramDraft;
  dispatch: (action: ProgramAction) => void;
  /** "Añadir ejercicio" of a session: the screen opens its picker. */
  onAddExercise: (sessionId: string) => void;
  /** A line under an exercise (the AI program's "Carga tu rodilla", spec 030 AC7). */
  exerciseNote?: (exercise: ProgramExercise) => string | null;
}) {
  const { t, format } = useI18n();
  const [openRow, setOpenRow] = useState<string | null>(null);
  const e = t.routine.editor;

  return (
    <>
      <TextField
        label={e.name}
        value={draft.name}
        onChangeText={(name) => dispatch({ type: 'rename', name })}
        maxLength={PROGRAM_LIMITS.nameMax}
        testID="routine-name"
      />
      {draft.sessions.map((session, s) => (
        <Card key={session.id} title={session.name || format(e.newSession, { n: s + 1 })}>
          <TextField
            label={e.sessionName}
            value={session.name}
            onChangeText={(name) =>
              dispatch({ type: 'renameSession', sessionId: session.id, name })
            }
            maxLength={PROGRAM_LIMITS.sessionNameMax}
            testID={`routine-session-name-${s}`}
          />
          {session.exercises.length === 0 ? (
            <AppText tone="muted">{e.emptySession}</AppText>
          ) : (
            session.exercises.map((exercise, i) => {
              const rowKey = `${session.id}:${i}`;
              return (
                <ProgramExerciseRow
                  key={`${rowKey}:${exercise.exerciseId ?? exercise.label}`}
                  exercise={exercise}
                  index={i}
                  count={session.exercises.length}
                  open={openRow === rowKey}
                  onToggle={() => setOpenRow(openRow === rowKey ? null : rowKey)}
                  onChange={(patch) =>
                    dispatch({ type: 'updateExercise', sessionId: session.id, index: i, patch })
                  }
                  onMove={(offset) => {
                    setOpenRow(null);
                    dispatch({ type: 'moveExercise', sessionId: session.id, index: i, offset });
                  }}
                  onRemove={() => {
                    setOpenRow(null);
                    dispatch({ type: 'removeExercise', sessionId: session.id, index: i });
                  }}
                  note={exerciseNote?.(exercise) ?? null}
                  testID={`routine-exercise-${s}-${i}`}
                />
              );
            })
          )}
          {session.exercises.length < PROGRAM_LIMITS.exercisesPerSessionMax ? (
            <Button
              variant="secondary"
              label={e.addExercise}
              onPress={() => onAddExercise(session.id)}
              testID={`routine-add-exercise-${s}`}
            />
          ) : null}
          {draft.sessions.length > PROGRAM_LIMITS.sessionsMin ? (
            <Button
              variant="ghost"
              label={e.removeSession}
              onPress={() => dispatch({ type: 'removeSession', sessionId: session.id })}
              testID={`routine-remove-session-${s}`}
            />
          ) : null}
        </Card>
      ))}
      {draft.sessions.length < PROGRAM_LIMITS.sessionsMax ? (
        <Button
          variant="secondary"
          label={e.addSession}
          onPress={() =>
            dispatch({
              type: 'addSession',
              id: newId(),
              name: format(e.newSession, { n: draft.sessions.length + 1 }),
            })
          }
          testID="routine-add-session"
        />
      ) : null}
    </>
  );
}
