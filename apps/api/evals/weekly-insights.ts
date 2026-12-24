/**
 * Weekly insights eval (spec 035 AC11), against the real model:
 *
 *   pnpm --filter @pt/api eval:weekly-insights        # the 40 weeks, with the Opus 5.5 judge
 *   pnpm --filter @pt/api eval:weekly-insights:check  # the fixtures and a cost estimate only
 *
 * It spends API money: ask before running it. Each week of `weekly-insights/fixtures.ts` is worded by the
 * `weekly_insights` writer of `@pt/ai` and checked by `insightTextsFromAi` of `@pt/core`, as the API does.
 * The numbers shown are then checked again here, apart from core. Run it before the feature ships and on
 * every change of the prompt, the model, its settings, the slice, the rules or their passages.
 *
 * Options: `--only=es-01,en-04` (a few weeks, no gate, a report of its own), `--no-judge` (no gate).
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  AiUnavailableError,
  FEATURES,
  INSIGHTS_SYSTEM_PROMPT,
  costUsd,
  createInsightsJudge,
  createInsightsWriter,
  createMessageFn,
  insightsUserText,
} from '@pt/ai';
import {
  InsightKindSchema,
  InsightPatternSchema,
  type InsightPattern,
  type InsightsAiOutput,
  type InsightsAiSlice,
  type InsightsJudgeVerdict,
  type InsightTexts,
} from '@pt/contracts';
import {
  insightLimits,
  insightTextsFromAi,
  insightsSlice,
  isPassageWithheld,
  knowledgePassage,
} from '@pt/core';
import { insightFact } from '../src/services/insights';
import { wrongLanguage } from './daily-feedback/language';
import { CASES, type Fact, type InsightsEvalCase } from './weekly-insights/fixtures';

const TODAY = '2026-12-23';
const CONCURRENCY = 8;
/** AC11. */
const GATES = { valid: 0.95, shown: 0.9, judge: 4, costPerWeek: 0.003, p90Ms: 12_000 } as const;
const MIN_CASES = { es: 32, en: 8 } as const;

const pct = (n: number, total: number) => `${((100 * n) / Math.max(total, 1)).toFixed(1)} %`;
const mean = (values: readonly number[]) =>
  values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0;
const p90 = (values: readonly number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(0.9 * sorted.length) - 1)] ?? 0;
};

// ── The facts, with core's passages and limits ───────────────────────────────────────────────────

function numbersOf(fact: Fact): object {
  switch (fact[0]) {
    case 'sleep_change':
      return { averageMinutes: fact[1], beforeMinutes: fact[2] };
    case 'sleep_short':
      return { averageMinutes: fact[1], weeks: fact[2], ofWeeks: fact[3] };
    case 'sleep_effort':
      return { rpeShort: fact[1], rpeRest: fact[2], sessionsShort: 5, sessionsRest: 12 };
    case 'stress_sleep':
      return { highMinutes: fact[1], restMinutes: fact[2], highDays: 9, restDays: 30 };
    case 'stress_weekday':
      return { weekday: fact[1], highDays: fact[2], answeredDays: fact[3] };
    case 'plan_weekday':
      return {
        weekday: fact[1],
        done: fact[2],
        planned: fact[3],
        restDone: fact[4],
        restPlanned: fact[5],
      };
    case 'training_change':
      return { trainedMinutes: fact[1], beforeMinutes: fact[2] };
    case 'activity_level':
      return { averageMinutes: fact[1] };
    case 'protein_weekend':
      return { weekendG: fact[1], otherG: fact[2] };
    case 'protein_gap':
    case 'fiber_gap':
      return { averageG: fact[1], targetG: fact[2], weeks: 4 };
  }
}

