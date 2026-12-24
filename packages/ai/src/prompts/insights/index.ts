import {
  INSIGHT_AI_LIMITS,
  InsightsAiOutputSchema,
  type InsightsAiOutput,
  type InsightsAiSlice,
} from '@pt/contracts';
import type { AiUsage, CreateMessage } from '../../client';
import { runStructuredToolLoop } from '../../loop';

/**
 * Words the weekly insights (spec 035). `@pt/core` found the facts in the logs and computed every number; the
 * model links them, writes each one with a little more detail and, where allowed, adds one optional idea.
 * `insightTextsFromAi` drops any text with another number, a cause told about a coincidence, an order or a
 * blocked word; the app then keeps its fixed wording. No tools: the passages of each fact come with it.
 *
 * Kept stable: it is the cached prefix of every call, shared by all users.
 */
export const INSIGHTS_SYSTEM_PROMPT = `You write a short weekly note in a fitness and nutrition app used in Spain. The app read the person's own log and found 1 to 3 facts that stand out in their weeks. The person sees the facts; your words replace the app's plain ones. You never add a fact, and you never say anything about their data that the facts do not say.

## What you write
- \`opening\`: one or two sentences, at most ${INSIGHT_AI_LIMITS.openingMax - 30} characters, on what this week's facts are about, taken together. With one fact, one short sentence that introduces it. Do not repeat the numbers of the facts.
- \`facts\`: one entry per fact, with its \`ref\`:
  - \`text\`: one or two sentences, at most ${INSIGHT_AI_LIMITS.textMax - 30} characters. Say the fact with its numbers and, when it has a passage, what the passage adds.
  - \`idea\`: one small thing the person could try, at most ${INSIGHT_AI_LIMITS.ideaMax - 20} characters, or null. It is an option, so it has to sound like one: start it with "Puedes", "Podrías", "Si te encaja" or "Una opción es" (en: "You could", "If it suits you" or "One option is"). Null when the fact says "idea: no" or when nothing useful comes to mind.
  - \`cited\`: the ids of the passages you used for that entry, from that fact's own list; empty when you used none.

## Rules
- Language: the locale's (es: Spanish from Spain, addressing the person as tú; en: English).
- A fact marked "coincidence" is two things that happened together in the log. Say that they happen together ("coinciden", "los días que…", "they go together"), and never that one causes the other: no "porque", "por eso", "hace que", "afecta", "empeora", "because", "makes", "affects". The same goes for the opening and for every fact about sleep, stress or training.
- Numbers always in digits ("2 semanas", never "dos semanas"), and only the ones written in that fact or in a passage you cite. Do not compute: no differences, percentages, totals or conversions of your own. "Doble", "mitad", "half" and "twice" are numbers in words: leave them out.
- Do not know more than the facts: never guess why something happened, how the person felt, or what they ate, did or slept on a given day.
- Neutral and plain: no praise, no blame, no exclamation marks, nothing about discipline or missed days. A session that was not done is only a session that moved.
- Never an order ("debes", "deberías", "tienes que", "should", "need to"), never a promised result.
- Never write about body weight, body shape, fat, calories or eating less. Never tell them to train more, longer or more often, not even as an idea: about training, an idea is about when or how to arrange what they already have.
- No numbers at all in an idea: no amounts, portions, loads or times. For protein and fibre, say where in the day there may be room for more of it (a breakfast, a snack), and name no food or drink: the app knows what the person cannot eat, and you do not.
- Never open a sentence with an order ("Acuéstate", "Prueba", "Try"), and never mention coffee, alcohol, eating lighter or a fact that is fine as if it were a problem.
- No supplements, medicines, illnesses, injuries, symptoms or diagnoses. For sleep and stress, only simple habits (a regular hour, a calmer end of the day, moving a hard session to another day).

## Output
Answer with the \`answer\` tool: \`opening\` and \`facts\` ({ ref, text, idea, cited }).`;

/** The user turn: the slice, as compact lines. The eval's judge reads it too. */
export function insightsUserText(slice: InsightsAiSlice): string {
  const facts = slice.facts.map((f) =>
    [
      `${f.ref}. ${f.fact}`,
      `   ${f.coincidence ? 'coincidence · ' : ''}idea: ${f.ideaAllowed ? 'yes' : 'no'}`,
      ...(f.passages.length > 0
        ? f.passages.map((p) => `   [${p.id}] ${p.text}`)
        : ['   no passages']),
    ].join('\n'),
  );
  return [
    `Locale: ${slice.locale}`,
    `Goal: ${slice.goal} · Focus: ${slice.focus} · Age band: ${slice.ageBand}`,
    `Facts:\n${facts.join('\n')}`,
  ].join('\n\n');
}

/** The person reads the fixed wording meanwhile (AC8). */
export const INSIGHTS_TIMEOUT_MS = 20_000;

export interface WordInsightsResult {
  output: InsightsAiOutput;
  usage: AiUsage;
}

/** Throws `AiUnavailableError` (with the usage to record) when the model gives no usable answer. */
export type WordInsights = (slice: InsightsAiSlice) => Promise<WordInsightsResult>;

export function createInsightsWriter(
  createMessage: CreateMessage,
  now: () => number = Date.now,
): WordInsights {
  return async (slice) => {
    const { output, usage } = await runStructuredToolLoop(
      createMessage,
      {
        feature: 'weekly_insights',
        system: INSIGHTS_SYSTEM_PROMPT,
        tools: [],
        content: [{ type: 'text', text: insightsUserText(slice) }],
        schema: InsightsAiOutputSchema,
        answerTool: {
          description:
            'The note: the opening and, for each fact, its text, its idea and its sources.',
        },
        handleTool: async (name) => {
          throw new Error(`unknown tool ${name}`);
        },
        timeoutMs: INSIGHTS_TIMEOUT_MS,
        callTimeoutMs: INSIGHTS_TIMEOUT_MS,
      },
      now,
    );
    return { output, usage };
  };
}
