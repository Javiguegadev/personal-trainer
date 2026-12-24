import { PlanContainerSchema, type PlannedWorkout, type ProgramSession } from '@pt/contracts';
import { describe, expect, it } from 'vitest';
import { programPlacements } from './program-placements';

const TODAY = '2026-12-21'; // a Monday; the horizon ends on Sunday 2027-01-17
const AT = '2026-12-21T10:00:00.000Z';
const JOB = '00000000-0000-4000-a000-000000000001';

function ids() {
  let n = 0;
  return () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
}

const session = (id: string, name: string): ProgramSession => ({ id, name, exercises: [] });
const A = session('00000000-0000-4000-b000-00000000000a', 'Torso');
const B = session('00000000-0000-4000-b000-00000000000b', 'Pierna');
const OLD = '00000000-0000-4000-c000-000000000001';

const SCHEDULE = [
  { weekday: 1 as const, sessionId: A.id, startMinute: 1110, minutes: 60 },
  { weekday: 3 as const, sessionId: B.id, startMinute: 1110, minutes: 60 },
  { weekday: 5 as const, sessionId: A.id, startMinute: null, minutes: 45 },
];

let rowCount = 0;
const row = (localDate: string, over: Partial<PlannedWorkout> = {}): PlannedWorkout => ({
  id: `00000000-0000-4000-d000-${String(++rowCount).padStart(12, '0')}`,
  localDate,
  startMinute: null,
  kind: 'gym',
  activity: null,
  name: null,
  minutes: 60,
  isMatch: false,
  programSessionId: null,
  repeatWorkoutId: null,
  recordedAt: '2026-12-01T10:00:00.000Z',
  ...over,
});

describe('programPlacements (spec 030 AC11, AC12)', () => {
  it('places a session on every scheduled day up to the end of the horizon', () => {
    const out = programPlacements({
      program: { sessions: [A, B] },
      schedule: SCHEDULE,
      today: TODAY,
      planned: [],
      aiJobId: JOB,
      newId: ids(),
      recordedAt: AT,
    });
    expect(out.placed).toHaveLength(12);
    expect(out.placed.at(-1)!.localDate).toBe('2027-01-15');
    expect(out.placed[0]).toEqual({
      id: expect.any(String),
      localDate: TODAY,
      startMinute: 1110,
      kind: 'gym',
      activity: null,
      name: 'Torso',
      minutes: 60,
      isMatch: false,
      programSessionId: A.id,
      repeatWorkoutId: null,
      recordedAt: AT,
      containerId: out.container!.id,
      origin: 'ai',
    });
    expect(out.placed[2]).toMatchObject({
      localDate: '2026-12-25',
      startMinute: null,
      minutes: 45,
    });
    expect(PlanContainerSchema.parse(out.container)).toEqual({
      id: out.container!.id,
      kind: 'training',
      origin: 'ai',
      aiJobId: JOB,
      fromDate: TODAY,
      toDate: '2027-01-17',
      recordedAt: AT,
    });
    expect(out.changes.workouts.containers).toEqual([out.container]);
    expect(out.undo.workouts.containerDeletes).toEqual([{ id: out.container!.id, recordedAt: AT }]);
  });

  it('keeps a day with another planned gym session, replaces one of the old routine', () => {
    const free = row('2026-12-23');
    const old = row('2026-12-25', { programSessionId: OLD, name: 'Full body' });
    const busy = [1, 2, 3, 4].map(() =>
      row('2026-12-28', { kind: 'sport', activity: 'football', minutes: 30 }),
    );
    const run = row('2027-01-04', { kind: 'cardio', activity: 'running' });
    const out = programPlacements({
      program: { sessions: [A, B] },
      schedule: SCHEDULE,
      today: TODAY,
      planned: [free, old, ...busy, run],
      aiJobId: JOB,
      newId: ids(),
      recordedAt: AT,
    });
    const dates = out.placed.map((p) => p.localDate);
    expect(dates).not.toContain('2026-12-23');
    expect(dates).not.toContain('2026-12-28');
    expect(dates).toContain('2026-12-25');
    expect(dates).toContain('2027-01-04');
    expect(out.placed).toHaveLength(10);
    expect(out.changes.workouts.deletes).toEqual([{ id: old.id, recordedAt: AT }]);
    expect(out.undo.workouts.upserts).toEqual([{ ...old, recordedAt: AT }]);
    expect(out.undo.workouts.deletes).toEqual(
      out.placed.map((p) => ({ id: p.id, recordedAt: AT })),
    );
  });

  it('skips a day whose session the user removed in the editor, and writes no empty container', () => {
    const out = programPlacements({
      program: { sessions: [B] },
      schedule: [SCHEDULE[0]!],
      today: TODAY,
      planned: [],
      aiJobId: JOB,
      newId: ids(),
      recordedAt: AT,
    });
    expect(out.placed).toEqual([]);
    expect(out.container).toBeNull();
    expect(out.changes.workouts.containers).toEqual([]);
  });

  it('marks the fallback as a plan of the app, not of the AI', () => {
    const out = programPlacements({
      program: { sessions: [A, B] },
      schedule: SCHEDULE,
      today: '2026-12-26',
      planned: [],
      aiJobId: null,
      newId: ids(),
      recordedAt: AT,
    });
    expect(out.container).toMatchObject({ origin: 'menu', aiJobId: null, fromDate: '2026-12-26' });
    expect(out.placed[0]).toMatchObject({ localDate: '2026-12-28', origin: 'menu' });
  });
});