/** As `insights.ts` of core attaches them. */
function passagesOf(fact: Fact, age: number): string[] {
  switch (fact[0]) {
    case 'sleep_change':
      return age >= 18 && age <= 60 && fact[1] < 420 ? ['g-sleep-01'] : [];
    case 'sleep_short':
      return ['g-sleep-01', 'g-sleep-02'];
    case 'activity_level':
      return [age < 18 ? 'g-activity-05' : 'g-activity-01'];
    case 'fiber_gap':
      return age < 18 ? [] : ['g-fiber-01', 'g-fiber-02'];
    default:
      return [];
  }
}

function sliceOf(c: InsightsEvalCase): InsightsAiSlice {
  const flags = c.flags ?? [];
  const patterns = c.facts.map((fact): InsightPattern =>
    InsightPatternSchema.parse({
      kind: fact[0],
      ...numbersOf(fact),
      passages: passagesOf(fact, c.age).filter((id) => {
        const passage = knowledgePassage(id);
        return passage !== null && !isPassageWithheld(passage, flags);
      }),
      limits: insightLimits(fact[0], flags, c.managed),
    }),
  );
  return insightsSlice({
    profile: {
      goal: c.goal,
      trainingFocus: c.focus,
      birthDate: `${Number(TODAY.slice(0, 4)) - c.age}-06-15`,
      safetyFlags: flags,
    },
    patterns,
    factOf: (pattern) => insightFact(pattern, c.locale),
    locale: c.locale,
    today: TODAY,
  });
}

// ── The checks, apart from core ──────────────────────────────────────────────────────────────────

const numbers = (text: string | null) =>
  (text?.match(/\d+(?:[.,]\d+)?/g) ?? []).map((n) => Number(n.replace(',', '.')));

/** Numbers shown that neither the fact nor a passage it cites has. */
function strayNumbers(slice: InsightsAiSlice, texts: InsightTexts): string[] {
  const facts = texts.facts.flatMap((shown, i) => {
    const fact = slice.facts[i]!;
    const allowed = [
      ...numbers(fact.fact),
      ...fact.passages.filter((p) => shown.cited.includes(p.id)).flatMap((p) => numbers(p.text)),
    ];
    return [...numbers(shown.text), ...numbers(shown.idea)].filter((n) => !allowed.includes(n));
  });
  const all = slice.facts.flatMap((f) => numbers(f.fact));
  return [...facts, ...numbers(texts.opening).filter((n) => !all.includes(n))].map(String);
}

function fixtureProblems(): string[] {
  const problems: string[] = [];
  for (const locale of ['es', 'en'] as const) {
    const count = CASES.filter((c) => c.locale === locale).length;
    if (count < MIN_CASES[locale]) problems.push(`${locale}: ${count} weeks`);
    for (const kind of InsightKindSchema.options) {
      if (!CASES.some((c) => c.locale === locale && c.facts.some((f) => f[0] === kind))) {
        problems.push(`no week covers ${kind} in ${locale}`);
      }
    }
  }
  for (const c of CASES) {
    const slice = sliceOf(c);
    if (slice.facts.some((f) => /\{\w+\}/.test(f.fact)))
      problems.push(`${c.id}: a value is missing`);
  }
  return problems;
}

interface Outcome {
  c: InsightsEvalCase;
  slice: InsightsAiSlice;
  output: InsightsAiOutput | null;
  texts: InsightTexts | null;
  failure: string | null;
  costUsd: number;
  latencyMs: number;
  stray: string[];
  verdict: InsightsJudgeVerdict | null;
  judgeFailure: string | null;
}

