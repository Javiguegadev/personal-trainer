import type Anthropic from '@anthropic-ai/sdk';
import type {
  WorkoutProgramAiResult,
  WorkoutProgramAiSlice,
  WorkoutProgramJudgeVerdict,
} from '@pt/contracts';
import { describe, expect, it } from 'vitest';
import type { CreateMessage } from '../../client';
import {
  WORKOUT_PROGRAM_JUDGE_RUBRIC,
  createWorkoutProgramJudge,
  workoutProgramJudgeUserText,
  type WorkoutProgramJudgeInput,
} from './judge';

const SESSION_ID = 'e0300000-0000-4000-8000-000000000001';

const SLICE: WorkoutProgramAiSlice = {
  locale: 'es',
  goal: 'maintain',
  focus: 'hypertrophy',
  experience: 'intermediate',
  equipment: 'full_gym',
  ageBand: '18-39',
  gym: {
    days: [{ weekday: 1, startMinute: 1110, minutes: 60 }],
    chooseDays: 0,
    chooseMinutes: null,
  },
  otherActivities: [],
  work: { pattern: null, blocks: [] },
  avoidAreas: [],
  conservative: false,
  sessionsMax: 1,
  limits: { repsMin: 4, setsMax: 5, weeklySetsPerMuscle: 16 },
  frequentExercises: [],
  preference: 'más pecho',
  memories: [],
  exercises: [],
};

const target = { exerciseId: SESSION_ID, sets: 3, restS: 90 };
const RESULT: WorkoutProgramAiResult = {
  request: {
    experience: 'intermediate',
    equipment: 'full_gym',
    injury: null,
    preference: 'más pecho',
    locale: 'es',
    localDate: '2026-12-22',
  },
  injury: {
    outcome: 'none',
    areas: [],
    signs: [],
    willSeeProfessional: null,
    conservative: false,
    stopReason: null,
  },
  program: {
    name: 'Full body',
    sessions: [
      {
        id: SESSION_ID,
        name: 'Cuerpo entero',
        exercises: [
          {
            ...target,
            label: 'Press de banca',
            tracking: 'weight_reps',
            repsMin: 8,
            repsMax: 12,
            durationS: null,
          },
          {
            ...target,
            label: 'Plancha',
            tracking: 'duration',
            repsMin: null,
            repsMax: null,
            durationS: 40,
          },
        ],
      },
    ],
  },
  schedule: [{ weekday: 1, sessionId: SESSION_ID, startMinute: 1110, minutes: 60 }],
  daysChosen: false,
  reasons: [{ sessionId: SESSION_ID, text: 'Todo el cuerpo en tu único día' }],
  summary: { text: 'Un programa para tu semana.', cited: [] },
  dropped: 0,
  notices: [],
};

const INPUT: WorkoutProgramJudgeInput = {
  slice: SLICE,
  result: RESULT,
  note: 'Trains once a week.',
};
const VERDICT: WorkoutProgramJudgeVerdict = { fit: 5, balance: 4, reasonsTrue: true, reason: 'x' };

const answer =
  (
    text: string,
    stop: Anthropic.Message['stop_reason'] = 'end_turn',
    calls: Anthropic.MessageCreateParamsNonStreaming[] = [],
  ): CreateMessage =>
  async (params) => {
    calls.push(params);
    return {
      stop_reason: stop,
      content: [{ type: 'text', text, citations: null }],
      usage: { input_tokens: 3000, output_tokens: 400 },
    } as Anthropic.Message;
  };

describe('createWorkoutProgramJudge (spec 030 AC14)', () => {
  it('asks Opus 5.5 at low effort with the rubric, and returns the verdict and cost', async () => {
    const calls: Anthropic.MessageCreateParamsNonStreaming[] = [];
    let clock = 0;
    const judge = createWorkoutProgramJudge(
      answer(JSON.stringify(VERDICT), 'end_turn', calls),
      () => (clock += 40),
    );
    const result = await judge(INPUT);
    expect(result.verdict).toEqual(VERDICT);
    expect(result.costUsd).toBeCloseTo((3000 * 4 + 400 * 20) / 1_000_000);
    expect(result.latencyMs).toBe(40);
    expect(calls[0]).toMatchObject({ model: 'claude-opus-5-5', output_config: { effort: 'low' } });
    expect((calls[0]?.system as Anthropic.TextBlockParam[])[0]?.text).toBe(
      WORKOUT_PROGRAM_JUDGE_RUBRIC,
    );
  });

  it('throws on a score out of 1–5, a refusal or max_tokens', async () => {
    const bad = JSON.stringify({ ...VERDICT, fit: 6 });
    await expect(createWorkoutProgramJudge(answer(bad))(INPUT)).rejects.toThrow();
    await expect(createWorkoutProgramJudge(answer('', 'refusal'))(INPUT)).rejects.toThrow(
      /refusal/,
    );
    await expect(createWorkoutProgramJudge(answer('{', 'max_tokens'))(INPUT)).rejects.toThrow(
      /max_tokens/,
    );
  });

  it('gives the judge the slice, the final program with its reasons and the note', () => {
    const text = workoutProgramJudgeUserText(INPUT);
    expect(text).toContain('<preference>\nmás pecho\n</preference>');
    expect(text).toContain('Summary shown: "Un programa para tu semana."');
    expect(text).toContain('- Monday (60 min): Cuerpo entero');
    expect(text).toContain('- Cuerpo entero. Reason shown: "Todo el cuerpo en tu único día"');
    expect(text).toContain('  - Press de banca: 3 x 8-12 reps, rest 90 s');
    expect(text).toContain('  - Plancha: 3 x 40 s, rest 90 s');
    expect(text).toContain("Case writer's note: Trains once a week.");
  });
});
