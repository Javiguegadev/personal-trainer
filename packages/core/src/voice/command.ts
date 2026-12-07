import {
  VOICE_COMMAND_LIMITS,
  VOICE_CONFIRM_WORDS,
  WORKOUT_LIMITS,
  type ActivityType,
  type Locale,
  type MealType,
  type VoiceCommandResponse,
  type VoiceInputMode,
  type VoiceOperation,
  type VoiceSafetyKind,
  type VoiceScreenKey,
} from '@pt/contracts';
import { assistantSafetySignals } from '../assistant/safety';
import { addDays, daysBetween, isoWeekday } from '../dates';
import { mealTypeForTime } from '../food/meal-type';
import { canPlan } from '../plan/horizon';

/**
 * Voice commands (spec 021): the rules the app and the API share around a command, apart from turning
 * the model's reading into operations (`operations.ts`).
 */

// ── The yes and the no (AC17) ─────────────────────────────────────────────────────────────────────

/** Lower case, no accents, no punctuation, single spaces. */
function plainWords(text: string): string[] {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[^\p{L}\p{N}\s']/gu, ' ')
    .split(/\s+/)
    .filter(Boolean);
}

const POLITE: Record<Locale, readonly string[][]> = {
  es: [['por', 'favor']],
  en: [['please']],
};

/**
 * The yes or the no of the single listen after the summary (AC17), matched on the device: the words
 * heard must all be words of one list (a "por favor" around them is fine). Anything else, mixed words
 * or another language's words are no answer: listening stops and the buttons stay.
 */
export function matchConfirmWord(text: string, locale: Locale): 'yes' | 'no' | null {
  const heard = plainWords(text);
  if (heard.length === 0) return null;
  const lists = VOICE_CONFIRM_WORDS[locale];
  const entries: { words: string[]; answer: 'yes' | 'no' | null }[] = [
    ...lists.yes.map((w) => ({ words: plainWords(w), answer: 'yes' as const })),
    ...lists.no.map((w) => ({ words: plainWords(w), answer: 'no' as const })),
    ...POLITE[locale].map((words) => ({ words, answer: null })),
  ].sort((a, b) => b.words.length - a.words.length);

  const answers = new Set<'yes' | 'no'>();
  let i = 0;
  while (i < heard.length) {
    const entry = entries.find((e) => e.words.every((word, j) => heard[i + j] === word));
    if (!entry) return null;
    if (entry.answer) answers.add(entry.answer);
    i += entry.words.length;
  }
  return answers.size === 1 ? [...answers][0]! : null;
}

// ── Screens (AC11) ────────────────────────────────────────────────────────────────────────────────

/**
 * The screens a command may open. `sensitive`: the screen of an action that is never a command
 * (account, export, consent, email, signing out, the numbers settings); the command only opens it.
 */
export const voiceScreens: Readonly<Record<VoiceScreenKey, { sensitive: boolean }>> = {
  today: { sensitive: false },
  food: { sensitive: false },
  training: { sensitive: false },
  progress: { sensitive: false },
  profile: { sensitive: false },
  week_view: { sensitive: false },
  my_week: { sensitive: false },
  routine: { sensitive: false },
  weekly_review: { sensitive: false },
  about_me: { sensitive: false },
  settings: { sensitive: true },
  privacy: { sensitive: true },
  numbers: { sensitive: true },
  assistant: { sensitive: false },
};

// ── Days and meals (AC5, AC6, AC9) ────────────────────────────────────────────────────────────────

/**
 * What a day is for: `log` a meal (today and 27 days back, spec 010 AC12), `workout` a workout or an
 * activity (today and 6 days back, as spec 012 drafts them), `change` a logged item's day (today and
 * 7 days back), `plan` (today to the plan horizon, spec 013).
 */
export type VoiceDayUse = 'log' | 'workout' | 'change' | 'plan';

const DAYS_BACK: Record<Exclude<VoiceDayUse, 'plan'>, number> = {
  log: VOICE_COMMAND_LIMITS.logDaysBack,
  workout: WORKOUT_LIMITS.pastDaysUi,
  change: VOICE_COMMAND_LIMITS.changeDaysBack,
};

/** The day of an offset from the user's today, or why it cannot be used. */
export function voiceDay(
  offset: number | null,
  today: string,
  use: VoiceDayUse,
): { date: string } | { error: 'day_out_of_range' } {
  const days = offset ?? 0;
  if (!Number.isInteger(days)) return { error: 'day_out_of_range' };
  const date = addDays(today, days);
  const fits = use === 'plan' ? canPlan(date, today) : days <= 0 && -days <= DAYS_BACK[use];
  return fits ? { date } : { error: 'day_out_of_range' };
}

/** `HH:MM` as minutes after midnight; null for anything else. */
export function parseClockTime(text: string | null): number | null {
  const match = text === null ? null : /^([01]\d|2[0-3]):([0-5]\d)$/.exec(text.trim());
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
}

/** The meal said, else the one the add screen preselects for the time of the command (AC5). */
export function voiceMealType(said: MealType | null, localTime: string): MealType {
  return said ?? mealTypeForTime(parseClockTime(localTime) ?? 0);
}

// ── Safety (AC23) ─────────────────────────────────────────────────────────────────────────────────

/**
 * The fixed reply of a command with a safety term (spec 015's lists, checked before the model): a
 * self-harm signal first, then an eating disorder, then a pregnancy. Null lets the command through.
 */
export function voiceSafetyKind(text: string): VoiceSafetyKind | null {
  const signals = assistantSafetySignals(text);
  if (signals.includes('self_harm')) return 'crisis';
  if (signals.includes('eating_disorder')) return 'support';
  if (signals.includes('pregnancy')) return 'pregnancy';
  return null;
}

/** Crisis and support replies set `ed_soft_stop`, as the assistant's (spec 015 AC11). */
export const voiceSafetyRaisesSoftStop = (kind: VoiceSafetyKind): boolean => kind !== 'pregnancy';

// ── The spoken summary (AC16) ─────────────────────────────────────────────────────────────────────

const ACTIVITY_NAMES: Record<Locale, Record<ActivityType, string>> = {
  es: {
    football: 'fútbol',
    padel: 'pádel',
    running: 'carrera',
    cycling: 'bici',
    swimming: 'natación',
    walking: 'paseo',
    group_class: 'clase dirigida',
    other: 'actividad',
  },
  en: {
    football: 'football',
    padel: 'padel',
    running: 'run',
    cycling: 'ride',
    swimming: 'swim',
    walking: 'walk',
    group_class: 'group class',
    other: 'activity',
  },
};

const MEALS: Record<Locale, Record<MealType, string>> = {
  es: {
    breakfast: 'el desayuno',
    mid_morning: 'la media mañana',
    lunch: 'la comida',
    afternoon_snack: 'la merienda',
    dinner: 'la cena',
    other: 'otros',
  },
  en: {
    breakfast: 'breakfast',
    mid_morning: 'mid-morning snack',
    lunch: 'lunch',
    afternoon_snack: 'afternoon snack',
    dinner: 'dinner',
    other: 'other',
  },
};

const WEEKDAYS: Record<Locale, readonly string[]> = {
  es: ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'],
  en: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'],
};

const WORDS = {
  es: {
    start: 'Voy a',
    confirm: '¿Lo confirmo?',
    choose: 'Elige en la pantalla.',
    review: 'Revisa la pantalla antes de confirmar.',
    and: 'y',
    more: 'algunos cambios más',
    today: 'hoy',
    yesterday: 'ayer',
    tomorrow: 'mañana',
    otherDay: 'otro día',
    gym: 'una sesión de gimnasio',
    workout: 'el entreno',
    routine: 'cambiar tu rutina',
    week: 'cambiar tu semana',
  },
  en: {
    start: "I'll",
    confirm: 'Shall I confirm?',
    choose: 'Choose on the screen.',
    review: 'Please check the screen before confirming.',
    and: 'and',
    more: 'some more changes',
    today: 'today',
    yesterday: 'yesterday',
    tomorrow: 'tomorrow',
    otherDay: 'another day',
    gym: 'a gym session',
    workout: 'the workout',
    routine: 'change your routine',
    week: 'change your week',
  },
} as const;

/** Words of a name that carry a number or an energy unit ("0%", "kcal"), never read aloud (AC16, AC22). */
const NUMBER_WORD = /\d|%|^(kcal|cal|kj|calor[ií]as?|calories?)$/i;

/** A name said aloud: lower case, without numbers ("Fútbol 7" → "fútbol", "Yogur 0% grasa" → "yogur grasa"). */
function spokenName(name: string, locale: Locale): string {
  const words = name
    .split(/\s+/)
    .filter((word) => !NUMBER_WORD.test(word.replace(/[.,;:()]/g, '')))
    .join(' ')
    .trim();
  return words.toLocaleLowerCase(locale);
}

function list(names: readonly string[], locale: Locale): string {
  const shown = names.filter(Boolean);
  if (shown.length <= 1) return shown[0] ?? '';
  return `${shown.slice(0, -1).join(', ')} ${WORDS[locale].and} ${shown.at(-1)}`;
}

/** "hoy", "ayer", "mañana", "el jueves" (within a week), else "otro día". */
function dayWords(date: string, today: string, locale: Locale): string {
  const offset = daysBetween(today, date);
  const w = WORDS[locale];
  if (offset === 0) return w.today;
  if (offset === -1) return w.yesterday;
  if (offset === 1) return w.tomorrow;
  if (Math.abs(offset) <= 6) {
    const weekday = WEEKDAYS[locale][isoWeekday(date) - 1]!;
    return locale === 'es' ? `el ${weekday}` : `on ${weekday}`;
  }
  return w.otherDay;
}

/** "a la cena de hoy" / "to today's dinner"; `plan` uses "para" / "for". */
function mealPlace(
  mealType: MealType,
  date: string,
  today: string,
  locale: Locale,
  plan: boolean,
): string {
  const day = dayWords(date, today, locale);
  if (locale === 'en') {
    const owner =
      day === WORDS.en.otherDay
        ? 'another day'
        : day.startsWith('on ')
          ? `${day.slice(3)}'s`
          : `${day}'s`;
    return `${plan ? 'for' : 'to'} ${owner} ${MEALS.en[mealType]}`;
  }
  const meal = MEALS.es[mealType];
  const of = day.startsWith('el ') ? `del ${day.slice(3)}` : `de ${day}`;
  if (plan) return `para ${meal} ${of}`;
  return meal.startsWith('el ') ? `al ${meal.slice(3)} ${of}` : `a ${meal} ${of}`;
}

const VERBS = {
  es: {
    add: 'añadir',
    plan: 'planificar',
    log: 'registrar',
    create: 'crear la receta',
    change: 'cambiar',
    delete: 'borrar',
    unplan: 'quitar del plan',
  },
  en: {
    add: 'add',
    plan: 'plan',
    log: 'log',
    create: 'create the recipe',
    change: 'change',
    delete: 'delete',
    unplan: 'remove from the plan',
  },
} as const;

function activityWords(
  op: { activity: ActivityType | null; name: string | null },
  locale: Locale,
): string {
  const named = op.name ? spokenName(op.name, locale) : '';
  return named || ACTIVITY_NAMES[locale][op.activity ?? 'other'];
}

function phrase(op: VoiceOperation, today: string, locale: Locale): string {
  const v = VERBS[locale];
  const day = (date: string) => dayWords(date, today, locale);
  const foods = (items: readonly { food: { name: string } }[]) =>
    list(
      items.slice(0, 3).map((i) => spokenName(i.food.name, locale)),
      locale,
    );
  switch (op.kind) {
    case 'log_meal_items':
      return `${v.add} ${foods(op.items)} ${mealPlace(op.mealType, op.localDate, today, locale, false)}`;
    case 'plan_meal_items':
      return `${v.plan} ${foods(op.items)} ${mealPlace(op.mealType, op.localDate, today, locale, true)}`;
    case 'log_workout': {
      const what =
        (op.name && spokenName(op.name, locale)) ||
        list(
          op.exercises
            .slice(0, 3)
            .map((e) =>
              spokenName(locale === 'es' ? e.exercise.nameEs : e.exercise.nameEn, locale),
            ),
          locale,
        ) ||
        WORDS[locale].workout;
      return `${v.log} ${what} ${day(op.localDate)}`;
    }
    case 'log_activity':
      return `${v.log} ${activityWords(op, locale)} ${day(op.localDate)}`;
    case 'plan_workout':
      return `${v.plan} ${(op.name && spokenName(op.name, locale)) || WORDS[locale].gym} ${day(op.localDate)}`;
    case 'plan_activity':
      return `${v.plan} ${activityWords(op, locale)} ${day(op.localDate)}`;
    case 'create_recipe':
      return `${v.create} ${spokenName(op.name, locale)}`;
    case 'edit_meal_item':
    case 'edit_planned_meal':
      return `${v.change} ${spokenName(op.before.label, locale)}`;
    case 'delete_meal_item':
      return `${v.delete} ${spokenName(op.before.label, locale)}`;
    case 'delete_planned_meal':
      return locale === 'es'
        ? `quitar ${spokenName(op.before.label, locale)} del plan`
        : `remove ${spokenName(op.before.label, locale)} from the plan`;
    case 'edit_planned_workout':
      return `${v.change} ${activityWords(op.before, locale)}`;
    case 'delete_planned_workout':
      return locale === 'es'
        ? `quitar ${activityWords(op.before, locale)} del plan`
        : `remove ${activityWords(op.before, locale)} from the plan`;
    case 'edit_workout':
    case 'edit_activity':
      return `${v.change} ${op.before.kind === 'gym' ? (op.before.name && spokenName(op.before.name, locale)) || WORDS[locale].workout : activityWords(op.before, locale)}`;
    case 'delete_workout':
    case 'delete_activity':
      return `${v.delete} ${op.before.kind === 'gym' ? (op.before.name && spokenName(op.before.name, locale)) || WORDS[locale].workout : activityWords(op.before, locale)}`;
    case 'edit_routine':
      return WORDS[locale].routine;
    case 'edit_week':
      return WORDS[locale].week;
  }
}

// ── The summary on the sheet (AC15) ───────────────────────────────────────────────────────────────

/**
 * The day an operation's line sits on: a new item's day, or the day a changed or deleted item is on
 * now. Null for a recipe, the routine and the week, which have no day.
 */
export function voiceOperationDay(op: VoiceOperation): string | null {
  switch (op.kind) {
    case 'log_meal_items':
    case 'plan_meal_items':
    case 'log_workout':
    case 'log_activity':
    case 'plan_workout':
    case 'plan_activity':
      return op.localDate;
    case 'edit_meal_item':
    case 'delete_meal_item':
    case 'edit_planned_meal':
    case 'delete_planned_meal':
    case 'edit_planned_workout':
    case 'delete_planned_workout':
    case 'edit_workout':
    case 'delete_workout':
    case 'edit_activity':
    case 'delete_activity':
      return op.before.localDate;
    case 'create_recipe':
    case 'edit_routine':
    case 'edit_week':
      return null;
  }
}

/** Where a line of the summary goes: under its day, or in the recipes, routine or week group. */
export type VoiceSummarySection = 'day' | 'recipes' | 'routine' | 'week';

export interface VoiceOperationGroup<T> {
  /** The day, or the section for the groups without a day. */
  key: string;
  section: VoiceSummarySection;
  date: string | null;
  /** In the order said. */
  items: T[];
}

const SECTION_ORDER: Record<VoiceSummarySection, number> = {
  day: 0,
  recipes: 1,
  routine: 2,
  week: 3,
};

function sectionOf(op: VoiceOperation): VoiceSummarySection {
  if (op.kind === 'create_recipe') return 'recipes';
  if (op.kind === 'edit_routine') return 'routine';
  if (op.kind === 'edit_week') return 'week';
  return 'day';
}

/**
 * The summary grouped by day (AC15): the days in date order, then the recipes, the routine and the
 * week; inside a group, the order said. `operationOf` reads the operation of each item, so the app
 * can group its own rows.
 */
export function groupVoiceOperations<T>(
  items: readonly T[],
  operationOf: (item: T) => VoiceOperation,
): VoiceOperationGroup<T>[] {
  const groups = new Map<string, VoiceOperationGroup<T>>();
  for (const item of items) {
    const op = operationOf(item);
    const date = voiceOperationDay(op);
    const section = sectionOf(op);
    const key = date ?? section;
    const group = groups.get(key) ?? { key, section, date, items: [] };
    group.items.push(item);
    groups.set(key, group);
  }
  return [...groups.values()].sort(
    (a, b) =>
      SECTION_ORDER[a.section] - SECTION_ORDER[b.section] ||
      (a.date ?? '').localeCompare(b.date ?? ''),
  );
}

/** How many operations the spoken summary names; the rest are "algunos cambios más". */
const SPOKEN_OPERATIONS_MAX = 3;

/**
 * What the app does after the summary (AC17): `listen` once for a yes or a no; `choose` when a "¿Cuál?"
 * choice or a recipe confirmation or problem is open; `review` when a quantity is doubtful (maybe a
 * number misheard: a 100 g placeholder, an implausible portion, a weight far above the best) or pain
 * was mentioned. Only `listen` listens: the others are confirmed by a tap.
 */
export type VoiceListenMode = 'listen' | 'choose' | 'review';

export function voiceListenMode(
  draft: Extract<VoiceCommandResponse, { status: 'draft' }>,
): VoiceListenMode {
  const open = (op: VoiceOperation) =>
    op.kind === 'create_recipe' && op.problems.length + op.confirmations.length > 0;
  if (draft.candidates.length > 0 || draft.operations.some(open)) return 'choose';
  const doubtful = (op: VoiceOperation) => {
    switch (op.kind) {
      case 'log_meal_items':
      case 'plan_meal_items':
        return op.items.some((i) => i.doubtful);
      case 'create_recipe':
        return op.ingredients.some((i) => i.doubtful);
      case 'log_workout':
      case 'edit_meal_item':
      case 'edit_planned_meal':
        return op.doubtful;
      default:
        return false;
    }
  };
  return draft.painMentioned || draft.operations.some(doubtful) ? 'review' : 'listen';
}

/**
 * The short summary the phone reads aloud (AC16): what will be done, naming the foods, sessions and
 * days, never a quantity, kcal, time or any number. It ends with "¿Lo confirmo?" only when the app
 * listens for the answer (AC17); else it asks to choose, or to check the screen.
 */
export function spokenSummary(
  operations: readonly VoiceOperation[],
  options: { locale: Locale; today: string; mode?: VoiceListenMode },
): string {
  const { locale, today } = options;
  const w = WORDS[locale];
  const phrases = operations
    .slice(0, SPOKEN_OPERATIONS_MAX)
    .map((op) => phrase(op, today, locale).replace(/\s+/g, ' ').trim());
  if (operations.length > SPOKEN_OPERATIONS_MAX) phrases.push(w.more);
  const mode = options.mode ?? 'listen';
  const ending = mode === 'choose' ? w.choose : mode === 'review' ? w.review : w.confirm;
  if (phrases.length === 0) return ending;
  return `${w.start} ${list(phrases, locale)}. ${ending}`
    .replace(/\d+|%/g, '')
    .replace(/ {2,}/g, ' ');
}

/** The summary is read only for a spoken command, with the setting on and no screen reader (AC16). */
export function shouldSpeakSummary(input: {
  inputMode: VoiceInputMode;
  settingOn: boolean;
  screenReaderOn: boolean;
}): boolean {
  return input.inputMode === 'voice' && input.settingOn && !input.screenReaderOn;
}

/**
 * The single listen for a yes or a no (AC17, D29): after the summary is read, or shown when the setting
 * is off, but only for a spoken command (a typed one never opens the microphone by surprise) and never
 * with a screen reader on (the microphone would hear it), nor when something is to choose or check.
 */
export function shouldListenForConfirm(input: {
  inputMode: VoiceInputMode;
  mode: VoiceListenMode;
  screenReaderOn: boolean;
}): boolean {
  return input.inputMode === 'voice' && input.mode === 'listen' && !input.screenReaderOn;
}

/**
 * What "Confirmar" waits for (AC8, AC9, AC15, D30): a "¿Cuál?" choice still open (an option or
 * "Ninguno"), then a recipe's questions not yet answered "Es correcto" or its blocking problems; `empty`
 * once every line is removed. Null: ready.
 */
export type VoiceConfirmPending = 'choice' | 'recipe' | 'empty';

export function voiceConfirmPending(input: {
  rows: readonly { op: VoiceOperation; confirmed: readonly string[] }[];
  openChoices: number;
}): VoiceConfirmPending | null {
  if (input.openChoices > 0) return 'choice';
  if (input.rows.length === 0) return 'empty';
  const open = input.rows.some(
    ({ op, confirmed }) =>
      op.kind === 'create_recipe' &&
      (op.problems.length > 0 || op.confirmations.some((c) => !confirmed.includes(c))),
  );
  return open ? 'recipe' : null;
}

/**
 * The changes "Hecho: N cambios" counts (AC18, D31): each line of the summary, so a meal counts its
 * foods and a routine or a week its changes; any other operation is one.
 */
export function voiceChangeCount(operations: readonly VoiceOperation[]): number {
  return operations.reduce((sum, op) => {
    switch (op.kind) {
      case 'log_meal_items':
      case 'plan_meal_items':
        return sum + op.items.length;
      case 'edit_routine':
      case 'edit_week':
        return sum + op.changes.length;
      default:
        return sum + 1;
    }
  }, 0);
}

/** A week change is saved online, as "Mi semana" (D6): "Confirmar" waits for the connection. */
export function voiceNeedsConnection(operations: readonly VoiceOperation[]): boolean {
  return operations.some((op) => op.kind === 'edit_week');
}
