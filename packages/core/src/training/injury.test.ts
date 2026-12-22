import type { Exercise, InjuryScreenAnswers } from '@pt/contracts';
import { describe, expect, it } from 'vitest';
import {
  allowedExercises,
  areasAfterProfileSave,
  injuryScreen,
  injuryScreenRequired,
} from './injury';

const sore = (over: Partial<Extract<InjuryScreenAnswers, { bothering: true }>> = {}) =>
  ({
    bothering: true,
    areas: ['knee'],
    signs: [],
    willSeeProfessional: null,
    ...over,
  }) as InjuryScreenAnswers;

describe('areasAfterProfileSave (spec 033 D12)', () => {
  const stored = { injuries: 'Rodilla', injuryAreas: ['knee' as const] };

  it('keeps the areas while the injury text is the same', () => {
    expect(areasAfterProfileSave(stored, ' Rodilla ')).toEqual(['knee']);
  });

  it('forgets them when the text changes or goes, and has none without a profile', () => {
    expect(areasAfterProfileSave(stored, 'Hombro')).toEqual([]);
    expect(areasAfterProfileSave(stored, null)).toEqual([]);
    expect(areasAfterProfileSave(null, 'Rodilla')).toEqual([]);
  });
});

describe('injuryScreen (spec 030 AC6)', () => {
  it('is none without the injury flag, whatever the answers', () => {
    expect(injuryScreen({ flags: [], answers: sore() })).toMatchObject({
      outcome: 'none',
      areas: [],
      conservative: false,
    });
  });

  it('is none when the injury no longer bothers ("Ya no me molesta")', () => {
    expect(injuryScreen({ flags: ['injury'], answers: { bothering: false } }).outcome).toBe('none');
  });

  it('is clear without a warning sign, with the areas in the catalog order', () => {
    expect(
      injuryScreen({ flags: ['injury'], answers: sore({ areas: ['knee', 'shoulder'] }) }),
    ).toEqual({
      outcome: 'clear',
      areas: ['shoulder', 'knee'],
      signs: [],
      willSeeProfessional: null,
      conservative: false,
      stopReason: null,
    });
  });

  it('asks for a professional and turns conservative with any sign, whatever the answer', () => {
    for (const willSeeProfessional of [true, false]) {
      expect(
        injuryScreen({
          flags: ['injury'],
          answers: sore({ signs: ['swelling', 'recent_trauma'], willSeeProfessional }),
        }),
      ).toEqual({
        outcome: 'see_professional',
        areas: ['knee'],
        signs: ['swelling', 'recent_trauma'],
        willSeeProfessional,
        conservative: true,
        stopReason: null,
      });
    }
  });

  it('stops on nerve signs in the neck or the lower back, not elsewhere', () => {
    for (const area of ['neck', 'lower_back'] as const) {
      expect(
        injuryScreen({ flags: ['injury'], answers: sore({ areas: [area], signs: ['nerve'] }) }),
      ).toMatchObject({ outcome: 'stop', stopReason: 'nerve_spine', conservative: false });
    }
    expect(
      injuryScreen({
        flags: ['injury'],
        answers: sore({ areas: ['wrist_hand'], signs: ['nerve'], willSeeProfessional: false }),
      }).outcome,
    ).toBe('see_professional');
  });

  it('stops when the areas leave fewer than 12 allowed exercises', () => {
    const result = injuryScreen({
      flags: ['injury'],
      answers: sore({ areas: ['shoulder', 'elbow', 'wrist_hand', 'knee', 'hip', 'lower_back'] }),
      allowedCount: () => 11,
    });
    expect(result).toMatchObject({ outcome: 'stop', stopReason: 'too_few_exercises' });
    expect(
      injuryScreen({ flags: ['injury'], answers: sore(), allowedCount: () => 12 }).outcome,
    ).toBe('clear');
  });
});

