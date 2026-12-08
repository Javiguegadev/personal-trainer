import type {
  PlannedActivity,
  Targets,
  VoiceOperation,
  VoiceWeek,
  VoiceWeekChange,
} from '@pt/contracts';
import { describe, expect, it } from 'vitest';
import { FOOTBALL, GYM_MWF, OFFICE, TODAY } from '../plan/test-fixtures';
import {
  applyDaysToActivity,
  setActivityStartMinute,
  setMatchDay,
  toggleActivityDay,
} from '../week/typical';
import { voiceWeekFromEditor } from './edits';
import { voiceWeekChanges } from './editor-diff';

const WEEK: VoiceWeek = {
  workPattern: 'fixed',
  workBlocks: OFFICE,
  dayStartMinute: 0,
  plannedActivities: [GYM_MWF, FOOTBALL],
};
const withActivities = (...plannedActivities: PlannedActivity[]): VoiceWeek => ({
  ...WEEK,
  plannedActivities,
});

const line = (
  over: Partial<VoiceWeekChange> & Pick<VoiceWeekChange, 'action'>,
): VoiceWeekChange => ({
  activityLabel: null,
  activityKind: null,
  weekday: null,
  toWeekday: null,
  startMinute: null,
  endMinute: null,
  workPattern: null,
  sessionsPerWeek: null,
  minutesAssumed: false,
  ...over,
});
const gym = { activityKind: 'strength' as const };
const football = { activityKind: 'sport' as const, activityLabel: 'Fútbol' };
const padel = { activityKind: 'sport' as const, activityLabel: 'Pádel' };

describe('voiceWeekChanges: the lines of a week edited by hand (spec 021 AC10, D27)', () => {
  it('has no line when nothing changed', () => {
    expect(voiceWeekChanges(WEEK, WEEK)).toEqual([]);
  });

  it('names the work hours of a day, a day off and when the day starts', () => {
    const after: VoiceWeek = {
      ...WEEK,
      workBlocks: OFFICE.filter((b) => b.weekday !== 5).map((b) =>
        b.weekday === 1 ? { ...b, endMinute: 900 } : b,
      ),
      dayStartMinute: 240,
    };
    expect(voiceWeekChanges(WEEK, after)).toEqual([
      line({ action: 'set_work_hours', weekday: 1, startMinute: 540, endMinute: 900 }),
      line({ action: 'remove_work_day', weekday: 5 }),
      line({ action: 'set_day_start', startMinute: 240 }),
    ]);
  });

  it('says the hours once when every work day has the same new ones, and the kind of hours', () => {
    const later: VoiceWeek = {
      ...WEEK,
      workBlocks: OFFICE.map((b) => ({ ...b, startMinute: 600, endMinute: 1080 })),
    };
    expect(voiceWeekChanges(WEEK, later)).toEqual([
      line({ action: 'set_work_hours', startMinute: 600, endMinute: 1080 }),
    ]);
    expect(voiceWeekChanges(WEEK, { ...WEEK, workPattern: 'shifts', workBlocks: [] })).toEqual([
      line({ action: 'set_work_pattern', workPattern: 'shifts' }),
    ]);
  });

  it('names a day moved, one time for every training day, and a match taken back', () => {
    const moved = applyDaysToActivity(
      GYM_MWF,
      GYM_MWF.days.map((d) => (d.weekday === 1 ? { ...d, weekday: 2 } : d)),
    );
    const noMatch = setMatchDay(FOOTBALL, 7, { isMatch: false, startMinute: null });
    expect(
      voiceWeekChanges(WEEK, withActivities(setActivityStartMinute(moved, 1140), noMatch)),
    ).toEqual([
      line({ action: 'move_activity_day', ...gym, weekday: 1, toWeekday: 2 }),
      line({ action: 'set_activity_time', ...gym, startMinute: 1140 }),
      line({ action: 'unset_match_day', ...football, weekday: 7 }),
      line({ action: 'set_activity_time', ...football, weekday: 7, startMinute: 1200 }),
    ]);
  });

  it('names a match day with its time, and a time cleared', () => {
    const match = setMatchDay(FOOTBALL, 4, { isMatch: true, startMinute: 1230 });
    expect(voiceWeekChanges(WEEK, withActivities(GYM_MWF, match))).toEqual([
      line({ action: 'set_match_day', ...football, weekday: 4, startMinute: 1230 }),
      line({ action: 'set_activity_time', ...football, weekday: 4, startMinute: 1230 }),
    ]);
    const cleared = setActivityStartMinute(FOOTBALL, null);
    expect(voiceWeekChanges(WEEK, withActivities(GYM_MWF, cleared))).toEqual([
      line({ action: 'clear_activity_time', ...football }),
    ]);
  });

  it('names each day added and removed when more than one changed', () => {
    const days = applyDaysToActivity(GYM_MWF, [
      { weekday: 2, startMinute: 1110, isMatch: false },
      { weekday: 5, startMinute: 1110, isMatch: false },
    ]);
    expect(voiceWeekChanges(WEEK, withActivities(days, FOOTBALL))).toEqual([
      line({ action: 'remove_activity_day', ...gym, weekday: 1 }),
      line({ action: 'remove_activity_day', ...gym, weekday: 3 }),
      line({ action: 'add_activity_day', ...gym, weekday: 2, startMinute: 1110 }),
    ]);
  });

  it('names an activity added with its days, «estimada» as the command said, and one removed', () => {
    const added = applyDaysToActivity<PlannedActivity>(
      {
        kind: 'sport',
        label: 'Pádel',
        sessionsPerWeek: 1,
        minutesPerSession: 60,
        intensity: 'moderate',
        days: [],
      },
      [
        { weekday: 2, startMinute: 1200, isMatch: false },
        { weekday: 6, startMinute: 1020, isMatch: true },
      ],
    );
    const said = [
      line({
        action: 'add_activity',
        ...padel,
        weekday: 2,
        startMinute: 1200,
        minutesAssumed: true,
      }),
    ];
    expect(voiceWeekChanges(WEEK, withActivities(GYM_MWF, added), said)).toEqual([
      line({
        action: 'add_activity',
        ...padel,
        weekday: 2,
        startMinute: 1200,
        minutesAssumed: true,
      }),
      line({ action: 'add_activity_day', ...padel, weekday: 6, startMinute: 1020 }),
      line({ action: 'set_match_day', ...padel, weekday: 6, startMinute: 1020 }),
      line({ action: 'remove_activity', ...football }),
    ]);
  });

  it('names the times a week of an activity without days', () => {
    const swim: PlannedActivity = {
      kind: 'cardio',
      label: 'Natación',
      sessionsPerWeek: 2,
      minutesPerSession: 45,
      intensity: 'moderate',
      days: [],
    };
    expect(
      voiceWeekChanges(withActivities(swim), withActivities({ ...swim, sessionsPerWeek: 3 })),
    ).toEqual([
      line({
        action: 'set_sessions',
        activityKind: 'cardio',
        activityLabel: 'Natación',
        sessionsPerWeek: 3,
      }),
    ]);
  });
});

