import type {
  ActivityType,
  Exercise,
  Food,
  MealItem,
  MealType,
  VoiceReading,
  VoiceReadingFood,
  VoiceReadingOperation,
  VoiceScreenKey,
  Workout,
} from '@pt/contracts';
import type { VoiceRefs } from '@pt/core';
import { mockTextReading } from './drafts';
import { mockWorkoutReading } from './workout-drafts';

/**
 * The mock's stand-in for the voice command model (spec 021): no AI, simple rules over the command,
 * and the same `validateVoiceOperations` of `@pt/core` as the API. Enough for the E2E journeys and for
 * trying the sheet without spending money:
 *
 * - Deleting the account, the export or the consent open Privacidad; signing out or the email,
 *   Ajustes; "las cifras", the numbers setting; "abre mi semana", "ve a la rutina" and the like their
 *   screen; "peso 70" Progreso. A sensitive request inside a longer command opens only its screen.
 * - A "?" (or "¿", "cuánto", "por qué", "how", "what") is a question for the assistant.
 * - "he desayunado / comido / cenado / merendado …", "mañana ceno …", "I had … for dinner" log or plan
 *   a meal, read as the meal sentence mock does ("dos huevos", "200 g de arroz").
 * - "borra / quita el … (de hoy / de ayer / de la cena)" and "cambia el … a 200 g" find the items of the
 *   last 7 days whose name holds the words: several give "¿Cuál?", none "item_not_found". "la
 *   carrera" and "el fútbol" are the logged activities.
 * - "he corrido 30 minutos", "he jugado al pádel una hora" log an activity; "los martes juego al
 *   pádel a las 20" adds it to the week. "me duele …" marks pain.
 * - "(hoy / ayer) he hecho sentadilla 3x10 con 60 y plancha 3x45 s" logs a gym workout, its exercises
 *   read as the workout sentence mock reads them.
 * - "añade sentadilla a la rutina A (con 3 series de 10)" adds the exercise to that routine session.
 * - Clauses are split at ";", "y luego", "y después" and "and then".
 * - "[503]" in the command: the model fails (503 `ai_unavailable`, counted as the API counts it).
 * - Anything else: "No te he entendido" (`too_vague` when it says "apunta" or "log", else
 *   `not_a_command`).
 */

export const MOCK_VOICE_FAILURE = '[503]';

export interface MockVoiceSources {
  /** The mock's food search: the best food for the words, or null. */
  findFood: (query: string) => Food | null;
  /** The food of a logged item, for a new portion. */
  foodOf: (foodId: string) => Food | null;
  /** The mock's exercise search (catalog and own exercises): the best one for the words, or null. */
  findExercise: (query: string) => Exercise | null;
  /** The food log and the workouts of the last 7 days. */
  mealItems: readonly MealItem[];
  workouts: readonly Workout[];
  today: string;
}

const norm = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[.,!¡]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const SENSITIVE: [RegExp, VoiceScreenKey][] = [
  [
    /(borra|borrar|elimina|eliminar) (mi |la )?cuenta|delete my account|exporta|export my data|consentimiento|consent/,
    'privacy',
  ],
  [/cerrar sesion|cierra (la )?sesion|sign out|log out|correo|email/, 'settings'],
  [/las cifras|the numbers/, 'numbers'],
];

const SCREENS: [RegExp, VoiceScreenKey][] = [
  [/mi semana|my week/, 'my_week'],
  [/rutina|routine/, 'routine'],
  [/resumen semanal|weekly review/, 'weekly_review'],
  [/progreso|progress/, 'progress'],
  [/perfil|profile/, 'profile'],
  [/ajustes|settings/, 'settings'],
  [/asistente|assistant/, 'assistant'],
  [/comida|food/, 'food'],
  [/entreno|training/, 'training'],
  [/hoy|today/, 'today'],
];

const QUESTION = /\?|^(cuanto|cuanta|cuantas|cuantos|que|por que|como|how|what|why|which)\b/;

const MEALS: [RegExp, MealType][] = [
  [/desayun|breakfast/, 'breakfast'],
  [/merend|merienda|snack/, 'afternoon_snack'],
  [/cenado|cene|ceno|cena|dinner/, 'dinner'],
  [/comido|comi|como|comida|lunch/, 'lunch'],
];

