import {
  INSIGHT_AREAS,
  INSIGHT_RULES as R,
  InsightAreaSchema,
  InsightKindSchema,
  type InsightArea,
  type InsightKind,
  type InsightLimit,
  type InsightPattern,
  type MealItem,
  type PlannedWorkout,
  type Profile,
  type SafetyFlag,
  type Targets,
  type WeeklyInsights,
  type Workout,
} from '@pt/contracts';
import { asksShift, latestPerDay, type CheckinPoint } from '../checkin/checkin';
import { fullDays } from '../coach/stats';
import { addDays, computeAge, isoWeekday, weekStartOf } from '../dates';
import { dailyTotals } from '../food/nutrition';
import { isPassageWithheld, knowledgePassage } from '../knowledge/corpus';
import { roundTo } from '../units';

/**
 * The weekly insights (spec 035 AC2 to AC4, AC12 to AC14): what stands out in the reviewed week against the
 * ones before, and what repeats or coincides over eight weeks. Deterministic, and it changes nothing. No
 * pattern reads calories, weight or days without logs. Every number is PROVISIONAL (`INSIGHT_RULES`,
 * professional review).
 */

export interface WeeklyInsightsInput {
  /** The Monday of the reviewed week. */
  weekStart: string;
  profile: Pick<Profile, 'birthDate' | 'safetyFlags'> & {
    week: Pick<Profile['week'], 'workPattern'>;
  };
  /** The live logs from `insightsFrom(weekStart)`, in any order; later days are ignored. */
  mealItems: readonly Pick<MealItem, 'localDate' | 'mealType' | 'nutrients'>[];
  workouts: readonly Pick<
    Workout,
    'localDate' | 'minutes' | 'sessionRpe' | 'kind' | 'plannedWorkoutId'
  >[];
  checkins: readonly Pick<
    CheckinPoint,
    'localDate' | 'sleepMinutes' | 'stress' | 'recordedAt' | 'source'
  >[];
  plannedWorkouts: readonly Pick<PlannedWorkout, 'id' | 'localDate' | 'kind'>[];
  /** The targets in use, a nutritionist's included (AC14). */
  targets: Pick<Targets, 'kcal' | 'proteinG' | 'fiberG'> | null;
  /** What a linked professional looks after: those facts come without an idea (AC14). */
  managed: { nutrition: boolean; training: boolean };
  /** The kinds shown in the last `repeatWeeks` weeks (AC3). */
  recentKinds: readonly InsightKind[];
}

export type InsightsDraft = Pick<
  WeeklyInsights,
  'weekStart' | 'patterns' | 'missing' | 'rulesVersion'
>;

/** The first day of the logs `weeklyInsights` reads. */
export const insightsFrom = (weekStart: string): string =>
  addDays(weekStart, -7 * (R.windowWeeks - 1));

/** The insights go with the review: none with an eating-disorder signal or a pregnancy (AC12). */
export const insightsOffered = (flags: readonly SafetyFlag[]): boolean =>
  !flags.includes('ed_soft_stop') && !flags.includes('pregnancy');

/** A pattern found, with how far past its threshold it is (1: just there). */
export interface FoundInsight {
  pattern: InsightPattern;
  strength: number;
}

/** `enough`: there were data to look for it, found or not (AC4). */
interface Looked {
  enough: boolean;
  found?: FoundInsight;
}
const NOT_ENOUGH: Looked = { enough: false };
const NOTHING: Looked = { enough: true };

const mean = (values: readonly number[]) => values.reduce((sum, v) => sum + v, 0) / values.length;
const sum = (values: readonly number[]) => values.reduce((total, v) => total + v, 0);

/** The numbers a pattern stores, without the parts every one has. */
type Numbers = InsightPattern extends infer P
  ? P extends InsightPattern
    ? Omit<P, 'passages' | 'limits'>
    : never
  : never;

/** What the looks share: the weeks, newest first, and the profile. */
interface Context {
  input: WeeklyInsightsInput;
  /** Mondays: the reviewed week, then the seven before it. */
  weeks: string[];
  age: number;
  find: (numbers: Numbers, strength: number, passages?: readonly string[]) => Looked;
}

