/**
 * The lines of a routine or a week edited by hand (spec 021 AC10, D27): "Editar" opens the editor of
 * "Mi rutina" or "Mi semana", which may change anything, so the summary's lines are computed again by
 * comparing what is saved now with what "Confirmar" will save.
 */
import type {
  ActivityDay,
  PlannedActivity,
  ProgramExercise,
  VoiceProgram,
  VoiceRoutineChange,
  VoiceWeek,
  VoiceWeekChange,
  WorkBlock,
} from '@pt/contracts';

const routineLine = (
  action: VoiceRoutineChange['action'],
  sessionName: string,
  over: Partial<VoiceRoutineChange> = {},
): VoiceRoutineChange => ({
  action,
  sessionName,
  exerciseLabel: null,
  sets: null,
  repsMin: null,
  repsMax: null,
  durationS: null,
  newName: null,
  ...over,
});

/** An exercise's line with the target it has after the change. */
const exerciseLine = (
  action: 'add_exercise' | 'update_exercise',
  sessionName: string,
  exercise: ProgramExercise,
) =>
  routineLine(action, sessionName, {
    exerciseLabel: exercise.label,
    sets: exercise.sets,
    repsMin: exercise.repsMin,
    repsMax: exercise.repsMax,
    durationS: exercise.durationS,
  });

/** An exercise that no longer exists keeps only its name. */
const exerciseKey = (exercise: ProgramExercise) => exercise.exerciseId ?? `label:${exercise.label}`;

const sameTarget = (a: ProgramExercise, b: ProgramExercise) =>
  a.sets === b.sets &&
  a.repsMin === b.repsMin &&
  a.repsMax === b.repsMax &&
  a.durationS === b.durationS &&
  a.restS === b.restS;

/**
 * The routine's lines: its name, then each session in order (renamed or new, its exercises removed,
 * added, with new targets, in a new order), then the sessions removed. The same exercise twice in a
 * session is matched card by card in order.
 */
export function voiceRoutineChanges(
  before: VoiceProgram,
  after: VoiceProgram,
): VoiceRoutineChange[] {
  const lines: VoiceRoutineChange[] = [];
  if (after.name.trim() !== before.name.trim()) {
    lines.push(routineLine('rename_routine', before.name, { newName: after.name.trim() }));
  }
  for (const session of after.sessions) {
    const old = before.sessions.find((s) => s.id === session.id);
    if (!old) {
      lines.push(routineLine('add_session', session.name));
      for (const e of session.exercises) lines.push(exerciseLine('add_exercise', session.name, e));
      continue;
    }
    if (old.name.trim() !== session.name.trim()) {
      lines.push(routineLine('rename_session', old.name, { newName: session.name.trim() }));
    }
    const matched = new Set<number>();
    /** [index before, index after] of each exercise kept, in the order after. */
    const pairs: [number, number][] = [];
    session.exercises.forEach((exercise, i) => {
      const j = old.exercises.findIndex(
        (o, k) => !matched.has(k) && exerciseKey(o) === exerciseKey(exercise),
      );
      if (j < 0) return;
      matched.add(j);
      pairs.push([j, i]);
    });
    old.exercises.forEach((o, k) => {
      if (!matched.has(k)) {
        lines.push(routineLine('remove_exercise', session.name, { exerciseLabel: o.label }));
      }
    });
    const keptAt = (i: number) => pairs.some(([, a]) => a === i);
    session.exercises.forEach((e, i) => {
      if (!keptAt(i)) lines.push(exerciseLine('add_exercise', session.name, e));
    });
    for (const [j, i] of pairs) {
      const now = session.exercises[i]!;
      if (!sameTarget(old.exercises[j]!, now)) {
        lines.push(exerciseLine('update_exercise', session.name, now));
      }
    }
    // A new order: those kept are not in their old order, or an exercise added sits above one kept
    // (an exercise added goes last unless moved).
    const lastKept = pairs.at(-1)?.[1] ?? -1;
    const addedAbove = session.exercises.some((_, i) => i < lastKept && !keptAt(i));
    if (addedAbove || pairs.some(([j], n) => n > 0 && j < pairs[n - 1]![0])) {
      lines.push(routineLine('reorder_session', session.name));
    }
  }
  for (const old of before.sessions) {
    if (!after.sessions.some((s) => s.id === old.id)) {
      lines.push(routineLine('remove_session', old.name));
    }
  }
  return lines;
}