describe('injuryScreenRequired (AC6: 400 injury_screen_required)', () => {
  it('needs the screen when the profile declares an injury', () => {
    expect(injuryScreenRequired(['injury'], null)).toBe(true);
    expect(injuryScreenRequired([], null)).toBe(false);
    expect(injuryScreenRequired(['injury'], { bothering: false })).toBe(false);
    expect(injuryScreenRequired(['injury'], sore())).toBe(false);
  });

  it('needs "¿Vas a ir?" after a sign, except when the program stops anyway', () => {
    expect(injuryScreenRequired(['injury'], sore({ signs: ['swelling'] }))).toBe(true);
    expect(
      injuryScreenRequired(['injury'], sore({ signs: ['swelling'], willSeeProfessional: false })),
    ).toBe(false);
    expect(
      injuryScreenRequired(['injury'], sore({ areas: ['lower_back'], signs: ['nerve'] })),
    ).toBe(false);
  });
});

const exercise = (key: string, over: Partial<Exercise> = {}): Exercise => ({
  id: `00000000-0000-4000-8000-${String(key.length).padStart(12, '0')}`,
  key,
  origin: 'catalog',
  nameEs: key,
  nameEn: key,
  synonymsEs: [],
  synonymsEn: [],
  tracking: 'weight_reps',
  category: 'strength',
  primaryMuscles: ['chest'],
  secondaryMuscles: [],
  equipment: ['barbell'],
  loadAreas: [],
  popularity: 5,
  source: 'free-exercise-db',
  ...over,
});

describe('allowedExercises (spec 030: equipment and painful areas)', () => {
  const catalog = [
    exercise('press-banca', { loadAreas: ['shoulder', 'elbow', 'wrist_hand'] }),
    exercise('sentadilla', { loadAreas: ['knee', 'hip', 'lower_back'] }),
    exercise('press-banca-mancuernas', { equipment: ['dumbbell'], loadAreas: ['shoulder'] }),
    exercise('sentadilla-goblet', { equipment: ['kettlebell'], loadAreas: ['knee'] }),
    exercise('flexiones', {
      tracking: 'reps',
      equipment: ['bodyweight'],
      loadAreas: ['wrist_hand'],
    }),
    exercise('remo-invertido', { tracking: 'reps', equipment: [] }),
    exercise('fondos-pecho', { tracking: 'reps', equipment: ['other'] }),
    exercise('prensa', { equipment: ['machine'], loadAreas: ['knee'] }),
    exercise('cinta-correr', {
      category: 'cardio',
      tracking: 'distance_duration',
      equipment: ['machine'],
    }),
    exercise('comba', { category: 'cardio', tracking: 'duration', equipment: ['other'] }),
    exercise('mi-ejercicio', { key: null, origin: 'user', equipment: [] }),
  ];
  const keys = (list: Exercise[]) => list.map((e) => e.key);

  it('keeps what the equipment allows; no equipment counts as bodyweight', () => {
    expect(keys(allowedExercises(catalog, 'bodyweight', []))).toEqual([
      'flexiones',
      'remo-invertido',
    ]);
    expect(keys(allowedExercises(catalog, 'home_dumbbells', []))).toEqual([
      'press-banca-mancuernas',
      'sentadilla-goblet',
      'flexiones',
      'remo-invertido',
    ]);
    expect(keys(allowedExercises(catalog, 'full_gym', []))).toEqual([
      'press-banca',
      'sentadilla',
      'press-banca-mancuernas',
      'sentadilla-goblet',
      'flexiones',
      'remo-invertido',
      'fondos-pecho',
      'prensa',
    ]);
  });

  it('leaves out cardio, distance exercises and custom exercises', () => {
    const list = keys(allowedExercises(catalog, 'full_gym', []));
    expect(list).not.toContain('cinta-correr');
    expect(list).not.toContain('comba');
    expect(list).not.toContain(null);
  });

  it('leaves out every exercise that loads a painful area (AC7)', () => {
    expect(keys(allowedExercises(catalog, 'full_gym', ['knee']))).toEqual([
      'press-banca',
      'press-banca-mancuernas',
      'flexiones',
      'remo-invertido',
      'fondos-pecho',
    ]);
    expect(keys(allowedExercises(catalog, 'bodyweight', ['wrist_hand']))).toEqual([
      'remo-invertido',
    ]);
  });
});