const inWeek = <T extends { localDate: string }>(rows: readonly T[], monday: string) =>
  rows.filter((row) => weekStartOf(row.localDate) === monday);

// ── Sleep and stress ─────────────────────────────────────────────────────────────────────────────

const isAdultOfSleepPassage = (age: number) =>
  age >= R.sleepShort.ageMin && age <= R.sleepShort.ageMax;

/** The average night of each week with enough of them; null for the others. */
function weeklySleep(
  { input, weeks }: Context,
  of: (checkin: WeeklyInsightsInput['checkins'][number]) => boolean = () => true,
): (number | null)[] {
  return weeks.map((monday) => {
    const nights = inWeek(input.checkins, monday)
      .filter(of)
      .flatMap((c) => c.sleepMinutes ?? []);
    return nights.length >= R.minNights ? mean(nights) : null;
  });
}

/** The reviewed week and the usable ones among the four before; null without enough. */
function againstBefore(values: readonly (number | null)[]) {
  const [now, ...rest] = values;
  const before = rest.slice(0, R.beforeWeeks).filter((v) => v !== null);
  return now == null || before.length < R.minWeeksBefore ? null : { now, before };
}

function sleepChange(ctx: Context): Looked {
  // Typed and measured nights differ by themselves: each is compared with its own kind
  const pair =
    againstBefore(weeklySleep(ctx, (c) => c.source === 'health_import')) ??
    againstBefore(weeklySleep(ctx, (c) => c.source !== 'health_import'));
  if (!pair) return NOT_ENOUGH;
  const averageMinutes = Math.round(pair.now);
  const beforeMinutes = Math.round(mean(pair.before));
  const change = Math.abs(averageMinutes - beforeMinutes);
  if (change < R.sleepChangeMinutes) return NOTHING;
  return ctx.find(
    { kind: 'sleep_change', averageMinutes, beforeMinutes },
    change / R.sleepChangeMinutes,
    // Its "7 hours or more" beside a week that has them would make a problem of any change
    isAdultOfSleepPassage(ctx.age) && averageMinutes < R.sleepShort.underMinutes
      ? ['g-sleep-01']
      : [],
  );
}

function sleepShort(ctx: Context): Looked {
  if (!isAdultOfSleepPassage(ctx.age)) return NOT_ENOUGH;
  const pair = againstBefore(weeklySleep(ctx));
  if (!pair) return NOT_ENOUGH;
  const { underMinutes, weeksBefore } = R.sleepShort;
  const averageMinutes = Math.round(pair.now);
  const short = pair.before.filter((v) => Math.round(v) < underMinutes).length;
  if (averageMinutes >= underMinutes || short < weeksBefore) return NOTHING;
  return ctx.find(
    {
      kind: 'sleep_short',
      averageMinutes,
      weeks: short + 1,
      ofWeeks: pair.before.length + 1,
    },
    // Half an hour under is as far as half an hour of change
    1 + (underMinutes - averageMinutes) / R.sleepChangeMinutes,
    ['g-sleep-01', 'g-sleep-02'],
  );
}

function sleepEffort(ctx: Context): Looked {
  const { underMinutes, rpe, minSessions } = R.sleepEffort;
  const night = new Map(ctx.input.checkins.map((c) => [c.localDate, c.sleepMinutes]));
  const short: number[] = [];
  const rest: number[] = [];
  for (const workout of ctx.input.workouts) {
    const slept = night.get(workout.localDate);
    if (slept == null || workout.sessionRpe === null) continue;
    (slept < underMinutes ? short : rest).push(workout.sessionRpe);
  }
  if (short.length < minSessions || rest.length < minSessions) return NOT_ENOUGH;
  const rpeShort = roundTo(mean(short), 1);
  const rpeRest = roundTo(mean(rest), 1);
  const harder = roundTo(rpeShort - rpeRest, 1);
  if (harder < rpe) return NOTHING;
  return ctx.find(
    {
      kind: 'sleep_effort',
      rpeShort,
      rpeRest,
      sessionsShort: short.length,
      sessionsRest: rest.length,
    },
    harder / rpe,
  );
}

