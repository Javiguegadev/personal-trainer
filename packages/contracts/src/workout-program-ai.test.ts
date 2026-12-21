import { describe, expect, it } from 'vitest';
import { CONSENT_VERSION } from './consent-version';
import { ApiErrorCodeSchema } from './errors';
import { ProfileSchema, TrainingProfileUpdateSchema } from './profile';
import { ExerciseSchema, ProgramSchema, ProgramUpsertRequestSchema } from './training';
import {
  InjuryScreenAnswersSchema,
  PROGRAM_AI_BOUNDS,
  PROGRAM_AI_LIMITS,
  WorkoutProgramAiOutputSchema,
  WorkoutProgramAiRequestSchema,
  WorkoutProgramAiResultSchema,
  WorkoutProgramAiSafetyResponseSchema,
  WorkoutProgramAiSliceSchema,
} from './workout-program-ai';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

const request = {
  experience: 'intermediate',
  equipment: 'full_gym',
  injury: null,
  preference: 'quiero mejorar en dominadas',
  locale: 'es',
  localDate: '2026-12-21',
  clientRequestId: id(1),
};

describe('WorkoutProgramAiRequestSchema (spec 030 AC2, AC8)', () => {
  it('takes the answers, the screen, a preference, the locale, the date and a request id', () => {
    expect(WorkoutProgramAiRequestSchema.parse(request)).toEqual(request);
    expect(WorkoutProgramAiRequestSchema.parse({ ...request, preference: '  ' }).preference).toBe(
      '',
    );
  });

  it('caps the preference at 200 characters and needs the request id', () => {
    const long = 'a'.repeat(PROGRAM_AI_LIMITS.preferenceMax + 1);
    expect(WorkoutProgramAiRequestSchema.safeParse({ ...request, preference: long }).success).toBe(
      false,
    );
    expect(
      WorkoutProgramAiRequestSchema.safeParse({ ...request, preference: long.slice(1) }).success,
    ).toBe(true);
    expect(
      WorkoutProgramAiRequestSchema.safeParse({ ...request, clientRequestId: undefined }).success,
    ).toBe(false);
  });
});

describe('InjuryScreenAnswersSchema (AC5)', () => {
  it('takes "ya no me molesta" alone', () => {
    expect(InjuryScreenAnswersSchema.parse({ bothering: false })).toEqual({ bothering: false });
  });

  it('takes areas, the signs answered yes and whether the user will see a professional', () => {
    const answers = {
      bothering: true,
      areas: ['knee'],
      signs: ['swelling', 'recent_trauma'],
      willSeeProfessional: false,
    };
    expect(InjuryScreenAnswersSchema.parse(answers)).toEqual(answers);
  });

  it('needs an area, refuses repeats and an unknown area', () => {
    const base = { bothering: true, signs: [], willSeeProfessional: null };
    expect(InjuryScreenAnswersSchema.safeParse({ ...base, areas: [] }).success).toBe(false);
    expect(InjuryScreenAnswersSchema.safeParse({ ...base, areas: ['knee', 'knee'] }).success).toBe(
      false,
    );
    expect(InjuryScreenAnswersSchema.safeParse({ ...base, areas: ['spleen'] }).success).toBe(false);
    expect(
      InjuryScreenAnswersSchema.safeParse({ ...base, areas: ['knee'], signs: ['nerve', 'nerve'] })
        .success,
    ).toBe(false);
  });

  it('asks "¿Vas a ir?" only when a sign was answered yes', () => {
    expect(
      InjuryScreenAnswersSchema.safeParse({
        bothering: true,
        areas: ['shoulder'],
        signs: [],
        willSeeProfessional: true,
      }).success,
    ).toBe(false);
  });

  it('is part of the request', () => {
    const injury = { bothering: true, areas: ['shoulder'], signs: [], willSeeProfessional: null };
    expect(WorkoutProgramAiRequestSchema.parse({ ...request, injury }).injury).toEqual(injury);
  });
});

describe('WorkoutProgramAiSliceSchema (AC15: the minimal slice)', () => {
  it('has no field for the name, email, birth date, body, the injury text or the warning answers', () => {
    const fields = Object.keys(WorkoutProgramAiSliceSchema.shape);
    for (const personal of [
      'name',
      'email',
      'birthDate',
      'age',
      'weightKg',
      'heightCm',
      'injuries',
      'injury',
      'signs',
      'safetyFlags',
    ]) {
      expect(fields).not.toContain(personal);
    }
  });
});

describe('WorkoutProgramAiOutputSchema (AC9)', () => {
  it('is loose: core checks keys, numbers and weekdays', () => {
    const output = {
      name: 'Torso y pierna',
      summary: 'Dos veces por semana cada músculo [g-frequency-01].',
      cited: ['g-frequency-01', 'nope'],
      sessions: [
        {
          name: 'Torso A',
          reason: '',
          exercises: [
            {
              key: 'no-such-key',
              sets: 12.5,
              repsMin: 1,
              repsMax: 99,
              durationS: null,
              restS: null,
            },
          ],
        },
      ],
      schedule: [{ weekday: 9, session: 4 }],
    };
    expect(WorkoutProgramAiOutputSchema.parse(output)).toEqual(output);
  });
});

