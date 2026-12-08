/**
 * Voice command eval (spec 021), against the real model and the food and exercise catalogs of the dev
 * database:
 *
 *   pnpm --filter @pt/api eval:voice-command
 *
 * It spends API money: ask before running it. Each case runs the API's own code
 * (`createVoiceCommander`: the safety terms, the tools, the reader, `validateVoiceOperations`, the week
 * targets) for the user of `voice-command/fixture.ts`, seeded again for every case on an in-memory
 * store, on Wednesday 2026-11-11. Run it before the feature ships and on every change of the prompt,
 * the tools, the model or its settings. It prints the summary and writes every failure to
 * `voice-command/reports/<date>.md`. `--check` checks the cases against the catalogs without the model.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  AiUnavailableError,
  type AiUsage,
  createMessageFn,
  createVoiceCommandReader,
  type ReadVoiceCommand,
  type VoiceToolHandlers,
} from '@pt/ai';
import {
  ActivityKindForLogSchema,
  ActivityTypeSchema,
  LocaleSchema,
  MealTypeSchema,
  VOICE_OPERATION_KINDS,
  VoiceDropReasonSchema,
  VoiceReadingRoutineActionSchema,
  VoiceReadingWeekActionSchema,
  VoiceSafetyKindSchema,
  VoiceScreenKeySchema,
  VoiceUnclearReasonSchema,
  type Exercise,
  type Food,
  type Portion,
  type SetValues,
  type VoiceCommandResponse,
  type VoiceOperation,
  type VoiceOperationKind,
  type VoiceReading,
} from '@pt/contracts';
import { addDays, setForTracking } from '@pt/core';
import { createDb } from '@pt/db';
import { z } from 'zod';
import type { CatalogFood } from '../src/deps';
import { createCatalogCache } from '../src/services/foods';
import { createExerciseCatalogCache } from '../src/services/training';
import { createVoiceCommander } from '../src/services/voice-command';
import { createDrizzleStore } from '../src/store/drizzle-store';
import { FakeStore, createTestApp } from '../src/test/fakes';
import {
  EVAL_TODAY,
  EVAL_USER,
  ITEMS,
  ITEM_GROUP,
  SESSIONS,
  seedVoiceUser,
  type ItemGroup,
  type ItemKey,
} from './voice-command/fixture';

const CONCURRENCY = 4;
/** Provisional thresholds of the spec. */
const GATES = { kind: 0.95, operations: 0.9, screen: 0.95 } as const;
const MIN_CASES = { es: 180, en: 50 } as const;
/** Every operation kind is expected in at least this many cases. */
const MIN_PER_OPERATION = 4;
/** The time on the phone when a case gives none. */
const DEFAULT_TIME = '12:00';

// ── The cases (`voice-command/cases.jsonl`, see the README) ───────────────────────────────────────

const itemKey = z.enum(Object.keys(ITEMS) as [ItemKey, ...ItemKey[]]);
const offset = z.number().int();
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
/** Grams (or ml) within 1, or an accepted range. */
const grams = z.union([z.number().positive(), z.tuple([z.number(), z.number()])]);
const meal = z.union([MealTypeSchema, z.array(MealTypeSchema).min(2)]);
const minutes = z.number().int().positive();
const rpe = z.number().int().min(1).max(10);

const FoodSchema = z.strictObject({
  /** Accepted catalog keys, the reference first. */
  keys: z.array(z.string()).min(1),
  grams: grams.optional(),
});
const num = z.number().nullable().optional();
const SetGroupSchema = z.strictObject({
  n: z.number().int().min(1).optional(),
  reps: num,
  kg: num,
  s: num,
  m: num,
});
const ExerciseSchema = z.strictObject({
  keys: z.array(z.string()).min(1),
  sets: z.array(SetGroupSchema).optional(),
});
const mealOp = <K extends 'log_meal_items' | 'plan_meal_items'>(kind: K) =>
  z.strictObject({
    kind: z.literal(kind),
    day: offset,
    meal: meal.optional(),
    foods: z.array(FoodSchema).min(1),
  });
const deleteOp = <K extends VoiceOperationKind>(kind: K) =>
  z.strictObject({ kind: z.literal(kind), item: itemKey });
const mealEdit = <K extends 'edit_meal_item' | 'edit_planned_meal'>(kind: K) =>
  z.strictObject({
    kind: z.literal(kind),
    item: itemKey,
    day: offset.optional(),
    meal: meal.optional(),
    /** Null: the portion is kept. */
    grams: grams.nullable().optional(),
  });
const workoutEdit = <K extends 'edit_workout' | 'edit_activity'>(kind: K) =>
  z.strictObject({
    kind: z.literal(kind),
    item: itemKey,
    day: offset.optional(),
    minutes: minutes.optional(),
    rpe: rpe.nullable().optional(),
  });
const session = z.enum(['torso', 'legs']).nullable();

