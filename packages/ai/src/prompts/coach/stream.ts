import type Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { COACH_LIMITS, CoachReadingSchema, type CoachReading, type CoachStep } from '@pt/contracts';
import type { CoachReadingHeader } from '@pt/core';
import {
  AiUnavailableError,
  type AiCallStatus,
  type AiUsage,
  type StreamMessage,
  callFailure,
} from '../../client';
import { FEATURES, cachedCostUsd, type ModelId } from '../../config';
import { COACH_TOOLS, COACH_TOOL_STEPS, type CoachToolbox } from '../../tools/coach';
import { partialReading, type PartialReading } from '../assistant/partial';
import { COACH_SYSTEM_PROMPT, coachUserText, type CoachAskInput } from './index';

export type PartialCoachReading = PartialReading<CoachReadingHeader>;

export interface CoachStreamHandlers {
  /** The reading so far, at every chunk the model writes. */
  onPartial: (partial: PartialCoachReading) => void;
  /** What the coach starts to do (AC15); never the same step twice in a row. */
  onStep?: (step: CoachStep) => void;
  /** Stops the model once the caller has what it needs (spec 019 AC2, AC5). */
  signal?: AbortSignal;
}

export interface CoachStreamResult {
  /** The whole reading; null when the caller stopped the model. */
  reading: CoachReading | null;
  /** One `ai_usage` row for the whole loop, also when it was stopped. */
  usage: AiUsage;
}

/** Throws `AiUnavailableError` (with the usage to record) on an API error, a time-out or a bad output. */
export type StreamCoach = (
  input: CoachAskInput,
  toolbox: CoachToolbox,
  handlers: CoachStreamHandlers,
) => Promise<CoachStreamResult>;

const HeaderSchema = CoachReadingSchema.omit({ text: true, language: true });

/** Rejects when the signal aborts, so a slow tool cannot outlive the time limit. */
function untilAborted(signal: AbortSignal): Promise<never> {
  const aborted = new Promise<never>((_, reject) => {
    const stop = () => reject(new Error('aborted'));
    if (signal.aborted) stop();
    else signal.addEventListener('abort', stop, { once: true });
  });
  aborted.catch(() => undefined);
  return aborted;
}

/**
 * The coach's call (spec 033): at most `FEATURES.coach.maxToolRounds` rounds of tools, then the reading as
 * a structured output, reported as it is written. After the last round the tools are switched off, so the
 * model answers with what it has (AC10). `options.model` swaps the model of the same request, for the
 * eval (AC21).
 *
 * The assistant turns are appended unchanged (thinking blocks included), as the API requires.
 */