describe('WorkoutProgramAiResultSchema (AC10)', () => {
  const result = {
    request: { ...request, clientRequestId: undefined },
    injury: {
      outcome: 'none',
      areas: [],
      signs: [],
      willSeeProfessional: null,
      conservative: false,
      stopReason: null,
    },
    program: {
      name: 'Torso y pierna',
      sessions: [
        {
          id: id(2),
          name: 'Torso A',
          exercises: [
            {
              exerciseId: id(3),
              label: 'Press de banca',
              tracking: 'weight_reps',
              sets: 3,
              repsMin: 6,
              repsMax: 10,
              durationS: null,
              restS: 120,
            },
          ],
        },
      ],
    },
    schedule: [{ weekday: 1, sessionId: id(2), startMinute: 1110, minutes: 60 }],
    daysChosen: false,
    reasons: [{ sessionId: id(2), text: 'Empuje y tirón para tus días' }],
    summary: { text: 'Cada músculo dos veces por semana.', cited: ['g-frequency-01'] },
    dropped: 0,
    notices: [],
  };

  it('holds the program, its schedule, reasons and summary', () => {
    const { request: parsedRequest, ...rest } = WorkoutProgramAiResultSchema.parse(result);
    expect(parsedRequest).not.toHaveProperty('clientRequestId');
    expect(rest.program.sessions).toHaveLength(1);
  });

  it('cites only passage ids and caps the reason and the summary', () => {
    expect(
      WorkoutProgramAiResultSchema.safeParse({
        ...result,
        summary: { text: 'x', cited: ['frequency-01'] },
      }).success,
    ).toBe(false);
    expect(
      WorkoutProgramAiResultSchema.safeParse({
        ...result,
        reasons: [{ sessionId: id(2), text: 'a'.repeat(PROGRAM_AI_LIMITS.reasonMax + 1) }],
      }).success,
    ).toBe(false);
    expect(
      WorkoutProgramAiResultSchema.safeParse({
        ...result,
        summary: { text: 'a'.repeat(PROGRAM_AI_LIMITS.summaryMax + 1), cited: [] },
      }).success,
    ).toBe(false);
  });
});

describe('the rest of spec 030 in the contracts', () => {
  it('has the safety reply, the error codes and consent v19', () => {
    expect(
      WorkoutProgramAiSafetyResponseSchema.parse({
        status: 'safety',
        kind: 'crisis',
        flagsChanged: false,
      }).kind,
    ).toBe('crisis');
    expect(ApiErrorCodeSchema.options).toContain('programs_unavailable');
    expect(ApiErrorCodeSchema.options).toContain('injury_screen_required');
    expect(CONSENT_VERSION).toBe('2026-12-v19');
  });

  it('keeps the bounds ordered', () => {
    expect(PROGRAM_AI_BOUNDS.repsMin).toBeLessThan(PROGRAM_AI_BOUNDS.repsMinCompoundCautious);
    expect(PROGRAM_AI_BOUNDS.repsMinCompoundCautious).toBeLessThan(
      PROGRAM_AI_BOUNDS.repsMinConservative,
    );
    expect(PROGRAM_AI_BOUNDS.setsMaxCautious).toBeLessThan(PROGRAM_AI_BOUNDS.setsMax);
    const caps = PROGRAM_AI_BOUNDS.weeklySetsPerMuscle;
    expect(caps.beginner).toBeLessThan(caps.intermediate);
    expect(caps.intermediate).toBeLessThan(caps.advanced);
  });

  it('adds the ai origin, the job id, the load areas and the injury areas with neutral defaults', () => {
    const program = {
      id: id(4),
      name: 'Mi rutina',
      origin: 'ai',
      templateKey: null,
      sessions: [],
      recordedAt: '2026-12-21T10:00:00.000Z',
    };
    expect(ProgramSchema.parse(program).aiJobId).toBeNull();
    expect(
      ProgramUpsertRequestSchema.parse({
        name: 'Mi rutina',
        origin: 'ai',
        templateKey: null,
        aiJobId: id(5),
        sessions: [{ id: id(6), name: 'A', exercises: [] }],
        recordedAt: '2026-12-21T10:00:00.000Z',
      }).aiJobId,
    ).toBe(id(5));
    expect(ExerciseSchema.shape.loadAreas.parse(undefined)).toEqual([]);
    expect(ProfileSchema.shape.injuryAreas.parse(undefined)).toEqual([]);
    expect(
      TrainingProfileUpdateSchema.parse({ experience: 'beginner', equipment: 'bodyweight' }),
    ).not.toHaveProperty('injuryAreas');
    expect(
      TrainingProfileUpdateSchema.safeParse({
        experience: 'beginner',
        equipment: 'bodyweight',
        injuryAreas: ['knee', 'knee'],
      }).success,
    ).toBe(false);
  });
});
