import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { z } from 'zod';
import { AiUnavailableError, type AiCallStatus, type AiUsage, type CreateMessage } from './client';
import { FEATURES, costUsd, type AiFeature } from './config';

/** Runs one tool call and returns the text of its result. A thrown error becomes an error result. */
export type ToolHandler = (name: string, input: unknown) => Promise<string>;

export interface StructuredToolLoop<T> {
  feature: AiFeature;
  /**
   * Stable: the cached prefix with the tools. A string is cached as one block; blocks are sent as
   * given, so the caller places the breakpoints (spec 012: the instructions plus the catalog).
   */
  system: string | Anthropic.TextBlockParam[];
  /** Empty for one call without tools (`maxToolRounds` 0). */
  tools: Anthropic.Tool[];
  /** The first user turn: the input of this request. */
  content: Anthropic.ContentBlockParam[];
  /** The final answer, as a structured output. */
  schema: z.ZodType<T>;
  /**
   * When set, the final answer is the input of a last, non-strict tool named `answer` (with this
   * description) instead of a structured output. For a schema past the limits of structured outputs
   * (16 parameters with a union across a request): the grammar is not compiled, so Zod alone checks
   * the answer, and a wrong one goes back to the model once with what is wrong.
   */
  answerTool?: { description: string };
  handleTool: ToolHandler;
  /** The whole loop, every call included. */
  timeoutMs: number;
  /**
   * One call's own time limit, when longer than the client's 30 s (spec 025c: Opus writing a week's
   * menu). The SDK retries a call that timed out; `timeoutMs` still ends the loop.
   */
  callTimeoutMs?: number;
  /** Aborts the loop from outside (an AI job's time is up, spec 028). */
  signal?: AbortSignal;
  /** Disables the thinking (spec 019 AC14, the assistant's switch); absent: the feature's default. */
  thinkingOff?: boolean;
}

/** The name of the final tool of `answerTool` loops. */
export const ANSWER_TOOL_NAME = 'answer';

/** The answer tool for a schema: the JSON schema of its input, without the `$schema` key. */
export function answerToolFor(schema: z.ZodType, description: string): Anthropic.Tool {
  const inputSchema: Record<string, unknown> = z.toJSONSchema(schema, { io: 'input' });
  delete inputSchema.$schema;
  return {
    name: ANSWER_TOOL_NAME,
    description,
    input_schema: inputSchema as Anthropic.Tool.InputSchema,
  };
}

/** What is wrong with an answer, for the model: paths and expectations, never the values. */
function answerIssues(error: z.ZodError): string {
  const issues = error.issues
    .slice(0, 10)
    .map((issue) => `- ${issue.path.join('.') || '(root)'}: ${issue.message}`);
  return `The answer does not match the input schema. Call ${ANSWER_TOOL_NAME} again, fixed:\n${issues.join('\n')}`;
}

export interface StructuredToolResult<T> {
  output: T;
  usage: AiUsage;
}

/**
 * A short manual tool loop that ends in a structured output (spec 007): the model calls our tools at
 * most `FEATURES[feature].maxToolRounds` times, then answers with JSON that must match `schema` (a
 * structured output, or the input of the `answer` tool with `answerTool`).
 * Tokens of every call are added into one `ai_usage` row. Throws `AiUnavailableError` with that usage
 * on an API error, a time-out, a refusal, `max_tokens`, too many tool rounds or an invalid answer.
 *
 * The assistant turns are appended unchanged (thinking blocks included), as the API requires.
 */