// ── The week ─────────────────────────────────────────────────────────────────────────────────────

/** A line of a week change; a value not given is null. */
export const voiceWeekLine = (
  action: VoiceWeekChange['action'],
  activity: Pick<PlannedActivity, 'kind' | 'label'> | null,
  over: Partial<VoiceWeekChange> = {},
): VoiceWeekChange => ({
  action,
  activityLabel: activity?.label ?? null,
  activityKind: activity?.kind ?? null,
  weekday: null,
  toWeekday: null,
  startMinute: null,
  endMinute: null,
  workPattern: null,
  sessionsPerWeek: null,
  minutesAssumed: false,
  ...over,
});

const workLines = (before: VoiceWeek, after: VoiceWeek): VoiceWeekChange[] => {
  const lines: VoiceWeekChange[] = [];
  if (after.workPattern !== before.workPattern) {
    lines.push(voiceWeekLine('set_work_pattern', null, { workPattern: after.workPattern }));
  }
  if (after.workPattern !== 'fixed') return lines;
  const old = before.workPattern === 'fixed' ? before.workBlocks : [];
  const hours = after.workBlocks.filter((b) => {
    const was = old.find((o) => o.weekday === b.weekday);
    return !was || was.startMinute !== b.startMinute || was.endMinute !== b.endMinute;
  });
  const [first] = hours;
  // Every work day with the same new hours: one line, as "Trabajo: 8:00–16:00" says.
  const shared =
    first &&
    hours.length > 1 &&
    hours.length === after.workBlocks.length &&
    hours.every((b) => b.startMinute === first.startMinute && b.endMinute === first.endMinute);
  const at = (b: WorkBlock, weekday: number | null) =>
    voiceWeekLine('set_work_hours', null, {
      weekday,
      startMinute: b.startMinute,
      endMinute: b.endMinute,
    });
  if (shared) lines.push(at(first, null));
  else for (const b of hours) lines.push(at(b, b.weekday));
  for (const o of old) {
    if (!after.workBlocks.some((b) => b.weekday === o.weekday)) {
      lines.push(voiceWeekLine('remove_work_day', null, { weekday: o.weekday }));
    }
  }
  return lines;
};

/** The lines of an activity kept: its days moved, removed or added, matches, times and count. */
const activityLines = (old: PlannedActivity, now: PlannedActivity): VoiceWeekChange[] => {
  const lines: VoiceWeekChange[] = [];
  const has = (a: PlannedActivity, weekday: number) => a.days.some((d) => d.weekday === weekday);
  const removed = old.days.filter((d) => !has(now, d.weekday));
  const added = now.days.filter((d) => !has(old, d.weekday));
  /** [before, after] of each day kept; a day moved counts as kept on its new weekday. */
  const pairs: [ActivityDay, ActivityDay][] = now.days.flatMap((d) => {
    const was = old.days.find((o) => o.weekday === d.weekday);
    return was ? [[was, d] as [ActivityDay, ActivityDay]] : [];
  });
  const [from] = removed;
  const [to] = added;
  if (from && to && removed.length === 1 && added.length === 1) {
    lines.push(
      voiceWeekLine('move_activity_day', now, { weekday: from.weekday, toWeekday: to.weekday }),
    );
    pairs.push([from, to]);
  } else {
    for (const d of removed) {
      lines.push(voiceWeekLine('remove_activity_day', now, { weekday: d.weekday }));
    }
    for (const d of added) {
      lines.push(
        voiceWeekLine('add_activity_day', now, { weekday: d.weekday, startMinute: d.startMinute }),
      );
      if (d.isMatch) {
        lines.push(
          voiceWeekLine('set_match_day', now, { weekday: d.weekday, startMinute: d.startMinute }),
        );
      }
    }
  }
  for (const [o, n] of pairs) {
    if (n.isMatch && !o.isMatch) {
      lines.push(
        voiceWeekLine('set_match_day', now, { weekday: n.weekday, startMinute: n.startMinute }),
      );
    } else if (o.isMatch && !n.isMatch) {
      lines.push(voiceWeekLine('unset_match_day', now, { weekday: n.weekday }));
    }
  }
  const timeLine = (startMinute: number | null, weekday: number | null) =>
    startMinute === null
      ? voiceWeekLine('clear_activity_time', now, { weekday })
      : voiceWeekLine('set_activity_time', now, { weekday, startMinute });
  const timed = pairs.filter(([o, n]) => o.startMinute !== n.startMinute);
  // The training days share one time (spec 010 AC2): all of them changed is one line.
  const training = pairs.filter(([o, n]) => !o.isMatch && !n.isMatch);
  const [firstTraining] = training;
  const shared =
    firstTraining &&
    training.every(
      ([o, n]) => o.startMinute !== n.startMinute && n.startMinute === firstTraining[1].startMinute,
    );
  if (shared) lines.push(timeLine(firstTraining[1].startMinute, null));
  for (const [o, n] of timed) {
    if (!(shared && !o.isMatch && !n.isMatch)) lines.push(timeLine(n.startMinute, n.weekday));
  }
  if (now.days.length === 0 && now.sessionsPerWeek !== old.sessionsPerWeek) {
    lines.push(voiceWeekLine('set_sessions', now, { sessionsPerWeek: now.sessionsPerWeek }));
  }
  return lines;
};