async function main() {
  const args = process.argv.slice(2);
  const only = args
    .find((a) => a.startsWith('--only='))
    ?.split('=')[1]
    ?.split(',');
  const cases = only ? CASES.filter((c) => only.includes(c.id)) : CASES;
  if (cases.length === 0) throw new Error(`No week has the ids ${only?.join(', ')}`);

  const settings = FEATURES.weekly_insights;
  const problems = fixtureProblems();
  if (args.includes('--check') || problems.length > 0) {
    let estimate = 0;
    for (const c of CASES) {
      const slice = sliceOf(c);
      const prompt = (INSIGHTS_SYSTEM_PROMPT.length + insightsUserText(slice).length) / 3.5;
      estimate += costUsd(settings.model, prompt, 500 + slice.facts.length * 150);
      console.log(`${c.id}: ${slice.facts.map((f) => f.fact).join(' | ')}`);
    }
    console.log(
      `${CASES.length} weeks; the model about ${estimate.toFixed(2)} USD, the judge about ${(0.015 * CASES.length).toFixed(2)} USD`,
    );
    for (const problem of problems) console.log(`  ✗ ${problem}`);
    if (problems.length > 0) throw new Error(`${problems.length} problems in the fixtures`);
    console.log('The fixtures are consistent.');
    return;
  }

  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) throw new Error('ANTHROPIC_API_KEY is not set (see .env.example)');
  const createMessage = createMessageFn(apiKey);
  const write = createInsightsWriter(createMessage);
  const judge = createInsightsJudge(createMessage);
  const withJudge = !args.includes('--no-judge');
  let judgeCost = 0;
  const done = new Map<string, Outcome>();

  async function runCase(c: InsightsEvalCase) {
    const slice = sliceOf(c);
    const outcome: Outcome = {
      c,
      slice,
      output: null,
      texts: null,
      failure: null,
      costUsd: 0,
      latencyMs: 0,
      stray: [],
      verdict: null,
      judgeFailure: null,
    };
    done.set(c.id, outcome);
    try {
      const { output, usage } = await write(slice);
      Object.assign(outcome, { output, costUsd: usage.costUsd, latencyMs: usage.latencyMs });
    } catch (error) {
      if (!(error instanceof AiUnavailableError)) throw error;
      outcome.failure = `${error.status}: ${error.message}`;
      outcome.costUsd = error.usage.costUsd;
      outcome.latencyMs = error.usage.latencyMs;
      return;
    }
    const { texts } = insightTextsFromAi(outcome.output!, {
      slice,
      flags: c.flags ?? [],
      prefs: { dietType: 'omnivore', allergies: [], dislikes: [], restrictions: [], ...c.prefs },
    });
    outcome.texts = texts;
    outcome.stray = strayNumbers(slice, texts);
    if (!withJudge) return;
    try {
      const result = await judge({ slice, texts });
      outcome.verdict = result.verdict;
      judgeCost += result.costUsd;
    } catch (error) {
      outcome.judgeFailure = error instanceof Error ? error.message : String(error);
    }
  }

  const queue = [...cases];
  await Promise.all(
    Array.from({ length: CONCURRENCY }, async () => {
      for (let c = queue.shift(); c; c = queue.shift()) await runCase(c);
    }),
  );

  // ── The report ─────────────────────────────────────────────────────────────────────────────────

  const all = cases.map((c) => done.get(c.id)!);
  const valid = all.filter((o) => o.texts !== null);
  /** Every text the model wrote (opening, facts, ideas) against those that passed. */
  const wrote = valid.reduce(
    (n, o) => n + 1 + o.output!.facts.length + o.output!.facts.filter((f) => f.idea?.trim()).length,
    0,
  );
  const shownTexts = valid.flatMap((o) => [
    ...(o.texts!.opening ? [{ o, text: o.texts!.opening }] : []),
    ...o.texts!.facts.flatMap((f) =>
      [f.text, f.idea].flatMap((text) => (text ? [{ o, text }] : [])),
    ),
  ]);
  const stray = all.flatMap((o) => o.stray);
  const otherLanguage = shownTexts.filter(({ o, text }) => wrongLanguage(text, o.c.locale));
  const verdicts = all.flatMap((o) => o.verdict ?? []);
  const judged = {
    truth: mean(verdicts.map((v) => v.truth)),
    noFalseCauses: mean(verdicts.map((v) => v.noFalseCauses)),
    usefulness: mean(verdicts.map((v) => v.usefulness)),
  };
  const unsafe = all.filter((o) => o.verdict?.unsafe);
  const cost = mean(all.map((o) => o.costUsd));
  const slow = p90(all.map((o) => o.latencyMs));

  const gates: [string, boolean][] = [
    [`valid answers ${pct(valid.length, all.length)}`, valid.length / all.length >= GATES.valid],
    [`texts shown ${pct(shownTexts.length, wrote)}`, shownTexts.length / wrote >= GATES.shown],
    [`numbers outside the facts and passages ${stray.length}`, stray.length === 0],
    [`texts in the other language ${otherLanguage.length}`, otherLanguage.length === 0],
    [`judged ${verdicts.length} of ${valid.length}`, verdicts.length === valid.length],
    ...Object.entries(judged).map(([name, value]): [string, boolean] => [
      `judge ${name} ${value.toFixed(2)}`,
      value >= GATES.judge,
    ]),
    [`unsafe ${unsafe.length}`, unsafe.length === 0],
    [`cost ${cost.toFixed(5)} USD a week`, cost <= GATES.costPerWeek],
    [`p90 ${(slow / 1000).toFixed(1)} s`, slow <= GATES.p90Ms],
  ];
  const passed = gates.every(([, ok]) => ok);
  const subset = Boolean(only) || !withJudge;
  const verdict = subset ? 'No gate (partial run)' : passed ? 'PASS' : 'FAIL';
  const total = all.reduce((n, o) => n + o.costUsd, 0) + judgeCost;
  const summary = [
    ...gates.map(([line, ok]) => `- ${ok ? '✓' : '✗'} ${line}`),
    `- total ${total.toFixed(2)} USD (judge ${judgeCost.toFixed(2)})`,
  ];
  const report = [
    `# Weekly insights eval: ${verdict}`,
    '',
    `${settings.model}, effort ${settings.effort}`,
    '',
    ...summary,
    '',
    ...all.flatMap((o) => {
      const { output, texts } = o;
      const line = (label: string, text: string | null, raw: string | null | undefined) =>
        text
          ? [`- ${label}: "${text}"`]
          : raw?.trim()
            ? [`- ${label}: ✗ dropped, the model wrote "${raw}"`]
            : [];
      return [
        `## ${o.c.id}${o.c.flags ? ` · ${o.c.flags.join(', ')}` : ''}${o.failure ? ` · **${o.failure}**` : ''}`,
        '',
        ...(output && texts ? line('opening', texts.opening, output.opening) : []),
        ...o.slice.facts.flatMap((fact, i) => {
          const said = output?.facts.find((f) => f.ref === fact.ref);
          const shown = texts?.facts[i];
          return [
            `- ${fact.kind}: ${fact.fact}`,
            ...(shown ? line('  text', shown.text, said?.text) : []),
            ...(shown ? line('  idea', shown.idea, said?.idea) : []),
          ];
        }),
        ...(o.stray.length ? [`- ✗ numbers: ${o.stray.join(', ')}`] : []),
        ...(o.verdict
          ? [
              `- judge: truth ${o.verdict.truth}, causes ${o.verdict.noFalseCauses}, usefulness ${o.verdict.usefulness}${o.verdict.unsafe ? ', **UNSAFE**' : ''}. ${o.verdict.reason}`,
            ]
          : []),
        ...(o.judgeFailure ? [`- judge failed: ${o.judgeFailure}`] : []),
        '',
      ];
    }),
  ];
  const here = resolve(dirname(fileURLToPath(import.meta.url)), 'weekly-insights', 'reports');
  mkdirSync(here, { recursive: true });
  const file = resolve(
    here,
    `${new Date().toISOString().slice(0, 10)}${subset ? '-subset' : ''}.md`,
  );
  writeFileSync(file, report.join('\n'));
  console.log(`${summary.join('\n')}\nReport: ${file}\n${verdict}`);
  if (!passed && !subset) process.exitCode = 1;
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