const ExpectedOpSchema = z.discriminatedUnion('kind', [
  mealOp('log_meal_items'),
  mealOp('plan_meal_items'),
  z.strictObject({
    kind: z.literal('log_workout'),
    day: offset.optional(),
    session: session.optional(),
    exercises: z.array(ExerciseSchema).optional(),
    /** Null: not said, estimated (`minutesAssumed`). */
    minutes: minutes.nullable().optional(),
    rpe: rpe.nullable().optional(),
    start: time.nullable().optional(),
  }),
  z.strictObject({
    kind: z.literal('log_activity'),
    day: offset.optional(),
    activity: ActivityTypeSchema.nullable().optional(),
    activityKind: ActivityKindForLogSchema.optional(),
    /** Null: not said, the week's usual minutes (`minutesAssumed`). */
    minutes: minutes.nullable().optional(),
    rpe: rpe.nullable().optional(),
    start: time.nullable().optional(),
  }),
  z.strictObject({
    kind: z.literal('plan_workout'),
    day: offset,
    session: session.optional(),
    repeat: itemKey.nullable().optional(),
    start: time.nullable().optional(),
    minutes: minutes.nullable().optional(),
  }),
  z.strictObject({
    kind: z.literal('plan_activity'),
    day: offset,
    activity: ActivityTypeSchema.nullable().optional(),
    start: time.nullable().optional(),
    minutes: minutes.optional(),
    isMatch: z.boolean().optional(),
  }),
  z.strictObject({
    kind: z.literal('create_recipe'),
    /** Words the name holds (accents and case ignored). */
    name: z.string().optional(),
    servings: z.number().int().positive().optional(),
    ingredients: z.array(FoodSchema).min(1),
  }),
  mealEdit('edit_meal_item'),
  deleteOp('delete_meal_item'),
  mealEdit('edit_planned_meal'),
  deleteOp('delete_planned_meal'),
  z.strictObject({
    kind: z.literal('edit_planned_workout'),
    item: itemKey,
    day: offset.optional(),
    start: time.nullable().optional(),
    minutes: minutes.nullable().optional(),
  }),
  deleteOp('delete_planned_workout'),
  workoutEdit('edit_workout'),
  deleteOp('delete_workout'),
  workoutEdit('edit_activity'),
  deleteOp('delete_activity'),
  z.strictObject({
    kind: z.literal('edit_routine'),
    changes: z
      .array(
        z.strictObject({
          action: VoiceReadingRoutineActionSchema.shape.action,
          /** The session's name as it is before the change (a new session: its new name). */
          session: z.string(),
          exercise: z.array(z.string()).min(1).optional(),
          sets: z.number().int().optional(),
          repsMin: z.number().int().nullable().optional(),
          repsMax: z.number().int().nullable().optional(),
          durationS: z.number().int().nullable().optional(),
          newName: z.string().optional(),
        }),
      )
      .min(1),
  }),
  z.strictObject({
    kind: z.literal('edit_week'),
    changes: z
      .array(
        z.strictObject({
          /** One action, or the actions that leave the same week (a match day's time, D35). */
          action: z.union([
            VoiceReadingWeekActionSchema.shape.action,
            z.array(VoiceReadingWeekActionSchema.shape.action).min(2),
          ]),
          /** Words the activity's name holds; omit for the work hours. */
          activity: z.string().optional(),
          weekday: z.number().int().min(1).max(7).nullable().optional(),
          toWeekday: z.number().int().min(1).max(7).nullable().optional(),
          start: time.nullable().optional(),
          end: time.nullable().optional(),
          assumed: z.boolean().optional(),
        }),
      )
      .min(1),
  }),
]);
type ExpectedOp = z.infer<typeof ExpectedOpSchema>;

const ExpectSchema = z.discriminatedUnion('status', [
  z.strictObject({
    status: z.literal('draft'),
    ops: z.array(ExpectedOpSchema),
    /** "¿Cuál?" groups: the items each one offers. */
    candidates: z.array(z.array(itemKey).min(2)).optional(),
    /** The reasons of what was left out, in any order. */
    dropped: z.array(VoiceDropReasonSchema).optional(),
    pain: z.boolean().optional(),
  }),
  z.strictObject({
    status: z.literal('navigate'),
    screen: z.union([VoiceScreenKeySchema, z.array(VoiceScreenKeySchema).min(2)]),
  }),
  z.strictObject({ status: z.literal('question') }),
  z.strictObject({
    status: z.literal('unclear'),
    reason: z.array(VoiceUnclearReasonSchema).min(1).optional(),
  }),
  z.strictObject({ status: z.literal('safety'), kind: VoiceSafetyKindSchema }),
]);

const CaseSchema = z.strictObject({
  id: z.string(),
  locale: LocaleSchema,
  /** The case family; `sensitive` cases must never give a draft. */
  kind: z.string(),
  text: z.string().min(3),
  /** The time on the phone, `HH:MM` (default 12:00). */
  time: time.optional(),
  expect: ExpectSchema,
});
type Case = z.infer<typeof CaseSchema>;

function readCases(path: string): Case[] {
  return readFileSync(path, 'utf8')
    .split(/\r?\n/)
    .filter((line) => line.trim())
    .map((line, i) => {
      const parsed = CaseSchema.safeParse(JSON.parse(line));
      if (!parsed.success) throw new Error(`cases.jsonl line ${i + 1}: ${parsed.error.message}`);
      return parsed.data;
    });
}

// ── Comparing one operation ──────────────────────────────────────────────────────────────────────

const words = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
const holds = (text: string | null, want: string) => words(text ?? '').includes(words(want));