function stressSleep(ctx: Context): Looked {
  const { minutes, minDays } = R.stressSleep;
  const nights = ctx.input.checkins.filter((c) => c.stress !== null && c.sleepMinutes !== null);
  const minutesOf = (high: boolean) =>
    nights.filter((c) => (c.stress === 'high') === high).map((c) => c.sleepMinutes ?? 0);
  const high = minutesOf(true);
  const rest = minutesOf(false);
  if (high.length < minDays || rest.length < minDays) return NOT_ENOUGH;
  const highMinutes = Math.round(mean(high));
  const restMinutes = Math.round(mean(rest));
  const less = restMinutes - highMinutes;
  if (less < minutes) return NOTHING;
  return ctx.find(
    {
      kind: 'stress_sleep',
      highMinutes,
      restMinutes,
      highDays: high.length,
      restDays: rest.length,
    },
    less / minutes,
  );
}

const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7] as const;

function stressWeekday(ctx: Context): Looked {
  if (asksShift(ctx.input.profile.week.workPattern)) return NOT_ENOUGH;
  const { minAnswers, highShare, restShare } = R.stressWeekday;
  const answers = ctx.input.checkins.filter((c) => c.stress !== null);
  const days = WEEKDAYS.flatMap((weekday) => {
    const own = answers.filter((c) => isoWeekday(c.localDate) === weekday);
    const rest = answers.filter((c) => isoWeekday(c.localDate) !== weekday);
    if (own.length < minAnswers || rest.length < minAnswers) return [];
    const high = (rows: typeof answers) => rows.filter((c) => c.stress === 'high').length;
    return [
      {
        weekday,
        highDays: high(own),
        answeredDays: own.length,
        share: high(own) / own.length,
        rest: high(rest) / rest.length,
      },
    ];
  });
  if (days.length === 0) return NOT_ENOUGH;
  const [day] = days
    .filter((d) => d.share >= highShare && d.rest < restShare)
    .sort((a, b) => b.share - a.share);
  if (!day) return NOTHING;
  const { weekday, highDays, answeredDays } = day;
  return ctx.find(
    { kind: 'stress_weekday', weekday, highDays, answeredDays },
    day.share / highShare,
  );
}

// ── Training ─────────────────────────────────────────────────────────────────────────────────────

function planWeekday(ctx: Context): Looked {
  const { input } = ctx;
  if (asksShift(input.profile.week.workPattern)) return NOT_ENOUGH;
  const { minPlanned, doneShare, restShare } = R.planWeekday;
  // A session done on another day is done: the workout points at it
  const doneIds = new Set<string | null>(input.workouts.map((w) => w.plannedWorkoutId));
  // So is one logged apart from the plan (by voice, imported): the same kind on its day, each counted once
  const apart = input.workouts.filter((w) => w.plannedWorkoutId === null);
  for (const planned of input.plannedWorkouts) {
    if (doneIds.has(planned.id)) continue;
    const at = apart.findIndex((w) => w.localDate === planned.localDate && w.kind === planned.kind);
    if (at < 0) continue;
    apart.splice(at, 1);
    doneIds.add(planned.id);
  }
  const tally = (rows: typeof input.plannedWorkouts) => ({
    planned: rows.length,
    done: rows.filter((p) => doneIds.has(p.id)).length,
  });
  const days = WEEKDAYS.flatMap((weekday) => {
    const isDay = (p: { localDate: string }) => isoWeekday(p.localDate) === weekday;
    const own = tally(input.plannedWorkouts.filter(isDay));
    const rest = tally(input.plannedWorkouts.filter((p) => !isDay(p)));
    return own.planned < minPlanned || rest.planned < minPlanned ? [] : [{ weekday, own, rest }];
  });
  if (days.length === 0) return NOT_ENOUGH;
  const share = (t: { planned: number; done: number }) => t.done / t.planned;
  const [day] = days
    .filter((d) => share(d.own) <= doneShare && share(d.rest) >= restShare)
    .sort((a, b) => share(a.own) - share(b.own));
  if (!day) return NOTHING;
  return ctx.find(
    {
      kind: 'plan_weekday',
      weekday: day.weekday,
      ...day.own,
      restDone: day.rest.done,
      restPlanned: day.rest.planned,
    },
    (1 - share(day.own)) / (1 - doneShare),
  );
}