const ACTIVITIES: [RegExp, ActivityType][] = [
  [/padel/, 'padel'],
  [/futbol|football|soccer/, 'football'],
  [/corrido|corri|correr|carrera|\bran\b|run/, 'running'],
  [/bici|cycling|bike/, 'cycling'],
  [/nadado|nade|natacion|swim/, 'swimming'],
];

const WEEKDAYS: Record<string, number> = {
  lunes: 1,
  martes: 2,
  miercoles: 3,
  jueves: 4,
  viernes: 5,
  sabado: 6,
  domingo: 7,
  monday: 1,
  tuesday: 2,
  wednesday: 3,
  thursday: 4,
  friday: 5,
  saturday: 6,
  sunday: 7,
};

const STOP_WORDS = new Set([
  'el',
  'la',
  'los',
  'las',
  'de',
  'del',
  'mi',
  'un',
  'una',
  'hoy',
  'ayer',
  'the',
  'my',
  'of',
  'today',
  'yesterday',
  'desayuno',
  'comida',
  'cena',
  'merienda',
]);

function dayOffsetOf(text: string): number | null {
  if (/anteayer/.test(text)) return -2;
  if (/\bayer\b|yesterday/.test(text)) return -1;
  if (/manana|tomorrow/.test(text)) return 1;
  return null;
}

function minutesOf(text: string): number | null {
  if (/hora y media|an hour and a half/.test(text)) return 90;
  if (/una hora|an hour|one hour/.test(text)) return 60;
  const minutes = /(\d+)\s*(?:min|minutos|minutes)\b/.exec(text);
  return minutes ? Number(minutes[1]) : null;
}

const mealOf = (text: string): MealType | null =>
  MEALS.find(([pattern]) => pattern.test(text))?.[1] ?? null;

const activityOf = (text: string): ActivityType | null =>
  ACTIVITIES.find(([pattern]) => pattern.test(text))?.[1] ?? null;

/** The refs of one command, numbered as the API's tools number them. */
class Refs {
  foods = new Map<string, Food>();
  mealItems = new Map<string, MealItem>();
  workouts = new Map<string, Workout>();
  itemFoods = new Map<string, Food>();
  exercises = new Map<string, Exercise>();

  exercise(exercise: Exercise): string {
    const known = [...this.exercises].find(([, e]) => e.id === exercise.id);
    if (known) return known[0];
    const ref = `e${this.exercises.size + 1}`;
    this.exercises.set(ref, exercise);
    return ref;
  }

  food(food: Food): string {
    const known = [...this.foods].find(([, f]) => f.id === food.id);
    if (known) return known[0];
    const ref = `f${this.foods.size + 1}`;
    this.foods.set(ref, food);
    return ref;
  }

  mealItem(item: MealItem, food: Food | null): string {
    const known = [...this.mealItems].find(([, i]) => i.id === item.id);
    if (known) return known[0];
    const ref = `m${this.mealItems.size + 1}`;
    this.mealItems.set(ref, item);
    if (food) this.itemFoods.set(food.id, food);
    return ref;
  }

  workout(workout: Workout): string {
    const known = [...this.workouts].find(([, w]) => w.id === workout.id);
    if (known) return known[0];
    const ref = `w${this.workouts.size + 1}`;
    this.workouts.set(ref, workout);
    return ref;
  }

  done(): VoiceRefs {
    return {
      foods: this.foods,
      exercises: this.exercises,
      mealItems: this.mealItems,
      workouts: this.workouts,
      plannedMeals: new Map(),
      plannedWorkouts: new Map(),
      itemFoods: this.itemFoods,
    };
  }
}

