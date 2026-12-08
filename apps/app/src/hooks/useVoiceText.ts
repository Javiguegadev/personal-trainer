import type {
  Food,
  MealType,
  Portion,
  Units,
  VoiceFoodItem,
  VoiceOperation,
  VoiceRoutineChange,
  VoiceWeekChange,
} from '@pt/contracts';
import {
  addDays,
  exerciseName,
  formatDuration,
  formatLongDate,
  formatMinuteOfDay,
  formatNumber,
  formatPortion,
  parseClockTime,
  portionPreview,
  type VoiceSummarySection,
} from '@pt/core';
import type { WeekdayKey } from '@/components/WeekdayChips';
import { useI18n } from './useI18n';
import { usePlanText } from './usePlanText';
import { useSetFormat } from './useSetFormat';
import { useWorkoutText } from './useWorkoutText';

/** One line of the summary, or one food, exercise or change under it (AC15). */
export interface VoiceLine {
  text: string;
  detail: string | null;
  /** An ordinary assumed value: «estimada». */
  assumed: boolean;
  /** A doubtful value, maybe misheard: «Revisa» (D14). */
  review: boolean;
}

/** An operation as the sheet shows it: a heading ("Cena · Añadir"), its line, and the lines under it. */
export interface VoiceOperationText {
  title: string;
  /** What it is about, with its detail; null when the lines under it say it (a meal, the routine). */
  line: VoiceLine | null;
  sub: VoiceLine[];
}

const line = (
  text: string,
  detail: (string | null | false)[] = [],
  flags: { assumed?: boolean; review?: boolean } = {},
): VoiceLine => {
  const shown = detail.filter((d): d is string => typeof d === 'string' && d.length > 0);
  return {
    text,
    detail: shown.length > 0 ? shown.join(' · ') : null,
    assumed: flags.assumed ?? false,
    review: flags.review ?? false,
  };
};

/**
 * How the summary of a voice command reads (spec 021 AC15): days, meals, foods with their portion
 * and kcal, sessions, activities, recipes and the changes of the routine and the week, each before and
 * after when it changes something. `hideNumbers` (`ed_soft_stop`, AC22) drops every kcal and target.
 */