export async function runStructuredToolLoop<T>(
  createMessage: CreateMessage,
  loop: StructuredToolLoop<T>,
  now: () => number = Date.now,
): Promise<StructuredToolResult<T>> {
  const config = FEATURES[loop.feature];
  const startedAt = now();
  let inputTokens = 0;
  let outputTokens = 0;
  const usage = (status: AiCallStatus): AiUsage => ({
    feature: loop.feature,
    model: config.model,
    inputTokens,
    outputTokens,
    costUsd: costUsd(config.model, inputTokens, outputTokens),
    latencyMs: now() - startedAt,
    status,
  });
  const fail = (status: Exclude<AiCallStatus, 'ok'>, message: string): never => {
    throw new AiUnavailableError(status, usage(status), `${loop.feature}: ${message}`);
  };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), loop.timeoutMs);
  const abort = () => controller.abort();
  if (loop.signal?.aborted) controller.abort();
  loop.signal?.addEventListener('abort', abort, { once: true });
  const tools = loop.answerTool
    ? [...loop.tools, answerToolFor(loop.schema, loop.answerTool.description)]
    : loop.tools;
  const outputConfig: Anthropic.OutputConfig = loop.answerTool
    ? { effort: config.effort }
    : { effort: config.effort, format: zodOutputFormat(loop.schema) };
  const messages: Anthropic.MessageParam[] = [{ role: 'user', content: loop.content }];
  let toolRounds = 0;
  let answerRetried = false;
  try {
    for (;;) {
      let message: Anthropic.Message;
      try {
        message = await createMessage(
          {
            model: config.model,
            max_tokens: config.maxTokens,
            output_config: outputConfig,
            ...(loop.thinkingOff ? { thinking: { type: 'disabled' as const } } : {}),
            // Tools render before the system prompt: one breakpoint here caches both.
            system:
              typeof loop.system === 'string'
                ? [{ type: 'text', text: loop.system, cache_control: { type: 'ephemeral' } }]
                : loop.system,
            ...(tools.length ? { tools } : {}),
            messages,
          },
          loop.callTimeoutMs === undefined
            ? { signal: controller.signal }
            : { signal: controller.signal, timeout: loop.callTimeoutMs },
        );
      } catch (error) {
        if (controller.signal.aborted) return fail('error', 'time-out');
        // A 400 says which part of the request it refuses (never the user's words): keep it for the logs.
        const detail =
          error instanceof Anthropic.APIError
            ? `API error ${error.status}${error.status === 400 ? `: ${error.message.slice(0, 300)}` : ''}`
            : 'error';
        return fail('error', detail);
      }
      const u = message.usage;
      inputTokens +=
        u.input_tokens + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0);
      outputTokens += u.output_tokens;

      if (message.stop_reason === 'refusal' || message.stop_reason === 'max_tokens') {
        return fail(message.stop_reason, message.stop_reason);
      }
      const calls = message.content.filter(
        (block): block is Anthropic.ToolUseBlock => block.type === 'tool_use',
      );
      const answer = loop.answerTool
        ? calls.find((block) => block.name === ANSWER_TOOL_NAME)
        : undefined;
      if (answer) {
        const parsed = loop.schema.safeParse(answer.input);
        if (parsed.success) return { output: parsed.data, usage: usage('ok') };
        if (answerRetried) return fail('invalid_output', 'the answer does not match the schema');
        answerRetried = true;
        // Every tool call of the turn needs a result: the others are not run, the answer comes first.
        messages.push({ role: 'assistant', content: message.content });
        messages.push({
          role: 'user',
          content: calls.map((block): Anthropic.ToolResultBlockParam => ({
            type: 'tool_result',
            tool_use_id: block.id,
            content:
              block === answer
                ? answerIssues(parsed.error)
                : `Not run: fix the ${ANSWER_TOOL_NAME} call first.`,
            is_error: true,
          })),
        });
        continue;
      }
      if (message.stop_reason === 'tool_use') {
        if (toolRounds >= config.maxToolRounds) {
          return fail('invalid_output', 'too many tool rounds');
        }
        toolRounds++;
        messages.push({ role: 'assistant', content: message.content });
        // Every result goes back in one user turn, so parallel calls keep working.
        const results = await Promise.all(
          calls.map(async (block): Promise<Anthropic.ToolResultBlockParam> => {
            try {
              const content = await loop.handleTool(block.name, block.input);
              return { type: 'tool_result', tool_use_id: block.id, content };
            } catch {
              return {
                type: 'tool_result',
                tool_use_id: block.id,
                content: 'The tool failed.',
                is_error: true,
              };
            }
          }),
        );
        messages.push({ role: 'user', content: results });
        continue;
      }

      // The answer may come after thinking blocks: read the text block by type, not by position. An
      // `answerTool` loop takes a JSON answer written as text too.
      const text = message.content.find((block) => block.type === 'text')?.text;
      let json: unknown;
      try {
        json = JSON.parse(text ?? '');
      } catch {
        json = undefined;
      }
      const parsed = loop.schema.safeParse(json);
      if (!parsed.success) return fail('invalid_output', 'the output does not match the schema');
      return { output: parsed.data, usage: usage('ok') };
    }
  } finally {
    clearTimeout(timer);
    loop.signal?.removeEventListener('abort', abort);
  }
}