function trainingChange(ctx: Context): Looked {
  const { share, minutes, minWeeks } = R.trainingChange;
  const [now = 0, ...rest] = ctx.weeks.map((monday) =>
    sum(inWeek(ctx.input.workouts, monday).map((w) => w.minutes)),
  );
  const before = rest.slice(0, R.beforeWeeks);
  // The weeks before the first workout are before the log, and its first week may be half a one
  const since = rest.slice(R.beforeWeeks).some((m) => m > 0)
    ? before
    : before.slice(
        0,
        Math.max(
          0,
          before.findLastIndex((m) => m > 0),
        ),
      );
  if (since.filter((m) => m > 0).length < minWeeks) return NOT_ENOUGH;
  const beforeMinutes = Math.round(mean(since));
  const change = Math.abs(now - beforeMinutes);
  // A week without training is not told: it may be a holiday or an illness, and would read as a reproach
  if (now === 0 || change < minutes || change < share * beforeMinutes) return NOTHING;
  return ctx.find(
    { kind: 'training_change', trainedMinutes: now, beforeMinutes },
    Math.min(change / minutes, change / (share * beforeMinutes)),
  );
}

/** Profiles whom reaching an amount of exercise is not told to (AC13). */
const NO_ACTIVITY_LEVEL: readonly SafetyFlag[] = [
  'injury',
  'high_training_load',
  'low_bmi',
  'low_target_bmi',
];

/** The same, with a condition a doctor follows: no idea about training for any of them. */
const NO_TRAINING_IDEA: readonly SafetyFlag[] = [...NO_ACTIVITY_LEVEL, 'medical_condition'];

function activityLevel(ctx: Context): Looked {
  const { adultMinutes, youthMinutes, weeks } = R.activityLevel;
  // The passages cover up to 17 years and 18 to 64
  if (ctx.age > 64) return NOT_ENOUGH;
  if (ctx.input.profile.safetyFlags.some((f) => NO_TRAINING_IDEA.includes(f))) return NOT_ENOUGH;
  // "The first time" needs a log as long as the window: before it, the range was only not logged
  if (inWeek(ctx.input.workouts, ctx.weeks[R.windowWeeks - 1]!).length === 0) return NOT_ENOUGH;
  const youth = ctx.age < 18;
  const minimum = youth ? youthMinutes : adultMinutes;
  // The range is about aerobic activity: a gym session does not count
  const aerobic = ctx.input.workouts.filter((w) => w.kind === 'sport' || w.kind === 'cardio');
  if (aerobic.length === 0) return NOT_ENOUGH;
  const perWeek = ctx.weeks.map((monday) => sum(inWeek(aerobic, monday).map((w) => w.minutes)));
  const averages = Array.from({ length: R.windowWeeks - weeks + 1 }, (_, i) =>
    Math.round(mean(perWeek.slice(i, i + weeks))),
  );
  const [averageMinutes = 0, ...earlier] = averages;
  if (averageMinutes < minimum || earlier.some((m) => m >= minimum)) return NOTHING;
  return ctx.find({ kind: 'activity_level', averageMinutes }, averageMinutes / minimum, [
    youth ? 'g-activity-05' : 'g-activity-01',
  ]);
}

// ── Food ─────────────────────────────────────────────────────────────────────────────────────────

/** The days that say how much somebody eats: logged in full and near the target. None without a target. */
function eatenDays(ctx: Context, items: WeeklyInsightsInput['mealItems']) {
  const kcal = ctx.input.targets?.kcal;
  if (!kcal) return [];
  return fullDays(items, kcal).filter((day) => dailyTotals(day).kcal >= R.minDayKcalShare * kcal);
}