export function useVoiceText({
  today,
  units,
  hideNumbers,
}: {
  today: string;
  units: Units;
  hideNumbers: boolean;
}) {
  const { t, format, locale } = useI18n();
  const s = t.voice.command.summary;
  const tr = t.training;
  const sets = useSetFormat(units);
  const workoutText = useWorkoutText();
  const planText = usePlanText();

  const capitalized = (text: string) => text.charAt(0).toLocaleUpperCase(locale) + text.slice(1);
  const day = (date: string) =>
    date === today
      ? s.today
      : date === addDays(today, -1)
        ? s.yesterday
        : date === addDays(today, 1)
          ? s.tomorrow
          : capitalized(formatLongDate(date, locale));
  const weekday = (n: number | null) => (n === null ? '' : t.week.weekdayLong[n as WeekdayKey]);
  const time = (minute: number | null) =>
    minute === null ? null : format(s.at, { time: formatMinuteOfDay(minute, locale) });
  const minutes = (n: number | null) => (n === null ? null : workoutText.minutes(n));
  const kcal = (value: number) =>
    hideNumbers ? null : format(s.kcal, { value: formatNumber(value, locale) });
  const rpe = (value: number | null) => (value === null ? null : format(tr.rpeValue, { value }));
  const change = (from: string | null, to: string | null) =>
    from === to || to === null ? null : format(s.change, { from: from ?? '–', to });
  /** "312 → 440 kcal", or nothing when it does not change or the numbers are hidden. */
  const kcalChange = (from: number, to: number) =>
    hideNumbers || from === to
      ? null
      : format(s.kcal, {
          value: format(s.change, {
            from: formatNumber(from, locale),
            to: formatNumber(to, locale),
          }),
        });
  const portion = (food: Food, value: Portion) => {
    const preview = portionPreview(food, value);
    return preview ? formatPortion(preview, locale) : null;
  };
  const meal = (type: MealType) => t.food.meals[type];
  const heading = (place: string, verb: string) => format(s.line, { place, verb });

  const food = (item: VoiceFoodItem): VoiceLine =>
    line(item.food.name, [portion(item.food, item.portion), kcal(item.nutrients.kcal)], {
      assumed: item.quantityAssumed,
      review: item.doubtful,
    });

  const routineChange = (c: VoiceRoutineChange): VoiceLine => {
    const reps =
      c.repsMin === null
        ? null
        : c.repsMax === null || c.repsMax === c.repsMin
          ? String(c.repsMin)
          : `${c.repsMin}–${c.repsMax}`;
    const target =
      c.sets === null
        ? null
        : reps !== null
          ? format(s.sets, { sets: c.sets, reps })
          : c.durationS !== null
            ? format(s.sets, { sets: c.sets, reps: formatDuration(c.durationS) })
            : null;
    const text = format(s.routine[c.action], {
      exercise: c.exerciseLabel ?? '',
      session: c.sessionName,
      // A new session's name is the session itself ("Nueva sesión: Pierna").
      name: c.newName ?? c.sessionName,
    });
    return line(text, [c.action === 'remove_exercise' ? null : target]);
  };

  const weekChange = (c: VoiceWeekChange): VoiceLine => {
    const activity =
      c.activityLabel ?? (c.activityKind ? t.week.kindName[c.activityKind] : t.week.work);
    const startText = c.startMinute === null ? '' : formatMinuteOfDay(c.startMinute, locale);
    const endText = c.endMinute === null ? '' : formatMinuteOfDay(c.endMinute, locale);
    const key =
      (c.action === 'set_activity_time' ||
        c.action === 'clear_activity_time' ||
        c.action === 'set_work_hours') &&
      c.weekday !== null
        ? (`${c.action}_day` as const)
        : c.action === 'set_sessions' && c.sessionsPerWeek === 1
          ? 'set_sessions_one'
          : c.action;
    // The work hours read "{from}–{to}" as times; the other lines' "{to}" is the day moved to.
    const values: Record<string, string> =
      c.action === 'set_work_hours'
        ? { day: weekday(c.weekday), from: startText, to: endText }
        : {
            activity,
            day: weekday(c.weekday),
            to: weekday(c.toWeekday),
            time: startText,
            pattern: c.workPattern ? t.week.patternOptions[c.workPattern] : '',
            count: c.sessionsPerWeek === null ? '' : formatNumber(c.sessionsPerWeek, locale),
          };
    const extra =
      c.action === 'add_activity'
        ? [weekday(c.weekday), c.startMinute === null ? null : startText]
        : [];
    return line(format(s.week[key], values), extra, { assumed: c.minutesAssumed });
  };

  return {
    day,
    section: (section: Exclude<VoiceSummarySection, 'day'>) => s.sections[section],
    food,
    operation: (op: VoiceOperation): VoiceOperationText => {
      switch (op.kind) {
        case 'log_meal_items':
          return {
            title: heading(meal(op.mealType), s.verbs.add),
            line: null,
            sub: op.items.map(food),
          };
        case 'plan_meal_items':
          return {
            title: heading(format(s.planned, { meal: meal(op.mealType) }), s.verbs.plan),
            line: null,
            sub: op.items.map(food),
          };
        case 'log_workout': {
          const clock = parseClockTime(op.startTime);
          return {
            title: heading(s.training, s.verbs.log),
            line: line(
              op.name ?? tr.gymDefault,
              [minutes(op.minutes), time(clock), rpe(op.sessionRpe)],
              { assumed: op.minutesAssumed, review: op.doubtful },
            ),
            sub: op.exercises.map((e) =>
              line(exerciseName(e.exercise, locale), [
                sets.sets(
                  e.sets.map((set) => set.values),
                  e.exercise.tracking,
                ),
              ]),
            ),
          };
        }
        case 'log_activity':
          return {
            title: heading(s.activity, s.verbs.log),
            line: line(
              op.name ?? tr.activities[op.activity ?? 'other'],
              [minutes(op.minutes), time(parseClockTime(op.startTime)), rpe(op.sessionRpe)],
              { assumed: op.minutesAssumed },
            ),
            sub: [],
          };
        case 'plan_workout':
          return {
            title: heading(s.plan, s.verbs.plan),
            line: line(op.name ?? s.gym, [time(op.startMinute), minutes(op.minutes)]),
            sub: [],
          };
        case 'plan_activity':
          return {
            title: heading(s.plan, s.verbs.plan),
            line: line(op.name ?? tr.activities[op.activity ?? 'other'], [
              op.isMatch ? s.match : null,
              time(op.startMinute),
              minutes(op.minutes),
            ]),
            sub: [],
          };
        case 'create_recipe':
          return {
            title: s.verbs.create,
            line: line(
              op.name,
              [
                op.servings === 1
                  ? s.servingsOne
                  : format(s.servingsOther, { count: formatNumber(op.servings, locale) }),
                hideNumbers
                  ? null
                  : format(s.perServing, { kcal: formatNumber(op.perServing.kcal, locale) }),
              ],
              { assumed: op.servingsAssumed },
            ),
            sub: op.ingredients.map(food),
          };
        case 'edit_meal_item':
        case 'edit_planned_meal': {
          const { before, after } = op;
          const place =
            op.kind === 'edit_planned_meal'
              ? format(s.planned, { meal: meal(before.mealType) })
              : meal(before.mealType);
          return {
            title: heading(place, s.verbs.change),
            line: line(
              before.label,
              [
                after.portion && op.food
                  ? change(formatPortion(before, locale), portion(op.food, after.portion))
                  : null,
                kcalChange(before.nutrients.kcal, after.nutrients.kcal),
                change(meal(before.mealType), meal(after.mealType)),
                change(day(before.localDate), day(after.localDate)),
              ],
              { review: op.doubtful },
            ),
            sub: [],
          };
        }
        case 'delete_meal_item':
        case 'delete_planned_meal': {
          const planned = op.kind === 'delete_planned_meal';
          const place = planned
            ? format(s.planned, { meal: meal(op.before.mealType) })
            : meal(op.before.mealType);
          return {
            title: heading(place, planned ? s.verbs.unplan : s.verbs.delete),
            line: line(op.before.label, [
              formatPortion(op.before, locale),
              kcal(op.before.nutrients.kcal),
            ]),
            sub: [],
          };
        }
        case 'edit_planned_workout': {
          const { before, after } = op;
          return {
            title: heading(s.plan, s.verbs.change),
            line: line(planText.name(before), [
              change(day(before.localDate), day(after.localDate)),
              change(
                before.startMinute === null ? null : formatMinuteOfDay(before.startMinute, locale),
                after.startMinute === null ? null : formatMinuteOfDay(after.startMinute, locale),
              ),
              change(minutes(before.minutes), minutes(after.minutes)),
            ]),
            sub: [],
          };
        }
        case 'delete_planned_workout':
          return {
            title: heading(s.plan, s.verbs.unplan),
            line: line(planText.name(op.before), [
              time(op.before.startMinute),
              minutes(op.before.minutes),
            ]),
            sub: [],
          };
        case 'edit_workout':
        case 'edit_activity': {
          const { before, after } = op;
          return {
            title: heading(op.kind === 'edit_workout' ? s.training : s.activity, s.verbs.change),
            line: line(workoutText.label(before), [
              change(day(before.localDate), day(after.localDate)),
              change(minutes(before.minutes), minutes(after.minutes)),
              change(rpe(before.sessionRpe), rpe(after.sessionRpe)),
            ]),
            sub: [],
          };
        }
        case 'delete_workout':
        case 'delete_activity':
          return {
            title: heading(op.kind === 'delete_workout' ? s.training : s.activity, s.verbs.delete),
            line: line(workoutText.label(op.before), [
              minutes(op.before.minutes),
              workoutText.detail(op.before),
            ]),
            sub: [],
          };
        case 'edit_routine':
          return { title: s.verbs.routine, line: null, sub: op.changes.map(routineChange) };
        case 'edit_week': {
          const targets = !op.targetsChange
            ? []
            : hideNumbers || op.targets === null
              ? [line(s.targetsHidden)]
              : [
                  line(
                    format(s.targets, {
                      from: formatNumber(op.targets.before.kcal, locale),
                      to: formatNumber(op.targets.after.kcal, locale),
                    }),
                  ),
                ];
          return {
            title: s.verbs.week,
            line: null,
            sub: [...op.changes.map(weekChange), ...targets],
          };
        }
      }
    },
  };
}