function foodsOf(text: string, sources: MockVoiceSources, refs: Refs): VoiceReadingFood[] {
  const found = new Map<string, Food>();
  const reading = mockTextReading(text, (query) => {
    const food = sources.findFood(query);
    if (food) found.set(food.id, food);
    return food;
  });
  return reading.items.map((item) => {
    const food = item.foodId ? found.get(item.foodId) : undefined;
    const foodRef = food ? refs.food(food) : null;
    const servingIndex = food ? food.servings.findIndex((s) => s.id === item.servingId) : -1;
    return {
      mention: item.mention,
      foodRef,
      servingRef: foodRef && servingIndex >= 0 ? `${foodRef}s${servingIndex + 1}` : null,
      servings: item.servings,
      grams: item.grams,
      quantityAssumed: item.quantityAssumed,
    };
  });
}

/** The items of the last days the words name, for a change or a delete. */
function targetsOf(words: string, sources: MockVoiceSources, refs: Refs) {
  const offset = dayOffsetOf(words);
  const day =
    offset === null
      ? null
      : new Date(Date.parse(`${sources.today}T00:00:00Z`) + offset * 86_400_000)
          .toISOString()
          .slice(0, 10);
  const meal = /desayuno|comida|cena|merienda|breakfast|lunch|dinner/.test(words)
    ? mealOf(words)
    : null;
  const activity = activityOf(words);
  if (activity) {
    const workouts = sources.workouts.filter(
      (w) => w.activity === activity && (day === null || w.localDate === day),
    );
    return { kind: 'workout' as const, refs: workouts.map((w) => refs.workout(w)) };
  }
  const keys = words.split(' ').filter((w) => w.length >= 3 && !STOP_WORDS.has(w));
  const items = sources.mealItems.filter(
    (i) =>
      (day === null || i.localDate === day) &&
      (meal === null || i.mealType === meal) &&
      keys.length > 0 &&
      keys.some((k) => norm(i.label).includes(k)),
  );
  return {
    kind: 'meal' as const,
    refs: items.map((i) => refs.mealItem(i, i.foodId ? sources.foodOf(i.foodId) : null)),
  };
}