function fiberKnown(items: WeeklyInsightsInput['mealItems']): boolean {
  const unknown = dailyTotals(items.filter((item) => item.nutrients.fiberG === null)).kcal;
  return unknown <= R.fiberUnknownShare * dailyTotals(items).kcal;
}

/** Protein or fibre per day logged in full, of the weeks with enough of them. */
function weeklyNutrient(ctx: Context, key: 'proteinG' | 'fiberG'): (number | null)[] {
  return ctx.weeks.map((monday) => {
    const full = eatenDays(ctx, inWeek(ctx.input.mealItems, monday));
    if (full.length < R.minFoodDays) return null;
    const items = full.flat();
    if (key === 'fiberG' && !fiberKnown(items)) return null;
    return (dailyTotals(items)[key] ?? 0) / full.length;
  });
}

function nutrientGap(
  ctx: Context,
  kind: 'protein_gap' | 'fiber_gap',
  /** From here up it is adequate, whatever the target. */
  adequateG = Infinity,
  passages: readonly string[] = [],
): Looked {
  const key = kind === 'protein_gap' ? 'proteinG' : 'fiberG';
  const share = kind === 'protein_gap' ? R.proteinGapShare : R.fiberGapShare;
  const target = ctx.input.targets?.[key];
  const pair = target ? againstBefore(weeklyNutrient(ctx, key)) : null;
  if (!target || !pair) return NOT_ENOUGH;
  const under = (value: number) => (target - Math.round(value)) / target;
  const short = pair.before.filter((v) => under(v) >= share).length;
  if (under(pair.now) < share || short < R.gapWeeksBefore) return NOTHING;
  if (Math.round(pair.now) >= adequateG) return NOTHING;
  return ctx.find(
    { kind, averageG: Math.round(pair.now), targetG: target, weeks: short + 1 },
    under(pair.now) / share,
    passages,
  );
}

/** Fibre fills: nobody with a low weight is told to have more. */
function fiberGap(ctx: Context): Looked {
  const { safetyFlags: flags } = ctx.input.profile;
  if (flags.some((f) => f === 'low_bmi' || f === 'low_target_bmi')) return NOT_ENOUGH;
  const { adult, youth } = R.fiberAdequateG;
  if (ctx.age < 18) return nutrientGap(ctx, 'fiber_gap', youth);
  // With a doctor's condition, no amount but the person's own
  const passages = flags.includes('medical_condition') ? [] : ['g-fiber-01', 'g-fiber-02'];
  return nutrientGap(ctx, 'fiber_gap', adult, passages);
}

function proteinWeekend(ctx: Context): Looked {
  if (asksShift(ctx.input.profile.week.workPattern)) return NOT_ENOUGH;
  const { share, weekendDays, otherDays } = R.proteinWeekend;
  const days = eatenDays(ctx, ctx.input.mealItems).map((items) => ({
    weekend: isoWeekday(items[0]!.localDate) >= 6,
    proteinG: dailyTotals(items).proteinG,
  }));
  const of = (weekend: boolean) => days.filter((d) => d.weekend === weekend).map((d) => d.proteinG);
  const weekend = of(true);
  const other = of(false);
  if (weekend.length < weekendDays || other.length < otherDays) return NOT_ENOUGH;
  const weekendG = Math.round(mean(weekend));
  const otherG = Math.round(mean(other));
  const less = otherG === 0 ? 0 : (otherG - weekendG) / otherG;
  if (less < share) return NOTHING;
  return ctx.find({ kind: 'protein_weekend', weekendG, otherG }, less / share);
}

// ── All together ─────────────────────────────────────────────────────────────────────────────────

const LOOKS: Record<InsightKind, (ctx: Context) => Looked> = {
  sleep_change: sleepChange,
  sleep_short: sleepShort,
  sleep_effort: sleepEffort,
  stress_sleep: stressSleep,
  stress_weekday: stressWeekday,
  plan_weekday: planWeekday,
  training_change: trainingChange,
  activity_level: activityLevel,
  // No source: the range of `g-protein-01` may already hold the average it would be shown beside
  protein_gap: (ctx) => nutrientGap(ctx, 'protein_gap'),
  protein_weekend: proteinWeekend,
  fiber_gap: fiberGap,
};

