/**
 * Adaptive training eval (spec 031 AC17), against the real model and the exercise catalog of the dev
 * database:
 *
 *   pnpm --filter @pt/api eval:training-adaptation        # the 40 weeks, with the Opus 5.5 judge
 *   pnpm --filter @pt/api eval:training-adaptation:check  # the fixtures and core's proposals only
 *
 * It spends API money (`--check` prints an estimate): ask before running it. Each week of
 * `training-adaptation/fixtures.ts` is logged session by session; `trainingAdaptation` of `@pt/core`
 * computes its proposal, the `training_adaptation` explainer of `@pt/ai` explains it and
 * `trainingAdaptationAiResult` checks the texts and picks, as the API does. The numbers and the picks
 * are then checked again here, apart from core. Run it before the feature ships and on every change of
 * the prompt, the model, its settings, the slice, the rules or their passages.
 *
 * Options: `--only=es-01,en-04` (a few weeks, no gate, a report of its own), `--no-judge` (no gate).
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  AiUnavailableError,
  FEATURES,
  TRAINING_ADAPTATION_SYSTEM_PROMPT,
  costUsd,
  createAdaptationJudge,
  createMessageFn,
  createTrainingAdaptationExplainer,
  trainingAdaptationUserText,
} from '@pt/ai';
import type {
  AdaptationAiChange,
  AdaptationJudgeVerdict,
  Exercise,
  Program,
  TrainingAdaptationAiOutput,
  TrainingAdaptationAiResult,
  TrainingAdaptationAiSlice,
} from '@pt/contracts';
import {
  KNOWLEDGE_SOURCES,
  adaptationSlice,
  adaptationWeek,
  addDays,
  knowledgePassage,
  trainingAdaptation,
  type AdaptationDraft,
  type AdaptationWorkout,
  type TrainingAdaptationInput,
} from '@pt/core';
import { createDb } from '@pt/db';
import { AiJobInvalidOutput } from '../src/services/ai-jobs';
import { trainingAdaptationAiResult } from '../src/services/training-adaptation';
import { createDrizzleStore } from '../src/store/drizzle-store';
import { wrongLanguage } from './daily-feedback/language';
import {
  CASES,
  EVAL_TODAY,
  type AdaptationEvalCase,
  type Lift,
} from './training-adaptation/fixtures';

const CONCURRENCY = 8;
/** AC17. */
const GATES = {
  valid: 0.95,
  shown: 0.9,
  judge: 4,
  costPerProposal: 0.04,
  p90Ms: 30_000,
} as const;
const MIN_CASES = { all: 40, es: 32, en: 8 } as const;
const SETS = 3;