/** The lines of an activity added: the command's line, then its other days, matches and count. */
const addedLines = (
  activity: PlannedActivity,
  said: readonly VoiceWeekChange[],
): VoiceWeekChange[] => {
  const [first, ...others] = activity.days;
  const assumed = said.some(
    (c) =>
      c.action === 'add_activity' &&
      c.minutesAssumed &&
      c.activityKind === activity.kind &&
      c.activityLabel === activity.label,
  );
  const lines = [
    voiceWeekLine('add_activity', activity, {
      weekday: first?.weekday ?? null,
      startMinute: first?.startMinute ?? null,
      minutesAssumed: assumed,
    }),
  ];
  for (const d of others) {
    lines.push(
      voiceWeekLine('add_activity_day', activity, {
        weekday: d.weekday,
        startMinute: d.startMinute,
      }),
    );
  }
  for (const d of activity.days) {
    if (d.isMatch) {
      lines.push(
        voiceWeekLine('set_match_day', activity, {
          weekday: d.weekday,
          startMinute: d.startMinute,
        }),
      );
    }
  }
  if (activity.days.length === 0 && activity.sessionsPerWeek !== 1) {
    lines.push(
      voiceWeekLine('set_sessions', activity, { sessionsPerWeek: activity.sessionsPerWeek }),
    );
  }
  return lines;
};

/** What neither the command nor "Mi semana" changes tells an activity apart. */
const activityKey = (a: PlannedActivity) =>
  [a.kind, a.label ?? '', a.minutesPerSession, a.intensity].join('|');

/**
 * The week's lines: the work hours, when the day starts, then each activity in order (added, or its
 * days, matches, times and count), then the activities removed. `said` are the command's lines: an
 * activity it added without its duration stays «estimada».
 */
export function voiceWeekChanges(
  before: VoiceWeek,
  after: VoiceWeek,
  said: readonly VoiceWeekChange[] = [],
): VoiceWeekChange[] {
  const lines = workLines(before, after);
  if (after.dayStartMinute !== before.dayStartMinute) {
    lines.push(voiceWeekLine('set_day_start', null, { startMinute: after.dayStartMinute }));
  }
  const matched = new Set<number>();
  for (const activity of after.plannedActivities) {
    const j = before.plannedActivities.findIndex(
      (o, k) => !matched.has(k) && activityKey(o) === activityKey(activity),
    );
    if (j < 0) {
      lines.push(...addedLines(activity, said));
      continue;
    }
    matched.add(j);
    lines.push(...activityLines(before.plannedActivities[j]!, activity));
  }
  before.plannedActivities.forEach((o, k) => {
    if (!matched.has(k)) lines.push(voiceWeekLine('remove_activity', o));
  });
  return lines;
}