const NOT_MANAGED = { nutrition: false, training: false };

/** What the profile takes away from a fact (AC13, AC14). */
export function insightLimits(
  kind: InsightKind,
  flags: readonly SafetyFlag[],
  managed: WeeklyInsightsInput['managed'] = NOT_MANAGED,
): InsightLimit[] {
  const area = INSIGHT_AREAS[kind];
  const doctor = area === 'food' && flags.includes('medical_condition');
  const noIdea =
    doctor ||
    (area === 'food' && managed.nutrition) ||
    (area === 'training' && (managed.training || flags.some((f) => NO_TRAINING_IDEA.includes(f))));
  return [...(noIdea ? (['no_idea'] as const) : []), ...(doctor ? (['ask_doctor'] as const) : [])];
}

/**
 * Up to three facts, one per area, the furthest past its threshold first and ties in table order. One
 * shown in the last weeks waits, unless nothing else stands out (AC3).
 */
export function chooseInsights(
  found: readonly FoundInsight[],
  recentKinds: readonly InsightKind[],
): InsightPattern[] {
  const order = InsightKindSchema.options;
  const fresh = found.filter((f) => !recentKinds.includes(f.pattern.kind));
  const areas = new Set<InsightArea>();
  return [...(fresh.length > 0 ? fresh : found)]
    .sort(
      (a, b) =>
        b.strength - a.strength || order.indexOf(a.pattern.kind) - order.indexOf(b.pattern.kind),
    )
    .map((f) => f.pattern)
    .filter(({ kind }) => {
      const area = INSIGHT_AREAS[kind];
      if (areas.has(area)) return false;
      areas.add(area);
      return true;
    })
    .slice(0, R.factsMax);
}

/** Null for the profiles without a review (AC12). */
export function weeklyInsights(input: WeeklyInsightsInput): InsightsDraft | null {
  const { weekStart, profile } = input;
  if (!insightsOffered(profile.safetyFlags)) return null;
  const from = insightsFrom(weekStart);
  const sunday = addDays(weekStart, 6);
  const window = <T extends { localDate: string }>(rows: readonly T[]) =>
    rows.filter((row) => row.localDate >= from && row.localDate <= sunday);
  const windowed: WeeklyInsightsInput = {
    ...input,
    mealItems: window(input.mealItems),
    workouts: window(input.workouts),
    checkins: window(latestPerDay(input.checkins)),
    plannedWorkouts: window(input.plannedWorkouts),
  };
  const ctx: Context = {
    input: windowed,
    weeks: Array.from({ length: R.windowWeeks }, (_, i) => addDays(weekStart, -7 * i)),
    age: computeAge(profile.birthDate, sunday),
    find: (numbers, strength, passages = []) => ({
      enough: true,
      found: {
        pattern: {
          ...numbers,
          passages: passages.filter((id) => {
            const passage = knowledgePassage(id);
            return passage !== null && !isPassageWithheld(passage, profile.safetyFlags);
          }),
          limits: insightLimits(numbers.kind, profile.safetyFlags, input.managed),
        } as InsightPattern,
        strength,
      },
    }),
  };
  const looked = InsightKindSchema.options.map((kind) => ({ kind, ...LOOKS[kind](ctx) }));
  // Somebody who logs no training is not asked for it
  const trains = windowed.workouts.length > 0 || windowed.plannedWorkouts.length > 0;
  return {
    weekStart,
    patterns: chooseInsights(
      looked.flatMap((l) => l.found ?? []),
      input.recentKinds,
    ),
    missing: InsightAreaSchema.options.filter(
      (area) =>
        (area !== 'training' || trains) &&
        !looked.some((l) => INSIGHT_AREAS[l.kind] === area && l.enough),
    ),
    rulesVersion: R.version,
  };
}