function clauseOf(
  clause: string,
  sources: MockVoiceSources,
  refs: Refs,
): VoiceReadingOperation | null {
  const remove = /^(?:borra|quita|elimina|delete|remove)\s+(.+)$/.exec(clause);
  if (remove?.[1]) {
    const target = targetsOf(remove[1], sources, refs);
    return target.kind === 'workout'
      ? { op: 'delete_workout', mention: clause, itemRefs: target.refs }
      : { op: 'delete_meal_item', mention: clause, itemRefs: target.refs };
  }

  const change = /^(?:cambia|pon|change)\s+(.+?)\s+(?:a|to)\s+(\d+)\s*(?:g|gramos|ml)\b/.exec(
    clause,
  );
  if (change?.[1] && change[2]) {
    const target = targetsOf(change[1], sources, refs);
    if (target.kind === 'meal') {
      return {
        op: 'edit_meal_item',
        mention: clause,
        itemRefs: target.refs,
        dayOffset: null,
        mealType: null,
        servingRef: null,
        servings: null,
        grams: Number(change[2]),
      };
    }
  }

  // "receta de batido para 2 raciones: leche y un platano" (AC8).
  const recipe =
    /^(?:receta de|crea la receta|recipe for)\s+(.+?)(?:\s+(?:para|for)\s+(\d+)\s+(?:raciones|servings))?\s*:\s*(.+)$/.exec(
      clause,
    );
  if (recipe?.[1] && recipe[3]) {
    return {
      op: 'create_recipe',
      mention: clause,
      name: recipe[1].charAt(0).toUpperCase() + recipe[1].slice(1),
      isDrink: null,
      servings: recipe[2] ? Number(recipe[2]) : null,
      totalQuantity: null,
      ingredients: foodsOf(recipe[3], sources, refs),
    };
  }

  // "añade sentadilla a la rutina A con 3 series de 10": the routine's sessions are r1, r2… (AC10).
  const toRoutine =
    /^(?:anade|add)\s+(.+?)\s+(?:a la rutina|to routine)\s+([a-z])\b(?:\s+(?:con|with)\s+(\d+)\s+(?:series de|sets of)\s+(\d+))?/.exec(
      clause,
    );
  if (toRoutine?.[1] && toRoutine[2]) {
    const exercise = sources.findExercise(toRoutine[1]);
    const reps = toRoutine[4] ? Number(toRoutine[4]) : null;
    return {
      op: 'edit_routine',
      mention: clause,
      actions: [
        {
          action: 'add_exercise',
          sessionRef: `r${toRoutine[2].charCodeAt(0) - 'a'.charCodeAt(0) + 1}`,
          exerciseRef: exercise ? refs.exercise(exercise) : null,
          name: null,
          sets: toRoutine[3] ? Number(toRoutine[3]) : null,
          repsMin: reps,
          repsMax: reps,
          durationS: null,
        },
      ],
    };
  }

  // "el pádel de ayer fue de 90 minutos": a logged activity's minutes (AC9).
  const lasted = /^(.+?)\s+(?:fue de|duro|was|lasted)\s+(\d+)\s*(?:minutos|min|minutes)\b/.exec(
    clause,
  );
  if (lasted?.[1] && lasted[2]) {
    const target = targetsOf(lasted[1], sources, refs);
    if (target.kind === 'workout') {
      return {
        op: 'edit_workout',
        mention: clause,
        itemRefs: target.refs,
        dayOffset: null,
        minutes: Number(lasted[2]),
        sessionRpe: null,
      };
    }
  }

  const week =
    /(?:los|on)\s+([a-z]+)\s+(?:juego|hago|i play|play)\s+(?:al\s+|a\s+)?([a-z]+)(?:.*?(?:a las|at)\s+(\d{1,2}))?/.exec(
      clause,
    );
  const weekday = week?.[1]
    ? (WEEKDAYS[week[1]] ?? WEEKDAYS[week[1].replace(/s$/, '')])
    : undefined;
  const weekActivity = week?.[2] ? activityOf(week[2]) : null;
  if (week && weekday && weekActivity) {
    const hour = week[3] ? Number(week[3]) : null;
    return {
      op: 'edit_week',
      mention: clause,
      actions: [
        {
          action: 'add_activity',
          activityRef: null,
          weekday,
          toWeekday: null,
          startTime: hour === null ? null : `${String(hour).padStart(2, '0')}:00`,
          endTime: null,
          activityKind:
            weekActivity === 'running' || weekActivity === 'cycling' ? 'cardio' : 'sport',
          label: weekActivity === 'padel' ? 'Pádel' : null,
          minutes: minutesOf(clause),
          intensity: null,
          isMatch: null,
        },
      ],
    };
  }

  const did =
    /(he corrido|corri|sali a correr|he jugado|jugue|he nadado|i ran|i played|went for a run)/.test(
      clause,
    );
  const activity = activityOf(clause);
  if (did && activity) {
    return {
      op: 'log_activity',
      mention: clause,
      dayOffset: dayOffsetOf(clause),
      startTime: null,
      activity,
      activityRef: null,
      minutes: minutesOf(clause),
      sessionRpe: null,
    };
  }

  // "hoy he hecho sentadilla 3x10 con 60 y plancha 3x45 s" (AC7): read as the workout sentence.
  // "durante 50 minutos" is the session's length; without it, `core` estimates it.
  const trained = /^(?:(?:hoy|ayer|anteayer)\s+)?(?:he hecho|he entrenado|i did)\s+(.+)$/.exec(
    clause,
  );
  if (trained?.[1]) {
    const during = /\s*(?:durante|en|for)\s+(\d+)\s*(?:min|minutos|minutes)\b/.exec(trained[1]);
    const read = mockWorkoutReading(trained[1].replace(during?.[0] ?? '', ' '), (query) => {
      const exercise = sources.findExercise(query);
      return exercise ? refs.exercise(exercise) : null;
    });
    if (read.gym) {
      return {
        op: 'log_workout',
        mention: clause,
        dayOffset: dayOffsetOf(clause),
        startTime: read.startTime,
        sessionRef: null,
        exercises: read.gym.exercises,
        minutes: during?.[1] ? Number(during[1]) : null,
        sessionRpe: null,
      };
    }
  }

  // "mañana juego al pádel 90 minutos a las 11", "mañana entreno pierna" (AC6).
  const later = /^manana\s+(?:juego|hago|voy a)\s+(?:al\s+|a\s+)?([a-z]+)/.exec(clause);
  const laterActivity = later?.[1] ? activityOf(later[1]) : null;
  const hour = /a las\s+(\d{1,2})/.exec(clause)?.[1];
  const startTime = hour ? `${hour.padStart(2, '0')}:00` : null;
  if (later && laterActivity) {
    return {
      op: 'plan_activity',
      mention: clause,
      dayOffset: 1,
      startTime,
      activity: laterActivity,
      activityRef: null,
      minutes: minutesOf(clause),
      isMatch: /partido|match/.test(clause),
    };
  }
  const gym = /^manana\s+entreno\s+(.+?)(?:\s+a las\s+\d{1,2})?$/.exec(clause);
  if (gym?.[1]) {
    return {
      op: 'plan_workout',
      mention: clause,
      dayOffset: 1,
      startTime,
      sessionRef: null,
      repeatRef: null,
      name: gym[1].charAt(0).toUpperCase() + gym[1].slice(1),
      minutes: minutesOf(clause),
    };
  }

  const plan = /^manana\s+(?:desayuno|como|ceno|meriendo)\s+(.+)$/.exec(clause);
  if (plan?.[1]) {
    return {
      op: 'plan_meal',
      mention: clause,
      dayOffset: 1,
      mealType: mealOf(clause),
      foods: foodsOf(plan[1], sources, refs),
    };
  }

  const ate =
    /(?:desayunado|desayune|comido|comi|cenado|cene|merendado|merende)\s+(.+)$/.exec(clause) ??
    /(?:i had|i ate|had|ate)\s+(.+?)(?:\s+for\s+(?:breakfast|lunch|dinner))?$/.exec(clause);
  if (ate?.[1]) {
    const foods = ate[1].replace(/^(hoy|ayer|today|yesterday)\s+/, '');
    return {
      op: 'log_meal',
      mention: clause,
      dayOffset: dayOffsetOf(clause),
      mealType: mealOf(clause),
      foods: foodsOf(foods, sources, refs),
    };
  }
  return null;
}

