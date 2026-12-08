/**
 * When the assistant's streamed call sends its reading (spec 019): one question, with the time of the
 * first chunk, of the complete facts, of the first text and of the end. About 0.002 USD a run.
 *
 *   node --env-file-if-exists=../../.env node_modules/tsx/dist/cli.mjs evals/stream-timing.ts [low|medium|off]
 */
import { createAssistantStreamer, createStreamFn, type StreamMessage } from '@pt/ai';
import { PROFILES, fixtureContext } from './assistant/fixtures';

async function main() {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) throw new Error('ANTHROPIC_API_KEY is not set');
  const mode = process.argv[2];
  const effort = mode === 'low' || mode === 'medium' ? mode : undefined;
  // 'off': thinking disabled (Haiku 5.5 accepts it at effort high or below).
  const off = mode === 'off';
  const raw = createStreamFn(apiKey);
  // An effort other than the feature's, for the comparison only.
  const stream: StreamMessage =
    effort || off
      ? (params, options) =>
          raw(
            {
              ...params,
              ...(off ? { thinking: { type: 'disabled' as const } } : {}),
              output_config: { ...params.output_config, ...(effort ? { effort } : {}) },
            },
            options,
          )
      : raw;
  const streamer = createAssistantStreamer(stream);
  const started = Date.now();
  const at = () => Date.now() - started;
  let first = -1;
  let facts = -1;
  let text = -1;
  let chunks = 0;
  const result = await streamer(
    {
      context: fixtureContext(PROFILES[0]!, 'es'),
      history: [],
      topic: null,
      question: '¿Por qué tengo este objetivo de calorías y cuánta proteína necesito?',
    },
    {
      onPartial: (partial) => {
        chunks += 1;
        if (first < 0) first = at();
        if (facts < 0 && partial.header) facts = at();
        if (text < 0 && partial.text.length > 0) text = at();
      },
    },
  );
  console.log(
    `chunks ${chunks}: first at ${first} ms, facts at ${facts} ms, text at ${text} ms, end ${at()} ms`,
  );
  console.log(`usage ${JSON.stringify(result.usage)}`);
  console.log(result.reading?.text.slice(0, 200));
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