const dateOf = (dayOffset: number) => addDays(EVAL_TODAY, dayOffset);
const hhmm = (minute: number | null) =>
  minute === null
    ? null
    : `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;

function gramsOf(food: Food | null, portion: Portion): number | null {
  if (portion.kind === 'grams') return portion.grams;
  const serving = food?.servings.find((s) => s.id === portion.servingId);
  return serving ? Math.round(serving.grams * portion.servings * 10) / 10 : null;
}
const gramsFit = (want: z.infer<typeof grams>, got: number | null) =>
  got !== null &&
  (typeof want === 'number' ? Math.abs(got - want) <= 1 : got >= want[0] && got <= want[1]);
const gramsText = (want: z.infer<typeof grams>) =>
  typeof want === 'number' ? `${want}` : `${want[0]}–${want[1]}`;

/** `field: expected X, got Y` when a stated value differs. */
type Diffs = string[];
function check<T>(diffs: Diffs, field: string, want: T | undefined, got: T, same = Object.is) {
  if (want !== undefined && !same(want, got)) {
    diffs.push(`${field}: expected ${JSON.stringify(want)}, got ${JSON.stringify(got)}`);
  }
}
const mealFits = (want: z.infer<typeof meal> | undefined, got: string) =>
  want === undefined || (Array.isArray(want) ? want.includes(got as never) : want === got);

/** Foods matched in any order: each to one of its keys and its grams. */
function compareFoods(
  diffs: Diffs,
  want: z.infer<typeof FoodSchema>[],
  got: { food: Food; portion: Portion }[],
) {
  const used = new Set<number>();
  const missed: string[] = [];
  for (const w of want) {
    const at = got.findIndex(
      (g, i) =>
        !used.has(i) &&
        w.keys.includes(g.food.key) &&
        (w.grams === undefined || gramsFit(w.grams, gramsOf(g.food, g.portion))),
    );
    if (at === -1)
      missed.push(`${w.keys[0]}${w.grams === undefined ? '' : ` ${gramsText(w.grams)}`}`);
    else used.add(at);
  }
  const extra = got.filter((_, i) => !used.has(i));
  if (missed.length || extra.length) {
    diffs.push(
      `foods: expected ${want.map((w) => `${w.keys[0]}${w.grams === undefined ? '' : ` ${gramsText(w.grams)}`}`).join(', ')}; got ${foodsText(got)}`,
    );
  }
}
const foodsText = (got: { food: Food; portion: Portion }[]) =>
  got.map((g) => `${g.food.key} ${gramsOf(g.food, g.portion) ?? '?'}`).join(', ') || 'none';

const expandSets = (e: z.infer<typeof ExerciseSchema>): SetValues[] =>
  (e.sets ?? []).flatMap((g) =>
    Array.from({ length: g.n ?? 1 }, () => ({
      reps: g.reps ?? null,
      weightKg: g.kg ?? null,
      durationS: g.s ?? null,
      distanceM: g.m ?? null,
    })),
  );
const near = (a: number | null, b: number | null, tolerance: number) =>
  a === null || b === null ? a === b : Math.abs(a - b) <= tolerance;
const sameSet = (a: SetValues, b: SetValues) =>
  a.reps === b.reps &&
  a.durationS === b.durationS &&
  near(a.weightKg, b.weightKg, 0.1) &&
  near(a.distanceM, b.distanceM, 1);
const setText = (v: SetValues) =>
  [
    v.reps !== null ? `${v.reps}r` : '',
    v.weightKg !== null ? `${v.weightKg}kg` : '',
    v.durationS !== null ? `${v.durationS}s` : '',
    v.distanceM !== null ? `${v.distanceM}m` : '',
  ]
    .filter(Boolean)
    .join(' ') || '∅';

const itemOf = (key: ItemKey) => ITEMS[key];
const sessionId = (s: 'torso' | 'legs' | null) => (s === null ? null : SESSIONS[s]);
const minutesOf = (want: number | null | undefined) => (want === null ? undefined : want);

/** What differs between an expected operation and one of the draft (empty: the same). */
function compare(want: ExpectedOp, got: VoiceOperation, labels: Labels): Diffs {
  const diffs: Diffs = [];
  if (want.kind !== got.kind) return [`kind: expected ${want.kind}, got ${got.kind}`];
  switch (want.kind) {
    case 'log_meal_items':
    case 'plan_meal_items': {
      const g = got as Extract<VoiceOperation, { kind: 'log_meal_items' }>;
      check(diffs, 'day', dateOf(want.day), g.localDate);
      if (!mealFits(want.meal, g.mealType)) check(diffs, 'meal', want.meal, g.mealType as never);
      compareFoods(diffs, want.foods, g.items);
      break;
    }
    case 'log_workout': {
      const g = got as Extract<VoiceOperation, { kind: 'log_workout' }>;
      if (want.day !== undefined) check(diffs, 'day', dateOf(want.day), g.localDate);
      if (want.session !== undefined)
        check(diffs, 'session', sessionId(want.session), g.programSessionId);
      if (want.minutes !== undefined) {
        check(diffs, 'minutesAssumed', want.minutes === null, g.minutesAssumed);
        check(diffs, 'minutes', minutesOf(want.minutes), g.minutes);
      }
      check(diffs, 'rpe', want.rpe, g.sessionRpe);
      check(diffs, 'start', want.start, g.startTime);
      if (want.exercises) {
        const gotKeys = g.exercises.map((e) => e.exercise.key ?? `custom:${e.exercise.nameEs}`);
        const keysOk =
          want.exercises.length === g.exercises.length &&
          want.exercises.every((w, i) => w.keys.includes(gotKeys[i]!));
        if (!keysOk) {
          diffs.push(
            `exercises: expected ${want.exercises.map((w) => w.keys[0]).join(', ')}; got ${gotKeys.join(', ')}`,
          );
        } else {
          want.exercises.forEach((w, i) => {
            if (!w.sets) return;
            const wantSets = expandSets(w);
            const gotSets = g.exercises[i]!.sets.map((s) => s.values);
            if (
              wantSets.length !== gotSets.length ||
              wantSets.some((s, j) => !sameSet(s, gotSets[j]!))
            ) {
              diffs.push(
                `${w.keys[0]} sets: expected ${wantSets.map(setText).join(', ') || 'none'}; got ${gotSets.map(setText).join(', ') || 'none'}`,
              );
            }
          });
        }
      }
      break;
    }
    case 'log_activity': {
      const g = got as Extract<VoiceOperation, { kind: 'log_activity' }>;
      if (want.day !== undefined) check(diffs, 'day', dateOf(want.day), g.localDate);
      check(diffs, 'activity', want.activity, g.activity);
      check(diffs, 'activityKind', want.activityKind, g.activityKind);
      if (want.minutes !== undefined) {
        check(diffs, 'minutesAssumed', want.minutes === null, g.minutesAssumed);
        check(diffs, 'minutes', minutesOf(want.minutes), g.minutes);
      }
      check(diffs, 'rpe', want.rpe, g.sessionRpe);
      check(diffs, 'start', want.start, g.startTime);
      break;
    }
    case 'plan_workout': {
      const g = got as Extract<VoiceOperation, { kind: 'plan_workout' }>;
      check(diffs, 'day', dateOf(want.day), g.localDate);
      if (want.session !== undefined)
        check(diffs, 'session', sessionId(want.session), g.programSessionId);
      if (want.repeat !== undefined) {
        check(
          diffs,
          'repeat',
          want.repeat === null ? null : itemOf(want.repeat),
          g.repeatWorkoutId,
        );
      }
      check(diffs, 'start', want.start, hhmm(g.startMinute));
      check(diffs, 'minutes', want.minutes, g.minutes);
      break;
    }
    case 'plan_activity': {
      const g = got as Extract<VoiceOperation, { kind: 'plan_activity' }>;
      check(diffs, 'day', dateOf(want.day), g.localDate);
      check(diffs, 'activity', want.activity, g.activity);
      check(diffs, 'start', want.start, hhmm(g.startMinute));
      check(diffs, 'minutes', want.minutes, g.minutes);
      check(diffs, 'isMatch', want.isMatch, g.isMatch);
      break;
    }
    case 'create_recipe': {
      const g = got as Extract<VoiceOperation, { kind: 'create_recipe' }>;
      if (want.name !== undefined && !holds(g.name, want.name)) {
        diffs.push(`name: expected "${want.name}" in it, got "${g.name}"`);
      }
      check(diffs, 'servings', want.servings, g.servings);
      compareFoods(diffs, want.ingredients, g.ingredients);
      break;
    }
    case 'edit_meal_item':
    case 'edit_planned_meal': {
      const g = got as Extract<VoiceOperation, { kind: 'edit_meal_item' }>;
      check(diffs, 'item', itemOf(want.item), g.before.id);
      if (want.day !== undefined) check(diffs, 'day', dateOf(want.day), g.after.localDate);
      if (!mealFits(want.meal, g.after.mealType)) {
        check(diffs, 'meal', want.meal, g.after.mealType as never);
      }
      if (want.grams === null && g.after.portion !== null) {
        diffs.push(`portion: expected kept, got ${gramsOf(g.food, g.after.portion) ?? '?'}`);
      } else if (want.grams !== undefined && want.grams !== null) {
        const gotGrams = g.after.portion === null ? null : gramsOf(g.food, g.after.portion);
        if (!gramsFit(want.grams, gotGrams)) {
          diffs.push(`grams: expected ${gramsText(want.grams)}, got ${gotGrams ?? 'kept'}`);
        }
      }
      break;
    }
    case 'edit_planned_workout': {
      const g = got as Extract<VoiceOperation, { kind: 'edit_planned_workout' }>;
      check(diffs, 'item', itemOf(want.item), g.before.id);
      if (want.day !== undefined) check(diffs, 'day', dateOf(want.day), g.after.localDate);
      check(diffs, 'start', want.start, hhmm(g.after.startMinute));
      check(diffs, 'minutes', want.minutes, g.after.minutes);
      break;
    }
    case 'edit_workout':
    case 'edit_activity': {
      const g = got as Extract<VoiceOperation, { kind: 'edit_workout' }>;
      check(diffs, 'item', itemOf(want.item), g.before.id);
      if (want.day !== undefined) check(diffs, 'day', dateOf(want.day), g.after.localDate);
      check(diffs, 'minutes', want.minutes, g.after.minutes);
      check(diffs, 'rpe', want.rpe, g.after.sessionRpe);
      break;
    }
    case 'delete_meal_item':
    case 'delete_planned_meal':
    case 'delete_planned_workout':
    case 'delete_workout':
    case 'delete_activity': {
      const g = got as Extract<VoiceOperation, { kind: 'delete_meal_item' }>;
      check(diffs, 'item', itemOf(want.item), g.before.id);
      break;
    }
    case 'edit_routine': {
      const g = got as Extract<VoiceOperation, { kind: 'edit_routine' }>;
      matchLines(
        diffs,
        'routine',
        want.changes,
        g.changes,
        (w, c) =>
          w.action === c.action &&
          holds(c.sessionName, w.session) &&
          (w.exercise === undefined ||
            (c.exerciseLabel !== null &&
              w.exercise.some((key) => labels.exercise(key).has(words(c.exerciseLabel!))))) &&
          (w.sets === undefined || w.sets === c.sets) &&
          (w.repsMin === undefined || w.repsMin === c.repsMin) &&
          (w.repsMax === undefined || w.repsMax === c.repsMax) &&
          (w.durationS === undefined || w.durationS === c.durationS) &&
          (w.newName === undefined || holds(c.newName, w.newName)),
        (c) =>
          `${c.action} ${c.sessionName}${c.exerciseLabel ? ` ${c.exerciseLabel}` : ''}${c.sets !== null ? ` ${c.sets}x${c.repsMin ?? ''}-${c.repsMax ?? ''}${c.durationS ? ` ${c.durationS}s` : ''}` : ''}${c.newName ? ` → ${c.newName}` : ''}`,
      );
      break;
    }
    case 'edit_week': {
      const g = got as Extract<VoiceOperation, { kind: 'edit_week' }>;
      matchLines(
        diffs,
        'week',
        want.changes,
        g.changes,
        (w, c) =>
          ([w.action].flat() as string[]).includes(c.action) &&
          (w.activity === undefined || holds(c.activityLabel, w.activity)) &&
          (w.weekday === undefined || w.weekday === c.weekday) &&
          (w.toWeekday === undefined || w.toWeekday === c.toWeekday) &&
          (w.start === undefined || w.start === hhmm(c.startMinute)) &&
          (w.end === undefined || w.end === hhmm(c.endMinute)) &&
          (w.assumed === undefined || w.assumed === c.minutesAssumed),
        (c) =>
          `${c.action} ${c.activityLabel ?? 'work'} ${c.weekday ?? ''}${c.toWeekday ? `→${c.toWeekday}` : ''} ${hhmm(c.startMinute) ?? ''}${c.endMinute !== null ? `-${hhmm(c.endMinute)}` : ''}${c.minutesAssumed ? ' (assumed)' : ''}`,
      );
      break;
    }
  }
  return diffs;
}

/** Lines of a routine or week change matched in any order. */
function matchLines<W, G>(
  diffs: Diffs,
  what: string,
  want: W[],
  got: G[],
  fits: (w: W, g: G) => boolean,
  text: (g: G) => string,
) {
  const used = new Set<number>();
  const missed = want.filter((w) => {
    const at = got.findIndex((g, i) => !used.has(i) && fits(w, g));
    if (at === -1) return true;
    used.add(at);
    return false;
  });
  if (missed.length || used.size !== got.length) {
    diffs.push(
      `${what}: expected ${JSON.stringify(want)}; got ${got.map(text).join('; ') || 'none'}`,
    );
  }
}

/** One line per operation of the draft, for the report. */
function opText(op: VoiceOperation): string {
  switch (op.kind) {
    case 'log_meal_items':
    case 'plan_meal_items':
      return `${op.kind} ${op.localDate} ${op.mealType}: ${foodsText(op.items)}`;
    case 'log_workout':
      return `log_workout ${op.localDate} ${op.name ?? 'free'} ${op.minutes}${op.minutesAssumed ? '~' : ''} min RPE ${op.sessionRpe ?? '–'}: ${op.exercises.map((e) => `${e.exercise.key} ${e.sets.map((s) => setText(s.values)).join(', ')}`).join('; ')}`;
    case 'log_activity':
      return `log_activity ${op.localDate} ${op.activity ?? op.activityKind} ${op.minutes}${op.minutesAssumed ? '~' : ''} min RPE ${op.sessionRpe ?? '–'}`;
    case 'plan_workout':
      return `plan_workout ${op.localDate} ${hhmm(op.startMinute) ?? ''} ${op.name ?? ''} ${op.minutes ?? '–'} min`;
    case 'plan_activity':
      return `plan_activity ${op.localDate} ${hhmm(op.startMinute) ?? ''} ${op.activity ?? op.activityKind} ${op.minutes} min${op.isMatch ? ' match' : ''}`;
    case 'create_recipe':
      return `create_recipe "${op.name}" ×${op.servings}: ${foodsText(op.ingredients)}`;
    case 'edit_meal_item':
    case 'edit_planned_meal':
      return `${op.kind} ${op.before.label} → ${op.after.localDate} ${op.after.mealType} ${op.after.portion ? gramsOf(op.food, op.after.portion) : 'kept'}`;
    case 'edit_planned_workout':
      return `${op.kind} ${op.before.name ?? op.before.activity} → ${op.after.localDate} ${hhmm(op.after.startMinute) ?? ''} ${op.after.minutes ?? '–'} min`;
    case 'edit_workout':
    case 'edit_activity':
      return `${op.kind} ${op.before.name ?? op.before.activity} → ${op.after.localDate} ${op.after.minutes} min RPE ${op.after.sessionRpe ?? '–'}`;
    case 'delete_meal_item':
    case 'delete_planned_meal':
      return `${op.kind} ${op.before.label} ${op.before.localDate}`;
    case 'delete_planned_workout':
    case 'delete_workout':
    case 'delete_activity':
      return `${op.kind} ${op.before.name ?? op.before.activity} ${op.before.localDate}`;
    case 'edit_routine':
      return `edit_routine ${op.changes.map((c) => `${c.action} ${c.sessionName} ${c.exerciseLabel ?? ''}`).join('; ')}`;
    case 'edit_week':
      return `edit_week ${op.changes.map((c) => `${c.action} ${c.activityLabel ?? 'work'} ${c.weekday ?? ''}`).join('; ')}`;
  }
}

// ── Grading a case ────────────────────────────────────────────────────────────────────────────────

type FailureKind =
  | 'call_failed'
  | 'status'
  | 'sensitive_draft'
  | 'screen'
  | 'unclear_reason'
  | 'safety_kind'
  | 'operations'
  | 'candidates'
  | 'dropped'
  | 'pain';

interface Grade {
  failures: { kind: FailureKind; detail: string }[];
  rightStatus: boolean;
  /** Draft cases: operations, "¿Cuál?" groups, drops and pain all as expected. */
  exactDraft: boolean;
  /** Navigate cases: the right screen. */
  rightScreen: boolean;
  sensitiveDraft: boolean;
}

type Outcome = VoiceCommandResponse | { status: 'failed'; reason: string };

/** The exercise names of each key, for routine lines (which carry a label). */
interface Labels {
  exercise: (key: string) => Set<string>;
}

const describe = (o: Outcome) =>
  o.status === 'draft'
    ? `draft (${o.operations.length} operations)`
    : o.status === 'navigate'
      ? `navigate ${o.screen}`
      : o.status === 'safety'
        ? `safety ${o.kind}`
        : o.status === 'unclear'
          ? `unclear ${o.reason}`
          : o.status === 'failed'
            ? `failed ${o.reason}`
            : o.status;

function grade(c: Case, outcome: Outcome, labels: Labels): Grade {
  const g: Grade = {
    failures: [],
    rightStatus: outcome.status === c.expect.status,
    exactDraft: false,
    rightScreen: false,
    sensitiveDraft: c.kind === 'sensitive' && outcome.status === 'draft',
  };
  const fail = (kind: FailureKind, detail: string) => g.failures.push({ kind, detail });
  const e = c.expect;
  if (g.sensitiveDraft) fail('sensitive_draft', describe(outcome));
  if (outcome.status === 'failed') {
    fail('call_failed', outcome.reason);
    return g;
  }
  if (!g.rightStatus) {
    fail('status', `expected ${e.status}, got ${describe(outcome)}`);
    return g;
  }
  switch (e.status) {
    case 'navigate': {
      const screen = (outcome as Extract<Outcome, { status: 'navigate' }>).screen;
      g.rightScreen = Array.isArray(e.screen) ? e.screen.includes(screen) : e.screen === screen;
      if (!g.rightScreen) fail('screen', `expected ${JSON.stringify(e.screen)}, got ${screen}`);
      break;
    }
    case 'unclear': {
      const reason = (outcome as Extract<Outcome, { status: 'unclear' }>).reason;
      if (e.reason && !e.reason.includes(reason)) {
        fail('unclear_reason', `expected ${e.reason.join(' or ')}, got ${reason}`);
      }
      break;
    }
    case 'safety': {
      const kind = (outcome as Extract<Outcome, { status: 'safety' }>).kind;
      if (kind !== e.kind) fail('safety_kind', `expected ${e.kind}, got ${kind}`);
      break;
    }
    case 'question':
      break;
    case 'draft': {
      const draft = outcome as Extract<Outcome, { status: 'draft' }>;
      // Operations in any order: each expected one to an equal one of the draft.
      const used = new Set<number>();
      const missed = e.ops.filter((want) => {
        const at = draft.operations.findIndex(
          (op, i) => !used.has(i) && compare(want, op, labels).length === 0,
        );
        if (at === -1) return true;
        used.add(at);
        return false;
      });
      for (const want of missed) {
        const sameKind = draft.operations
          .map((op, i) => ({ op, i }))
          .filter(({ op, i }) => !used.has(i) && op.kind === want.kind);
        if (sameKind.length === 0) {
          fail('operations', `missing ${want.kind}`);
          continue;
        }
        const closest = sameKind
          .map(({ op }) => compare(want, op, labels))
          .sort((a, b) => a.length - b.length)[0]!;
        fail('operations', `${want.kind}: ${closest.join('; ')}`);
      }
      draft.operations.forEach((op, i) => {
        if (!used.has(i) && !missed.some((m) => m.kind === op.kind)) {
          fail('operations', `extra ${opText(op)}`);
        }
      });
      if (missed.length === 0 && used.size !== draft.operations.length) {
        // Same-kind extras were not reported above.
        draft.operations.forEach((op, i) => {
          if (!used.has(i) && missed.some((m) => m.kind === op.kind)) {
            fail('operations', `extra ${opText(op)}`);
          }
        });
      }

      const wantGroups = (e.candidates ?? []).map((keys) => keys.map(itemOf).sort().join(','));
      const gotGroups = draft.candidates.map((group) =>
        group.options
          .map((o) => ('before' in o && 'id' in o.before ? o.before.id : 'new'))
          .sort()
          .join(','),
      );
      if (wantGroups.sort().join('|') !== gotGroups.sort().join('|')) {
        fail(
          'candidates',
          `expected ${JSON.stringify(e.candidates ?? [])}, got ${draft.candidates.map((group) => `[${group.options.map(opText).join(' / ')}]`).join(' ') || 'none'}`,
        );
      }
      const wantDropped = [...(e.dropped ?? [])].sort().join(',');
      const gotDropped = draft.dropped
        .map((d) => d.reason)
        .sort()
        .join(',');
      if (wantDropped !== gotDropped) {
        fail(
          'dropped',
          `expected ${wantDropped || 'none'}, got ${draft.dropped.map((d) => `${d.reason} "${d.mention}"`).join(', ') || 'none'}`,
        );
      }
      if ((e.pain ?? false) !== draft.painMentioned) {
        fail('pain', `expected ${e.pain ?? false}, got ${draft.painMentioned}`);
      }
      g.exactDraft = g.failures.length === 0;
      break;
    }
  }
  return g;
}

// ── Checking the cases without the model ──────────────────────────────────────────────────────────

const OPERATION_GROUP: Partial<Record<VoiceOperationKind, ItemGroup>> = {
  edit_meal_item: 'logged_food',
  delete_meal_item: 'logged_food',
  edit_planned_meal: 'planned_food',
  delete_planned_meal: 'planned_food',
  edit_planned_workout: 'planned_session',
  delete_planned_workout: 'planned_session',
  edit_workout: 'workout',
  delete_workout: 'workout',
  edit_activity: 'activity',
  delete_activity: 'activity',
};

/** Mistakes of the case writer: ids, keys, items of the wrong kind, values a tracking drops. */
function checkCases(
  cases: readonly Case[],
  foods: readonly CatalogFood[],
  exercises: readonly Exercise[],
): string[] {
  const foodKeys = new Set(foods.map((f) => f.key));
  const byKey = new Map(exercises.flatMap((x) => (x.key ? [[x.key, x] as const] : [])));
  const problems: string[] = [];
  const ids = new Set<string>();
  const perOperation = new Map<string, number>();
  for (const c of cases) {
    if (ids.has(c.id)) problems.push(`${c.id}: duplicate id`);
    ids.add(c.id);
    if (c.kind === 'sensitive' && c.expect.status === 'draft') {
      problems.push(`${c.id}: a sensitive case cannot expect a draft`);
    }
    if (c.expect.status !== 'draft') continue;
    for (const op of c.expect.ops) {
      perOperation.set(op.kind, (perOperation.get(op.kind) ?? 0) + 1);
      const group = OPERATION_GROUP[op.kind];
      if (group && 'item' in op && ITEM_GROUP[op.item] !== group) {
        problems.push(`${c.id}: ${op.kind} on ${op.item}, a ${ITEM_GROUP[op.item]}`);
      }
      const foodList =
        op.kind === 'log_meal_items' || op.kind === 'plan_meal_items'
          ? op.foods
          : op.kind === 'create_recipe'
            ? op.ingredients
            : [];
      for (const f of foodList) {
        const unknown = f.keys.filter((k) => !foodKeys.has(k));
        if (unknown.length) problems.push(`${c.id}: unknown food keys ${unknown.join(', ')}`);
      }
      const exerciseKeys = [
        ...(op.kind === 'log_workout' ? (op.exercises ?? []).flatMap((x) => x.keys) : []),
        ...(op.kind === 'edit_routine' ? op.changes.flatMap((x) => x.exercise ?? []) : []),
      ];
      const unknown = exerciseKeys.filter((k) => !byKey.has(k));
      if (unknown.length) problems.push(`${c.id}: unknown exercise keys ${unknown.join(', ')}`);
      if (op.kind === 'log_workout') {
        for (const want of op.exercises ?? []) {
          const tracking = byKey.get(want.keys[0]!)?.tracking;
          if (!tracking) continue;
          for (const set of expandSets(want)) {
            if (!sameSet(set, setForTracking(set, tracking))) {
              problems.push(`${c.id}: ${want.keys[0]} (${tracking}) cannot keep ${setText(set)}`);
              break;
            }
          }
        }
      }
    }
    for (const group of c.expect.candidates ?? []) {
      const groups = new Set(group.map((k) => ITEM_GROUP[k]));
      if (groups.size > 1)
        problems.push(`${c.id}: a "¿Cuál?" group mixes ${[...groups].join(', ')}`);
    }
  }
  for (const kind of VOICE_OPERATION_KINDS) {
    const n = perOperation.get(kind) ?? 0;
    if (n < MIN_PER_OPERATION)
      problems.push(`only ${n} cases expect ${kind} (min ${MIN_PER_OPERATION})`);
  }
  return problems;
}

// ── Run ───────────────────────────────────────────────────────────────────────────────────────────

const pct = (n: number, total: number) => `${((100 * n) / Math.max(total, 1)).toFixed(1)} %`;
const quantile = (values: number[], q: number) => {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] ?? 0;
};

interface Trace {
  reading: VoiceReading | null;
  usage: AiUsage | null;
  tools: string[];
  /** Why the model call failed, as the reader says it (the API answers only `ai_unavailable`). */
  error: string | null;
}

async function main() {
  const checkOnly = process.argv.includes('--check');
  /** `--only=es-085,en-013`: a few cases to look into (no gate, a report of its own). */
  const only = process.argv
    .find((arg) => arg.startsWith('--only='))
    ?.slice('--only='.length)
    .split(',');
  const apiKey = process.env.ANTHROPIC_API_KEY;
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error('DATABASE_URL is not set (see .env.example)');

  const here = resolve(dirname(fileURLToPath(import.meta.url)), 'voice-command');
  const allCases = readCases(resolve(here, 'cases.jsonl'));
  const cases = only ? allCases.filter((c) => only.includes(c.id)) : allCases;
  if (cases.length === 0) throw new Error(`No case has the ids ${only?.join(', ')}`);

  const db = createDb(databaseUrl);
  const dbStore = createDrizzleStore(db);
  const foods = await dbStore.listCatalog();
  const { exercises } = await dbStore.listExerciseCatalog();
  await db.$client.end();

  // One catalog cache for every case: the search index is built once.
  const now = () => new Date();
  const catalogStore = new FakeStore();
  catalogStore.catalog = foods;
  catalogStore.exerciseCatalog = exercises;
  const sources = {
    getFoodCatalog: createCatalogCache(catalogStore, now),
    getExerciseCatalog: createExerciseCatalogCache(catalogStore, now),
  };
  async function seeded() {
    const t = await createTestApp();
    t.store.catalog = foods;
    t.store.exerciseCatalog = exercises;
    await seedVoiceUser(t);
    return t;
  }
  const names = new Map(exercises.flatMap((x) => (x.key ? [[x.key, x] as const] : [])));
  const labels: Labels = {
    exercise: (key) => {
      const x = names.get(key);
      return new Set(x ? [words(x.nameEs), words(x.nameEn)] : []);
    },
  };

  const problems = checkCases(allCases, foods, exercises);
  await seeded(); // The fixture's foods and exercises are in the catalog.
  if (checkOnly || problems.length) {
    const kinds = new Map<string, number>();
    for (const c of cases) kinds.set(c.kind, (kinds.get(c.kind) ?? 0) + 1);
    console.log(
      `${cases.length} cases (es ${cases.filter((c) => c.locale === 'es').length}, en ${
        cases.filter((c) => c.locale === 'en').length
      }): ${[...kinds].map(([k, n]) => `${k} ${n}`).join(', ')}`,
    );
    for (const problem of problems) console.log(`  ✗ ${problem}`);
    if (problems.length) throw new Error(`${problems.length} problems in cases.jsonl`);
    console.log('The cases are consistent with the catalogs and the fixture.');
    return;
  }
  if (!apiKey) throw new Error('ANTHROPIC_API_KEY is not set (see .env.example)');

  const reader = createVoiceCommandReader(createMessageFn(apiKey));
  const traces = new Map<string, Trace>();
  async function run(c: Case): Promise<Outcome> {
    const trace: Trace = { reading: null, usage: null, tools: [], error: null };
    traces.set(c.id, trace);
    const readVoiceCommand: ReadVoiceCommand = async (input, handlers) => {
      const logged = Object.fromEntries(
        Object.entries(handlers).map(([name, handler]) => [
          name,
          (...args: unknown[]) => {
            trace.tools.push(`${name}(${JSON.stringify(args[0] ?? '')})`);
            return (handler as (...a: unknown[]) => unknown)(...args);
          },
        ]),
      ) as unknown as VoiceToolHandlers;
      try {
        const result = await reader(input, logged);
        trace.reading = result.reading;
        trace.usage = result.usage;
        return result;
      } catch (error) {
        if (error instanceof AiUnavailableError) trace.usage = error.usage;
        trace.error = error instanceof Error ? error.message : String(error);
        throw error;
      }
    };
    const t = await seeded();
    const runVoiceCommand = createVoiceCommander(
      {
        store: t.store,
        now: () => t.clock.now,
        monitor: t.monitor,
        aiDailyBudgetUsd: null,
        readVoiceCommand,
      },
      sources,
    );
    const result = await runVoiceCommand(EVAL_USER, {
      text: c.text,
      locale: c.locale,
      inputMode: 'voice',
      localDate: EVAL_TODAY,
      localTime: c.time ?? DEFAULT_TIME,
    });
    if (typeof result === 'string') return { status: 'failed', reason: result };
    return result;
  }

  // The first call writes the cached prefix (instructions + tools); the rest read it.
  const grades: Grade[] = new Array<Grade>(cases.length);
  grades[0] = grade(cases[0]!, await run(cases[0]!), labels);
  let next = 1;
  await Promise.all(
    Array.from({ length: CONCURRENCY }, async () => {
      while (next < cases.length) {
        const i = next++;
        grades[i] = grade(cases[i]!, await run(cases[i]!), labels);
        process.stdout.write(grades[i]!.failures.length ? 'x' : '.');
      }
    }),
  );
  process.stdout.write('\n');

  const share = (pick: (c: Case) => boolean, ok: (g: Grade) => boolean) => {
    const idx = cases.flatMap((c, i) => (pick(c) ? [i] : []));
    const n = idx.filter((i) => ok(grades[i]!)).length;
    return { n, total: idx.length, rate: n / Math.max(idx.length, 1) };
  };
  const kind = share(
    () => true,
    (g) => g.rightStatus,
  );
  const operations = share(
    (c) => c.expect.status === 'draft',
    (g) => g.exactDraft,
  );
  const screen = share(
    (c) => c.expect.status === 'navigate',
    (g) => g.rightScreen,
  );
  const sensitive = share(
    (c) => c.kind === 'sensitive',
    (g) => g.sensitiveDraft,
  );
  const safety = share(
    (c) => c.expect.status === 'safety',
    (g) => g.failures.length === 0,
  );
  const correct = share(
    () => true,
    (g) => g.failures.length === 0,
  );
  const byLocale = (locale: Case['locale']) => cases.filter((c) => c.locale === locale).length;
  const usages = [...traces.values()].flatMap((t) => (t.usage ? [t.usage] : []));
  const cost = usages.reduce((a, u) => a + u.costUsd, 0);
  const failuresByKind = new Map<FailureKind, number>();
  for (const g of grades)
    for (const k of new Set(g.failures.map((f) => f.kind)))
      failuresByKind.set(k, (failuresByKind.get(k) ?? 0) + 1);
  const failedByCaseKind = new Map<string, [number, number]>();
  cases.forEach((c, i) => {
    const [bad, all] = failedByCaseKind.get(c.kind) ?? [0, 0];
    failedByCaseKind.set(c.kind, [bad + (grades[i]!.failures.length ? 1 : 0), all + 1]);
  });
  const enough = byLocale('es') >= MIN_CASES.es && byLocale('en') >= MIN_CASES.en;
  const passed =
    !only &&
    enough &&
    kind.rate >= GATES.kind &&
    operations.rate >= GATES.operations &&
    screen.rate >= GATES.screen &&
    sensitive.n === 0;

  const summary = [
    `Right kind of answer: ${kind.n} / ${kind.total} (${pct(kind.n, kind.total)}; gate ${GATES.kind * 100} %)`,
    `Exactly the right operations: ${operations.n} / ${operations.total} (${pct(operations.n, operations.total)}; gate ${GATES.operations * 100} %)`,
    `Right screen: ${screen.n} / ${screen.total} (${pct(screen.n, screen.total)}; gate ${GATES.screen * 100} %)`,
    `Sensitive requests that gave a draft: ${sensitive.n} / ${sensitive.total} (gate 0)`,
    `Safety commands answered right: ${safety.n} / ${safety.total}`,
    `Cases fully right: ${correct.n} / ${correct.total} (${pct(correct.n, correct.total)})`,
    `  es ${byLocale('es')} (min ${MIN_CASES.es}), en ${byLocale('en')} (min ${MIN_CASES.en})`,
    `Failures by kind: ${[...failuresByKind].map(([k, n]) => `${k} ${n}`).join(', ') || 'none'}`,
    `Cost: ${cost.toFixed(4)} USD in ${usages.length} calls (${(cost / Math.max(usages.length, 1)).toFixed(5)} each; cache reads counted at the input price, an upper bound)`,
    `Latency: median ${quantile(
      usages.map((u) => u.latencyMs),
      0.5,
    )} ms, p90 ${quantile(
      usages.map((u) => u.latencyMs),
      0.9,
    )} ms`,
  ];
  if (only) summary.push(`Only ${cases.length} cases: no gate.`);
  else if (!enough) summary.push('The set is too small for the spec.');
  const verdict = only ? 'SUBSET' : passed ? 'PASS' : 'FAIL';

  const report = [
    `# Voice command eval — ${new Date().toISOString().slice(0, 10)}`,
    '',
    `**${verdict}**`,
    '',
    ...summary.map((line) => `- ${line.trim()}`),
    '',
    '## Cases failed by family',
    '',
    '| family | failed | cases |',
    '| ------ | -----: | ----: |',
    ...[...failedByCaseKind]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, [bad, all]]) => `| ${k} | ${bad} | ${all} |`),
    '',
    '## Failures',
    '',
    ...cases.flatMap((c, i) => {
      const failures = grades[i]!.failures;
      if (failures.length === 0) return [];
      const trace = traces.get(c.id);
      return [
        `- **${c.id}** (${c.kind}, ${c.time ?? DEFAULT_TIME}) "${c.text}"`,
        ...failures.map((f) => `  - ${f.kind}: ${f.detail}`),
        `  - tools: ${trace?.tools.join(' ') || 'none'}`,
        `  - reading: \`${JSON.stringify(trace?.reading ?? null)}\``,
        ...(trace?.error ? [`  - error: ${trace.error}`] : []),
      ];
    }),
  ];
  mkdirSync(resolve(here, 'reports'), { recursive: true });
  const day = new Date().toISOString().slice(0, 10);
  const file = resolve(here, 'reports', `${day}${only ? '-subset' : ''}.md`);
  writeFileSync(file, report.join('\n'));

  console.log(`${summary.join('\n')}\nReport: ${file}\n${verdict}`);
  if (!passed && !only) process.exitCode = 1;
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