type WeekOp = Extract<VoiceOperation, { kind: 'edit_week' }>;
const TARGETS: Targets = {
  kcal: 2400,
  proteinG: 150,
  carbsG: 280,
  fatG: 75,
  fiberG: 30,
  formulaVersion: 'targets-v4',
  clampedReason: null,
};

describe('voiceWeekFromEditor: "Mi semana" opened from the summary (AC10, D25, D27)', () => {
  const after = withActivities(setActivityStartMinute(GYM_MWF, 1140), FOOTBALL);
  const op: WeekOp = {
    kind: 'edit_week',
    mention: 'el gimnasio a las 19',
    before: WEEK,
    after,
    changes: [line({ action: 'set_activity_time', ...gym, startMinute: 1140 })],
    targetsChange: false,
    targets: { before: TARGETS, after: TARGETS },
  };

  it('takes the week of the editor, its lines computed again and no target numbers (D25)', () => {
    const edited = withActivities(toggleActivityDay(after.plannedActivities[0]!, 5), FOOTBALL);
    expect(voiceWeekFromEditor(op, edited, TODAY)).toEqual({
      ok: true,
      value: {
        ...op,
        after: edited,
        changes: [
          line({ action: 'remove_activity_day', ...gym, weekday: 5 }),
          line({ action: 'set_activity_time', ...gym, startMinute: 1140 }),
        ],
        targetsChange: true,
        targets: null,
      },
    });
  });

  it('keeps the line as it was when the editor left the week as the command did', () => {
    expect(voiceWeekFromEditor(op, after, TODAY)).toEqual({ ok: true, value: op });
  });

  it('refuses a week that breaks the rules of "Mi semana", or the one saved', () => {
    const sameHours = { ...after, workBlocks: [{ weekday: 1, startMinute: 540, endMinute: 540 }] };
    expect(voiceWeekFromEditor(op, sameHours, TODAY)).toEqual({ ok: false, reason: 'rules' });
    expect(voiceWeekFromEditor(op, WEEK, TODAY)).toEqual({
      ok: false,
      reason: 'nothing_to_change',
    });
  });
});
