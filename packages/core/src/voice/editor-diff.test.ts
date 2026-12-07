import type { VoiceOperation, VoiceProgram, VoiceRoutineChange } from '@pt/contracts';
import { describe, expect, it } from 'vitest';
import { PROGRAM, uuid } from '../plan/test-fixtures';
import { programReducer, programToDraft } from '../training/program';
import { voiceRoutineFromEditor } from './edits';
import { voiceRoutineChanges } from './editor-diff';

const before: VoiceProgram = programToDraft(PROGRAM);
const A = before.sessions[0]!.id;
const B = before.sessions[1]!.id;
const C = before.sessions[2]!.id;

const line = (
  over: Partial<VoiceRoutineChange> & Pick<VoiceRoutineChange, 'action'>,
): VoiceRoutineChange => ({
  sessionName: 'Rutina A',
  exerciseLabel: null,
  sets: null,
  repsMin: null,
  repsMax: null,
  durationS: null,
  newName: null,
  ...over,
});

const squat = {
  exerciseId: uuid(850),
  label: 'Sentadilla',
  tracking: 'weight_reps' as const,
  sets: 4,
  repsMin: 6,
  repsMax: 8,
  durationS: null,
  restS: null,
};

describe('voiceRoutineChanges: the lines of a routine edited by hand (spec 021 AC10, D27)', () => {
  it('has no line when nothing changed', () => {
    expect(voiceRoutineChanges(before, before)).toEqual([]);
  });

  it('names an exercise added, removed or with new targets, in the session it is in', () => {
    let after = programReducer(before, { type: 'removeExercise', sessionId: A, index: 1 });
    after = programReducer(after, { type: 'addExercises', sessionId: A, exercises: [squat] });
    after = programReducer(after, {
      type: 'updateExercise',
      sessionId: B,
      index: 0,
      patch: { sets: 5 },
    });
    expect(voiceRoutineChanges(before, after)).toEqual([
      line({ action: 'remove_exercise', exerciseLabel: 'Ejercicio 2' }),
      line({
        action: 'add_exercise',
        exerciseLabel: 'Sentadilla',
        sets: 4,
        repsMin: 6,
        repsMax: 8,
      }),
      line({
        action: 'update_exercise',
        sessionName: 'Rutina B',
        exerciseLabel: 'Ejercicio 6',
        sets: 5,
        repsMin: 8,
        repsMax: 12,
      }),
    ]);
  });

  it('names the routine and the sessions renamed, added and removed', () => {
    let after = programReducer(before, { type: 'rename', name: 'Mi rutina' });
    after = programReducer(after, { type: 'renameSession', sessionId: B, name: 'Pierna' });
    after = programReducer(after, { type: 'removeSession', sessionId: C });
    after = programReducer(after, { type: 'addSession', id: uuid(260), name: 'Torso' });
    after = programReducer(after, {
      type: 'addExercises',
      sessionId: uuid(260),
      exercises: [squat],
    });
    expect(voiceRoutineChanges(before, after)).toEqual([
      line({ action: 'rename_routine', sessionName: 'Full body', newName: 'Mi rutina' }),
      line({ action: 'rename_session', sessionName: 'Rutina B', newName: 'Pierna' }),
      line({ action: 'add_session', sessionName: 'Torso' }),
      line({
        action: 'add_exercise',
        sessionName: 'Torso',
        exerciseLabel: 'Sentadilla',
        sets: 4,
        repsMin: 6,
        repsMax: 8,
      }),
      line({ action: 'remove_session', sessionName: 'Rutina C' }),
    ]);
  });

  it('says once that a session has its exercises in a new order', () => {
    let after = programReducer(before, { type: 'moveExercise', sessionId: A, index: 0, offset: 1 });
    after = programReducer(after, { type: 'moveExercise', sessionId: A, index: 3, offset: 1 });
    expect(voiceRoutineChanges(before, after)).toEqual([line({ action: 'reorder_session' })]);
  });

  it('says so too when an exercise added sits above those kept, not when it goes last', () => {
    const added = programReducer(before, {
      type: 'addExercises',
      sessionId: A,
      exercises: [squat],
    });
    const last = added.sessions[0]!.exercises.length - 1;
    const moved = programReducer(added, {
      type: 'moveExercise',
      sessionId: A,
      index: last,
      offset: -1,
    });
    const addLine = line({
      action: 'add_exercise',
      exerciseLabel: 'Sentadilla',
      sets: 4,
      repsMin: 6,
      repsMax: 8,
    });
    expect(voiceRoutineChanges(before, added)).toEqual([addLine]);
    expect(voiceRoutineChanges(before, moved)).toEqual([
      addLine,
      line({ action: 'reorder_session' }),
    ]);
  });

  it('tells two cards of the same exercise apart by their order', () => {
    const twice = programReducer(before, {
      type: 'addExercises',
      sessionId: A,
      exercises: [squat, { ...squat, sets: 2 }],
    });
    const after = programReducer(twice, {
      type: 'removeExercise',
      sessionId: A,
      index: twice.sessions[0]!.exercises.length - 1,
    });
    expect(voiceRoutineChanges(twice, after)).toEqual([
      line({ action: 'remove_exercise', exerciseLabel: 'Sentadilla' }),
    ]);
  });
});

describe('voiceRoutineFromEditor: the routine editor opened from the summary (AC10, AC15, D27)', () => {
  const op: Extract<VoiceOperation, { kind: 'edit_routine' }> = {
    kind: 'edit_routine',
    mention: 'añade sentadilla a la rutina A',
    before,
    after: programReducer(before, { type: 'addExercises', sessionId: A, exercises: [squat] }),
    changes: [line({ action: 'add_exercise', exerciseLabel: 'Sentadilla', sets: 4 })],
  };

  it('takes the routine of the editor, with its lines computed again from the one saved', () => {
    const edited = programReducer(op.after, {
      type: 'updateExercise',
      sessionId: A,
      index: op.after.sessions[0]!.exercises.length - 1,
      patch: { sets: 3 },
    });
    const result = voiceRoutineFromEditor(op, edited);
    expect(result).toEqual({
      ok: true,
      value: {
        ...op,
        after: edited,
        changes: [
          line({
            action: 'add_exercise',
            exerciseLabel: 'Sentadilla',
            sets: 3,
            repsMin: 6,
            repsMax: 8,
          }),
        ],
      },
    });
  });

  it('refuses a routine put back as it was, or one that cannot be saved', () => {
    expect(voiceRoutineFromEditor(op, before)).toEqual({
      ok: false,
      reason: 'nothing_to_change',
    });
    const nameless = programReducer(op.after, { type: 'rename', name: ' ' });
    expect(voiceRoutineFromEditor(op, nameless)).toEqual({ ok: false, reason: 'rules' });
  });
});