export function createCoachStreamer(
  streamMessage: StreamMessage,
  now: () => number = Date.now,
  options: { model?: ModelId } = {},
): StreamCoach {
  const config = FEATURES.coach;
  const model = options.model ?? config.model;
  const format = zodOutputFormat(CoachReadingSchema);

  return async (input, toolbox, handlers) => {
    const startedAt = now();
    const tokens = { input: 0, cacheWrite: 0, cacheRead: 0, output: 0 };
    const usage = (status: AiCallStatus): AiUsage => ({
      feature: 'coach',
      model,
      inputTokens: tokens.input + tokens.cacheWrite + tokens.cacheRead,
      outputTokens: tokens.output,
      costUsd: cachedCostUsd(model, tokens),
      latencyMs: now() - startedAt,
      status,
    });
    const fail = (
      status: Exclude<AiCallStatus, 'ok'>,
      detail: string,
      apiStatus: number | null = null,
    ): never => {
      throw new AiUnavailableError(status, usage(status), `coach: ${detail}`, apiStatus);
    };

    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, COACH_LIMITS.timeoutMs);
    const stop = () => controller.abort();
    if (handlers.signal?.aborted) stop();
    handlers.signal?.addEventListener('abort', stop, { once: true });
    const aborted = untilAborted(controller.signal);

    let lastStep: CoachStep | null = null;
    const step = (next: CoachStep) => {
      if (next === lastStep || controller.signal.aborted) return;
      lastStep = next;
      handlers.onStep?.(next);
    };

    const messages: Anthropic.MessageParam[] = [
      { role: 'user', content: [{ type: 'text', text: coachUserText(input) }] },
    ];
    try {
      step('reading');
      for (let round = 0; ; round += 1) {
        const lastCall = round >= config.maxToolRounds;
        let wroteFacts = false;
        let message: Anthropic.Message | null;
        let failure: ReturnType<typeof callFailure> | null = null;
        try {
          message = await streamMessage(
            {
              model,
              max_tokens: config.maxTokens,
              output_config: { effort: config.effort, format },
              // The tools and the prompt, shared by all users; then the turns, read back in the next round.
              system: [
                { type: 'text', text: COACH_SYSTEM_PROMPT, cache_control: { type: 'ephemeral' } },
              ],
              ...(lastCall ? {} : { cache_control: { type: 'ephemeral' as const } }),
              tools: COACH_TOOLS,
              ...(lastCall ? { tool_choice: { type: 'none' as const } } : {}),
              messages,
            },
            {
              signal: controller.signal,
              onText: (textSoFar) => {
                if (controller.signal.aborted) return;
                step('writing');
                const partial = partialReading(textSoFar, HeaderSchema);
                if (partial.header) wroteFacts = true;
                handlers.onPartial(partial);
              },
            },
          );
        } catch (error) {
          message = null;
          failure = callFailure(error);
        }
        if (message) {
          const u = message.usage;
          tokens.input += u.input_tokens;
          tokens.cacheWrite += u.cache_creation_input_tokens ?? 0;
          tokens.cacheRead += u.cache_read_input_tokens ?? 0;
          tokens.output += u.output_tokens;
        }

        if (timedOut) return fail('error', 'time-out');
        if (handlers.signal?.aborted) return { reading: null, usage: usage('ok') };
        if (!message) return fail('error', failure?.detail ?? 'error', failure?.apiStatus);
        if (message.stop_reason === 'refusal' || message.stop_reason === 'max_tokens') {
          return fail(message.stop_reason, message.stop_reason);
        }
        // Opus 5.6 can stop so (the SDK does not type it yet): neither its text nor its tool calls count.
        if ((message.stop_reason as string) === 'schema_enforcement_failed') {
          return fail('invalid_output', 'schema_enforcement_failed');
        }

        const calls = message.content.filter(
          (block): block is Anthropic.ToolUseBlock => block.type === 'tool_use',
        );
        // An answer already on its way to the screen is the answer: no tool can change it any more.
        if (message.stop_reason === 'tool_use' && !wroteFacts) {
          if (lastCall) return fail('invalid_output', 'too many tool rounds');
          for (const call of calls) {
            const next = COACH_TOOL_STEPS[call.name];
            if (next) step(next);
          }
          const results = Promise.all(
            calls.map(async (call): Promise<Anthropic.ToolResultBlockParam> => {
              const result = { type: 'tool_result' as const, tool_use_id: call.id };
              try {
                return { ...result, content: await toolbox.run(call.name, call.input) };
              } catch {
                return { ...result, content: 'The tool failed.', is_error: true };
              }
            }),
          );
          messages.push({ role: 'assistant', content: message.content });
          try {
            messages.push({ role: 'user', content: await Promise.race([results, aborted]) });
          } catch {
            if (timedOut) return fail('error', 'time-out');
            return { reading: null, usage: usage('ok') };
          }
          step('writing');
          continue;
        }

        // The answer may come after thinking blocks: read the text block by type, not by position.
        const text = message.content.findLast((block) => block.type === 'text')?.text;
        let json: unknown;
        try {
          json = JSON.parse(text ?? '');
        } catch {
          json = undefined;
        }
        const parsed = CoachReadingSchema.safeParse(json);
        if (!parsed.success) return fail('invalid_output', 'the output does not match the schema');
        return { reading: parsed.data, usage: usage('ok') };
      }
    } finally {
      clearTimeout(timer);
      handlers.signal?.removeEventListener('abort', stop);
    }
  };
}