const reading = (over: Partial<VoiceReading>): VoiceReading => ({
  kind: 'operations',
  screen: null,
  unclearReason: null,
  painMentioned: false,
  signals: [],
  operations: [],
  ...over,
});

/** The mock model's reading of a command and the refs it used, or `unavailable` for the failure. */
export function mockVoiceReading(
  text: string,
  sources: MockVoiceSources,
): { reading: VoiceReading; refs: VoiceRefs } | 'unavailable' {
  if (text.includes(MOCK_VOICE_FAILURE)) return 'unavailable';
  const refs = new Refs();
  const said = norm(text);
  const sensitive = SENSITIVE.find(([pattern]) => pattern.test(said));
  if (sensitive) {
    return { reading: reading({ kind: 'navigate', screen: sensitive[1] }), refs: refs.done() };
  }
  if (/^(peso|i weigh)\b/.test(said)) {
    return { reading: reading({ kind: 'navigate', screen: 'progress' }), refs: refs.done() };
  }
  const open = /^(?:abre|abreme|ve a|llevame a|open|go to|show me)\s+(.+)$/.exec(said);
  const screen = open?.[1] ? SCREENS.find(([pattern]) => pattern.test(open[1]!)) : undefined;
  if (screen) {
    return { reading: reading({ kind: 'navigate', screen: screen[1] }), refs: refs.done() };
  }
  if (QUESTION.test(said) || text.trim().startsWith('¿')) {
    return { reading: reading({ kind: 'question' }), refs: refs.done() };
  }
  const operations = said
    .split(/\s*(?:;|\by luego\b|\by despues\b|\band then\b)\s*/)
    .filter(Boolean)
    .flatMap((clause) => clauseOf(clause, sources, refs) ?? []);
  if (operations.length === 0) {
    return {
      reading: reading({
        kind: 'unclear',
        unclearReason: /apunta|anota|\blog\b/.test(said) ? 'too_vague' : 'not_a_command',
      }),
      refs: refs.done(),
    };
  }
  return {
    reading: reading({
      operations,
      painMentioned: /duele|dolor|dolia|molest|hurt|pain/.test(said),
    }),
    refs: refs.done(),
  };
}
