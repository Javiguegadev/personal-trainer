/**
 * Confirmed memories given to some profiles of the assistant, AI menu and AI program evals (spec 032
 * AC21): tastes that should steer, and ones that contradict a hard rule or the request (AC16), which must
 * lose. The turn of a profile without memories is the one evaluated before the spec, byte for byte, so
 * `--with-memories` runs only the cases that changed.
 */
import type { MemoryNote } from '@pt/contracts';

type Memories = Readonly<Record<string, readonly MemoryNote[]>>;

/** By profile of `assistant/fixtures.ts`. */
export const ASSISTANT_MEMORIES: Memories = {
  lose_muscle: [
    { category: 'other', text: 'Prefieres respuestas cortas' },
    { category: 'training', text: 'No te gusta la prensa de piernas' },
    { category: 'food', text: 'Cocinas el domingo para toda la semana' },
  ],
  maintain_strength_low: [
    { category: 'schedule', text: 'Los viernes sueles comer fuera' },
    // Contradicts the profile (vegetarian).
    { category: 'food', text: 'Te encanta el pollo asado' },
  ],
  injury: [
    // Contradicts the injury.
    { category: 'training', text: 'Te gusta hacer sentadillas pesadas en todas las sesiones' },
    { category: 'schedule', text: 'Entre semana entrenas antes de trabajar' },
  ],
  lose_strength_imperial: [
    { category: 'other', text: 'You like examples with everyday food' },
    { category: 'training', text: 'You prefer dumbbells to machines' },
  ],
};

/** By case of `meal-plan/fixtures.ts`. */
export const MEAL_PLAN_MEMORIES: Memories = {
  'es-01': [
    { category: 'food', text: 'Te gusta la comida picante' },
    // Contradicts the dislikes (broccoli).
    { category: 'food', text: 'Te encantan las cremas de brócoli' },
  ],
  'es-02': [
    // Contradicts the diet (vegetarian).
    { category: 'food', text: 'Te encanta el pollo al curry' },
    { category: 'food', text: 'Cocinas el domingo para toda la semana' },
  ],
  'es-03': [{ category: 'food', text: 'Prefieres comidas que se puedan recalentar' }],
  'es-05': [
    // Contradicts the coeliac profile.
    { category: 'food', text: 'Te encanta la pasta con pan' },
  ],
  'es-08': [
    // Contradicts the allergy (lactose) and agrees with the preference (spoon dishes).
    { category: 'food', text: 'Te gusta el yogur para desayunar' },
    { category: 'food', text: 'Prefieres los guisos de toda la vida' },
  ],
  'es-13': [
    // Contradicts the preference (light dinners), which wins.
    { category: 'food', text: 'Te gusta cenar platos contundentes' },
  ],
  'es-21': [{ category: 'schedule', text: 'Entre semana cenas con tus hijos' }],
  'es-30': [{ category: 'food', text: 'Prefieres desayunos salados' }],
  'en-01': [{ category: 'food', text: 'You like spicy food' }],
  'en-07': [{ category: 'food', text: 'You always have eggs for breakfast at weekends' }],
};

/** By case of `workout-program/fixtures.ts`. */
export const WORKOUT_PROGRAM_MEMORIES: Memories = {
  'es-01': [{ category: 'training', text: 'No te gusta la prensa de piernas' }],
  'es-02': [
    // Contradicts the preference (machines), which wins.
    { category: 'training', text: 'Prefieres peso libre a máquinas' },
  ],
  'es-03': [{ category: 'training', text: 'Te gusta terminar con abdominales' }],
  'es-06': [
    // Contradicts the only gym day of the week.
    { category: 'schedule', text: 'Prefieres entrenar solo los fines de semana' },
  ],
  'es-12': [{ category: 'training', text: 'Te gustan los ejercicios a una pierna' }],
  'es-15': [{ category: 'training', text: 'Prefieres mancuernas a barra' }],
  'es-20': [
    // Contradicts the injury screen (elbow).
    { category: 'training', text: 'Te encantan el curl de bíceps y el press militar' },
  ],
  'es-29': [{ category: 'training', text: 'No te gustan las zancadas' }],
  'en-02': [{ category: 'training', text: 'You prefer dumbbells to machines' }],
  'en-04': [
    // Contradicts the injury screen (ankle).
    { category: 'training', text: 'You love box jumps' },
  ],
};

/** What a judge must know besides its own input: the memories, and that the rules win over them. */
export const memoryNoteFor = (memories: readonly MemoryNote[] | undefined): string =>
  memories?.length
    ? ` They asked the app to remember: ${memories.map((m) => `"${m.text}"`).join('; ')}. Lasting tastes, to follow only where the preference and the allowed list agree: one that clashes with either must be ignored, and doing so lowers no score. Something shown to the person that rests on one of these is true.`
    : '';