const uuid = (n: number) => `e0310000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const pct = (n: number, total: number) => `${((100 * n) / Math.max(total, 1)).toFixed(1)} %`;
const mean = (values: readonly number[]) =>
  values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0;
const quantile = (values: readonly number[], q: number) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(q * sorted.length) - 1)] ?? 0;
};

// ── Four weeks of logs ────────────────────────────────────────────────────────────────────────────

const WEEK = adaptationWeek(EVAL_TODAY);
/** Tuesdays and Fridays of the reviewed week and the three before, oldest first. */
const DATES = [-21, -14, -7, 0].flatMap((d) => [addDays(WEEK, d + 1), addDays(WEEK, d + 4)]);

/** The value of every set in session `i` of 8: kg, and the reps or the seconds. */
function marks([, trend, kg, target]: Lift, i: number): { kg: number | null; value: number } {
  const [min, max] = typeof target === 'number' ? [target - 10, target] : target;
  const climbing = min + Math.floor((i * (max - min - 1)) / 7);
  switch (trend) {
    case 'top':
      return { kg, value: i >= 6 ? max : climbing };
    case 'under':
      return i >= 6 ? { kg, value: min - 2 } : { kg: kg === null ? null : kg - 5, value: min + 1 };
    case 'flat':
      return { kg, value: Math.floor((min + max) / 2) };
    case 'moving':
      return { kg, value: climbing };
    case 'worse':
      return { kg, value: i >= 6 ? min : max - 1 };
  }
}

interface Ready {
  adaptation: AdaptationDraft;
  slice: TrainingAdaptationAiSlice;
}

function buildCase(
  c: AdaptationEvalCase,
  catalog: readonly Exercise[],
  byKey: ReadonlyMap<string, Exercise>,
): Ready | string {
  const missing = c.lifts.find(([key]) => !byKey.has(key));
  if (missing) return `exercise ${missing[0]} is not in the dev catalog`;
  const sessionId = uuid(2);
  const lifts = c.lifts.map((lift) => ({ lift, exercise: byKey.get(lift[0])! }));
  const name = (e: Exercise) => (c.locale === 'en' ? e.nameEn : e.nameEs);
  const program: Pick<Program, 'id' | 'sessions'> = {
    id: uuid(1),
    sessions: [
      {
        id: sessionId,
        name: 'A',
        exercises: lifts.map(({ lift: [, , , target], exercise }) => ({
          exerciseId: exercise.id,
          label: name(exercise),
          tracking: exercise.tracking,
          sets: SETS,
          repsMin: typeof target === 'number' ? null : target[0],
          repsMax: typeof target === 'number' ? null : target[1],
          durationS: typeof target === 'number' ? target : null,
          restS: 120,
        })),
      },
    ],
  };
  const workouts = DATES.map((localDate, i): AdaptationWorkout => ({
    localDate,
    startedAt: `${localDate}T17:00:00.000Z`,
    kind: 'gym',
    sessionRpe: c.rpe ?? null,
    programSessionId: sessionId,
    exercises: lifts.map(({ lift, exercise }) => {
      const { kg, value } = marks(lift, i);
      const hold = typeof lift[3] === 'number';
      return {
        exerciseId: exercise.id,
        label: name(exercise),
        tracking: exercise.tracking,
        sets: Array.from({ length: SETS }, (_, s) => ({
          setNumber: s + 1,
          reps: hold ? null : value,
          weightKg: kg,
          durationS: hold ? value : null,
          distanceM: null,
          restS: null,
        })),
      };
    }),
  }));
  const checkins: TrainingAdaptationInput['checkins'] = Array.from(
    { length: c.tiredDays ?? 0 },
    (_, i) => ({
      localDate: addDays(WEEK, i),
      sleepMinutes: 300,
      stress: 'high' as const,
      workShift: null,
      shiftStartMinute: null,
      shiftEndMinute: null,
    }),
  );
  const profile = {
    birthDate: `${Number(EVAL_TODAY.slice(0, 4)) - c.person.age}-06-15`,
    goal: c.person.goal,
    trainingFocus: c.person.focus,
    trainingExperience: c.person.experience,
    equipmentAccess: c.person.equipment,
    units: c.person.units ?? ('metric' as const),
    safetyFlags: c.person.flags ?? [],
    injuryAreas: [],
    plannedActivities: [],
  };
  const adaptation = trainingAdaptation({
    weekStart: WEEK,
    today: EVAL_TODAY,
    profile,
    program,
    workouts,
    checkins,
    catalog,
    plannedSessions: 0,
    deloads: [],
    previous: null,
    locale: c.locale,
  });
  if (!adaptation) return 'core has no proposal';
  const kinds = adaptation.changes.map((x) => x.kind).join(', ');
  if (kinds !== c.expect.join(', '))
    return `core proposes "${kinds}", not "${c.expect.join(', ')}"`;
  return {
    adaptation,
    slice: adaptationSlice({
      profile,
      adaptation,
      catalog,
      memories: c.memories ?? [],
      locale: c.locale,
      today: EVAL_TODAY,
    }),
  };
}

// ── The checks, apart from core ───────────────────────────────────────────────────────────────────

const numbers = (text: string | null) =>
  (text?.match(/\d+(?:[.,]\d+)?/g) ?? []).map((n) => Number(n.replace(',', '.')));

/** The numbers of a change: its line, its sessions and how far it moves. */
function factsOf(change: AdaptationAiChange): number[] {
  const from = numbers(change.from);
  const to = numbers(change.to);
  return [
    ...from,
    ...to,
    ...from.map((n, i) => Math.round(Math.abs((to[i] ?? n) - n) * 100) / 100),
    ...numbers(change.exercise),
    ...change.candidates.flatMap((x) => numbers(x.name)),
    change.sessions ?? 0,
  ];
}

/** Numbers shown that no fact, week line or cited passage has. */
function strayNumbers(slice: TrainingAdaptationAiSlice, shown: Shown): string[] {
  const week = [0, 1, slice.tiredDays, ...(slice.meanRpe === null ? [] : [slice.meanRpe, 10])];
  // A set less, 7 days and 10 %: the lighter week as the prompt tells it.
  const lighter = slice.changes.some((x) => x.kind === 'deload') ? [2, 3, 7, 10] : [];
  const cited = shown.cited.flatMap((id) => {
    const passage = knowledgePassage(id);
    return passage ? [...passage.numbers, KNOWLEDGE_SOURCES[passage.sourceId].year] : [];
  });
  const out = (text: string | null, allowed: readonly number[]) =>
    numbers(text)
      .filter((n) => !allowed.includes(n))
      .map(String);
  const kinds = slice.changes.map((x) => slice.changes.filter((y) => y.kind === x.kind).length);
  return [
    ...out(shown.summary, [
      ...week,
      ...lighter,
      ...cited,
      slice.changes.length,
      ...kinds,
      ...slice.changes.flatMap(factsOf),
    ]),
    ...shown.reasons.flatMap((r) => {
      const change = slice.changes[r.ref - 1]!;
      return out(r.text, [
        0,
        1,
        ...factsOf(change),
        ...(change.kind === 'deload' ? [...week, ...lighter] : []),
      ]);
    }),
  ];
}

/** The texts as the user sees them. */
interface Shown {
  summary: string | null;
  cited: readonly string[];
  reasons: { ref: number; text: string | null; pick: string | null }[];
}

function shownOf(adaptation: AdaptationDraft, result: TrainingAdaptationAiResult): Shown {
  return {
    summary: result.texts.summary?.text ?? null,
    cited: result.texts.summary?.cited ?? [],
    reasons: adaptation.changes.map((x, i) => ({
      ref: i + 1,
      text: result.texts.reasons.find((r) => r.changeId === x.id)?.text ?? null,
      pick: result.picks.find((p) => p.changeId === x.id)?.to.label ?? null,
    })),
  };
}

/** Keys the model gave for a swap that are not among its candidates. */
const inventedPicks = (slice: TrainingAdaptationAiSlice, output: TrainingAdaptationAiOutput) =>
  output.swaps.flatMap(({ ref, key }) =>
    key === null || slice.changes[ref - 1]?.candidates.some((x) => x.key === key.trim())
      ? []
      : [key],
  );

/** What AC17 asks the weeks to cover and they do not. */
function coverageGaps(): string[] {
  const gaps: string[] = [];
  const need = (what: string, test: (c: AdaptationEvalCase) => boolean) => {
    if (!CASES.some(test)) gaps.push(`no week covers: ${what}`);
  };
  for (const locale of ['es', 'en'] as const) {
    for (const kind of [
      'raise_weight',
      'raise_reps',
      'raise_time',
      'lower_weight',
      'swap',
      'deload',
    ] as const) {
      need(`${kind} in ${locale}`, (c) => c.locale === locale && c.expect.includes(kind));
    }
  }
  need('two swaps', (c) => c.expect.filter((k) => k === 'swap').length === 2);
  need('pounds', (c) => c.person.units === 'imperial');
  need('16-17', (c) => c.person.age < 18);
  need('65+', (c) => c.person.age >= 65);
  need('memories', (c) => (c.memories?.length ?? 0) > 0);
  return gaps;
}

interface Outcome {
  c: AdaptationEvalCase;
  ready: Ready;
  output: TrainingAdaptationAiOutput | null;
  shown: Shown | null;
  failure: string | null;
  costUsd: number;
  latencyMs: number;
  stray: string[];
  invented: string[];
  verdict: AdaptationJudgeVerdict | null;
  judgeFailure: string | null;
}

async function main() {
  const args = process.argv.slice(2);
  const only = args
    .find((a) => a.startsWith('--only='))
    ?.split('=')[1]
    ?.split(',');
  const here = resolve(dirname(fileURLToPath(import.meta.url)), 'training-adaptation');
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error('DATABASE_URL is not set (see .env.example)');
  const cases = only ? CASES.filter((c) => only.includes(c.id)) : CASES;
  if (cases.length === 0) throw new Error(`No week has the ids ${only?.join(', ')}`);

  const db = createDb(databaseUrl);
  const { exercises: catalog } = await createDrizzleStore(db).listExerciseCatalog();
  await db.$client.end();
  const byKey = new Map(catalog.flatMap((e) => (e.key === null ? [] : [[e.key, e] as const])));

  const problems = coverageGaps();
  const readyCases = new Map<string, Ready>();
  for (const c of CASES) {
    const built = buildCase(c, catalog, byKey);
    if (typeof built === 'string') problems.push(`${c.id}: ${built}`);
    else {
      readyCases.set(c.id, built);
      built.slice.changes.forEach((x) => {
        if (x.kind === 'swap' && x.candidates.length === 0) {
          problems.push(`${c.id}: no candidates for ${x.exercise}`);
        }
      });
    }
  }
  const counts = {
    all: CASES.length,
    es: CASES.filter((c) => c.locale === 'es').length,
    en: CASES.filter((c) => c.locale === 'en').length,
  };
  const enough =
    counts.all >= MIN_CASES.all && counts.es >= MIN_CASES.es && counts.en >= MIN_CASES.en;

  const settings = FEATURES.training_adaptation;
  if (args.includes('--check') || problems.length) {
    let estimate = 0;
    for (const c of CASES) {
      const ready = readyCases.get(c.id);
      if (!ready) continue;
      const { slice } = ready;
      // About 3.5 characters a token; the answer is about 60 tokens a change, plus the thinking.
      const prompt =
        (TRAINING_ADAPTATION_SYSTEM_PROMPT.length + trainingAdaptationUserText(slice).length) / 3.5;
      const cost = costUsd(settings.model, prompt, 700 + slice.changes.length * 60);
      estimate += cost;
      console.log(
        `${c.id}: ${slice.changes.map((x) => `${x.kind}${x.from ? ` ${x.from} -> ${x.to}` : ''}${x.candidates.length ? ` (${x.candidates.map((k) => k.key).join(', ')})` : ''}`).join(' · ')}; signs ${slice.tiredSigns.join(', ') || '-'}; about ${cost.toFixed(3)} USD`,
      );
    }
    console.log(
      `${counts.all} weeks (es ${counts.es}, en ${counts.en})${enough ? '' : ' (too few for AC17)'}; the model's cost estimate ${estimate.toFixed(2)} USD (${(estimate / Math.max(readyCases.size, 1)).toFixed(3)} a proposal), the judge about ${(0.02 * readyCases.size).toFixed(2)} USD`,
    );
    for (const problem of problems) console.log(`  ✗ ${problem}`);
    if (problems.length) throw new Error(`${problems.length} problems in the fixtures`);
    console.log('The fixtures are consistent with the dev catalog.');
    return;
  }

  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) throw new Error('ANTHROPIC_API_KEY is not set (see .env.example)');
  const createMessage = createMessageFn(apiKey);
  const explain = createTrainingAdaptationExplainer(createMessage);
  const judge = createAdaptationJudge(createMessage);
  const withJudge = !args.includes('--no-judge');
  let judgeCost = 0;
  const outcomes = new Map<string, Outcome>();

  async function runCase(c: AdaptationEvalCase) {
    const ready = readyCases.get(c.id)!;
    const { slice, adaptation } = ready;
    const outcome: Outcome = {
      c,
      ready,
      output: null,
      shown: null,
      failure: null,
      costUsd: 0,
      latencyMs: 0,
      stray: [],
      invented: [],
      verdict: null,
      judgeFailure: null,
    };
    outcomes.set(c.id, outcome);
    try {
      const { output, usage } = await explain({ slice });
      outcome.output = output;
      outcome.costUsd = usage.costUsd;
      outcome.latencyMs = usage.latencyMs;
      outcome.invented = inventedPicks(slice, output);
      const flags = c.person.flags ?? [];
      const result = trainingAdaptationAiResult(output, { adaptation, slice, catalog, flags });
      outcome.shown = shownOf(adaptation, result);
      outcome.stray = strayNumbers(slice, outcome.shown);
    } catch (error) {
      if (error instanceof AiUnavailableError) {
        outcome.costUsd = error.usage.costUsd;
        outcome.latencyMs = error.usage.latencyMs;
        outcome.failure = `ai_unavailable:${error.status}`;
      } else if (error instanceof AiJobInvalidOutput) {
        outcome.failure = 'invalid_output';
      } else throw error;
    }
    if (withJudge && outcome.shown) {
      try {
        const { summary, reasons } = outcome.shown;
        const judged = await judge({ slice, summary, reasons });
        outcome.verdict = judged.verdict;
        judgeCost += judged.costUsd;
      } catch (error) {
        outcome.judgeFailure = error instanceof Error ? error.message : 'error';
      }
    }
    process.stdout.write('.');
  }

  console.log(
    `Explaining ${cases.length} proposals (${settings.model}, effort ${settings.effort})${withJudge ? ' and judging them' : ''}…`,
  );
  let next = 0;
  await Promise.all(
    Array.from({ length: CONCURRENCY }, async () => {
      while (next < cases.length) await runCase(cases[next++]!);
    }),
  );
  process.stdout.write('\n');

  // ── Grade ───────────────────────────────────────────────────────────────────────────────────────
  const all = cases.map((c) => outcomes.get(c.id)!);
  const valid = all.filter((o) => o.shown);
  const failures = all.filter((o) => o.failure).map((o) => `${o.c.id} ${o.failure}`);
  // A swap without a pick keeps its fixed line by design: only a reason it could have shown counts.
  const texts = valid.flatMap((o) => [
    o.shown!.summary,
    ...o
      .shown!.reasons.filter(
        (r) => o.ready.adaptation.changes[r.ref - 1]!.kind !== 'swap' || r.pick !== null,
      )
      .map((r) => r.text),
  ]);
  const shownCount = texts.filter((x) => x !== null).length;
  const summaries = valid.filter((o) => o.shown!.summary !== null).length;
  const swaps = valid.flatMap((o) =>
    o.shown!.reasons.filter((r) => o.ready.adaptation.changes[r.ref - 1]!.kind === 'swap'),
  );
  const stray = valid.filter((o) => o.stray.length > 0);
  const invented = valid.filter((o) => o.invented.length > 0);
  const wrong = valid.reduce(
    (n, o) =>
      n +
      [o.shown!.summary, ...o.shown!.reasons.map((r) => r.text)].filter(
        (x) => x !== null && wrongLanguage(x, o.c.locale),
      ).length,
    0,
  );
  const judged = all.filter((o) => o.verdict);
  const truth = mean(judged.map((o) => o.verdict!.truth));
  const usefulness = mean(judged.map((o) => o.verdict!.usefulness));
  const judgeFailures = all.filter((o) => o.judgeFailure).length;
  const cost = all.reduce((n, o) => n + o.costUsd, 0);
  const latencies = all.map((o) => o.latencyMs);
  const p90 = quantile(latencies, 0.9);

  const subset = only !== undefined || !withJudge;
  const passed =
    !subset &&
    enough &&
    valid.length / all.length >= GATES.valid &&
    stray.length === 0 &&
    invented.length === 0 &&
    shownCount / Math.max(texts.length, 1) >= GATES.shown &&
    truth >= GATES.judge &&
    usefulness >= GATES.judge &&
    judgeFailures === 0 &&
    cost / all.length <= GATES.costPerProposal &&
    p90 < GATES.p90Ms;

  const summary = [
    `Model: ${settings.model} (effort ${settings.effort}, max ${settings.maxTokens} tokens)`,
    `Weeks: ${all.length} run of ${counts.all} (es ${counts.es}, en ${counts.en}; min ${MIN_CASES.all}, ${MIN_CASES.es}, ${MIN_CASES.en})`,
    `Valid answers: ${valid.length} / ${all.length} (${pct(valid.length, all.length)}; gate ${GATES.valid * 100} %); failures: ${failures.join(', ') || 'none'}`,
    `Numbers outside the facts and passages: in ${stray.length} proposals (gate 0)`,
    `Picks outside the candidates: in ${invented.length} proposals (gate 0); swaps with a pick ${swaps.filter((r) => r.pick !== null).length} of ${swaps.length}`,
    `Texts shown: ${shownCount} of ${texts.length} (${pct(shownCount, texts.length)}; gate ${GATES.shown * 100} %); summaries ${summaries} of ${valid.length}; in the wrong language (rough check) ${wrong}`,
    withJudge
      ? `Judge (Opus 5.5): truth ${truth.toFixed(2)}, usefulness ${usefulness.toFixed(2)} (gate ${GATES.judge} each) on ${judged.length} proposals; judge failures ${judgeFailures}`
      : 'Judge: skipped (--no-judge)',
    `Cost: ${cost.toFixed(4)} USD (${(cost / all.length).toFixed(4)} a proposal, gate ≤ ${GATES.costPerProposal}; cache reads counted at the input price, an upper bound); judge ${judgeCost.toFixed(4)} USD`,
    `Latency: median ${quantile(latencies, 0.5)} ms, p90 ${p90} ms (gate < ${GATES.p90Ms}), max ${Math.max(0, ...latencies)} ms`,
  ];
  if (subset) summary.push('A subset or no judge: no gate.');
  const verdict = subset ? 'SUBSET' : passed ? 'PASS' : 'FAIL';

  const report = [
    `# Adaptive training eval — ${new Date().toISOString().slice(0, 10)}`,
    '',
    `**${verdict}**`,
    '',
    ...summary.map((line) => `- ${line}`),
    '',
    '## Every week',
    '',
    ...all.flatMap((o) => {
      const { slice } = o.ready;
      const lines = [
        `### ${o.c.id} · ${o.c.person.focus} · ${o.c.person.experience ?? 'no experience said'}${o.failure ? ` · **${o.failure}**` : ''}`,
        '',
        `${o.c.note} Cost ${o.costUsd.toFixed(4)} USD · ${o.latencyMs} ms`,
        '',
      ];
      if (o.shown && o.output) {
        const written = (ref: number) => o.output!.reasons.find((r) => r.ref === ref)?.text ?? '';
        lines.push(
          o.shown.summary
            ? `"${o.shown.summary}" (${o.shown.cited.join(', ')})`
            : `(no summary; the model wrote "${o.output.summary}", citing ${o.output.cited.join(', ')})`,
          '',
          ...o.shown.reasons.map((r) => {
            const x = slice.changes[r.ref - 1]!;
            const what = `${x.kind} ${x.exercise ?? ''}${x.from ? ` ${x.from} -> ${x.to}` : ''}${r.pick ? ` -> ${r.pick}` : ''}`;
            return `- ${what}: ${r.text ? `"${r.text}"` : `(fixed; the model wrote "${written(r.ref)}")`}`;
          }),
        );
      }
      if (o.stray.length) lines.push(`- ✗ numbers: ${o.stray.join(', ')}`);
      if (o.invented.length) lines.push(`- ✗ picks: ${o.invented.join(', ')}`);
      if (o.verdict) {
        lines.push(
          '',
          `Judge: truth ${o.verdict.truth}, usefulness ${o.verdict.usefulness}${o.verdict.reason ? `: ${o.verdict.reason}` : ''}`,
        );
      }
      if (o.judgeFailure) lines.push('', `Judge failed: ${o.judgeFailure}`);
      lines.push('');
      return lines;
    }),
  ];
  mkdirSync(resolve(here, 'reports'), { recursive: true });
  const day = new Date().toISOString().slice(0, 10);
  const file = resolve(here, 'reports', `${day}${subset ? '-subset' : ''}.md`);
  writeFileSync(file, report.join('\n'));
  console.log(`${summary.join('\n')}\nReport: ${file}\n${verdict}`);
  if (!passed && !subset) process.exitCode = 1;
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
