/**
 * Model and effort per AI feature (CLAUDE.md: Haiku 5.5 for fast/high-volume, Opus 5.5 for planning and
 * coaching). Changing a feature's model or effort requires an eval run.
 */
export const MODELS = {
  haiku: 'claude-haiku-5-5',
  opus: 'claude-opus-5-5',
  /** The coach (spec 033 D25). The other Opus features keep the model their evals passed with. */
  opus56: 'claude-opus-5-6',
  /** Eval-only: the fidelity review of the knowledge base (spec 029 AC12). */
  fable: 'claude-fable-5-2',
} as const;
export type ModelId = (typeof MODELS)[keyof typeof MODELS];

/** USD per million tokens (prompts ≤ 100K tokens for Haiku 5.5). Used for `ai_usage.cost_usd`. */
export const PRICING_USD_PER_MTOK: Record<ModelId, { input: number; output: number }> = {
  'claude-haiku-5-5': { input: 0.1, output: 0.5 },
  'claude-opus-5-5': { input: 4, output: 20 },
  'claude-opus-5-6': { input: 4, output: 20 },
  'claude-fable-5-2': { input: 8, output: 40 },
};

/** Settings of one AI feature. */
export interface FeatureConfig {
  model: ModelId;
  effort: 'low' | 'medium' | 'high';
  /** Includes adaptive thinking tokens. */
  maxTokens: number;
  /** Tool round-trips per user message before we give up. */
  maxToolRounds: number;
}

/** Add each new feature here. */
export const FEATURES = {
  /**
   * Reads a nutrition label from a photo (spec 006): one call, no tools. Low effort: it is a
   * transcription, and thinking counts towards `maxTokens`. Provisional until the label eval runs.
   */
  label_scan: { model: MODELS.haiku, effort: 'low', maxTokens: 2048, maxToolRounds: 0 },
  /**
   * A meal from a sentence or a plate photo (spec 007): the model searches our catalog with
   * `search_foods` (two rounds at most) and returns catalog refs with portions. Low effort: matching
   * names and reading quantities. Provisional until the meal evals run.
   */
  meal_text: { model: MODELS.haiku, effort: 'low', maxTokens: 4096, maxToolRounds: 2 },
  meal_photo: { model: MODELS.haiku, effort: 'low', maxTokens: 4096, maxToolRounds: 2 },
  /**
   * "Corregir" (spec 038): a sentence changes the rows of a meal draft. The same tool and rounds as the
   * meal sentence; core checks every operation. Low effort: the eval passed
   * on 2026-12-28 (78 of 79 cases).
   */
  meal_correction: { model: MODELS.haiku, effort: 'low', maxTokens: 4096, maxToolRounds: 2 },
  /**
   * Words the daily feedback (spec 008): one call, no tools. Core found the observations and computed
   * every number; the model writes 1–3 short notes and picks foods among core's candidates. Low effort:
   * short wording. Provisional until the feedback eval runs.
   */
  daily_feedback: { model: MODELS.haiku, effort: 'low', maxTokens: 1024, maxToolRounds: 0 },
  /**
   * A workout from a sentence (spec 012): one call, no tools. The whole exercise catalog is in the
   * cached system prompt, so the model picks refs and reads the numbers said; core checks them. Low
   * effort: matching names and reading notations. The workout eval passed with these settings on
   * 2026-11-24 (177 of 178 sentences, `apps/api/evals/workout-text/`).
   */
  workout_text: { model: MODELS.haiku, effort: 'low', maxTokens: 4096, maxToolRounds: 0 },
  /**
   * The questions assistant (spec 015): one call, no tools. The instructions and the guideline
   * passages are the cached system prompt; the context slice, the history and the question are the
   * user turn. Haiku first; the eval decides between Haiku 5.5 and Opus 5.5 (AC18). Medium effort: at
   * `low` it misread passages (ranges, readiness rules) on the first run (2026-11-27); 4096 tokens: at
   * 1500 the adaptive thinking hit `max_tokens` on 2 of 209 questions. Provisional until the eval passes.
   */
  assistant: { model: MODELS.haiku, effort: 'medium', maxTokens: 4096, maxToolRounds: 0 },
  /**
   * A voice or typed command (spec 021): the model reads the catalog and the user's own items with six
   * tools (two rounds at most) and returns operations with refs; core checks them and computes every
   * number. Low effort, as the meal sentence; 8192 tokens: a command may hold up to 10 operations.
   * The reading comes through a non-strict `answer` tool (spec 021 D33). The voice command eval passed
   * with these settings on 2026-12-08 (248 of 259 cases, `apps/api/evals/voice-command/`).
   */
  voice_command: { model: MODELS.haiku, effort: 'low', maxTokens: 8192, maxToolRounds: 2 },
  /**
   * The AI meal plan (spec 025 part c, premium): the model picks a dish version for each meal of up to
   * 7 days from the dishes the user may eat (a compact list in the user turn, D31: no tool), with a
   * short reason per day; core checks every pick and scales the portions. Opus 5.5 (planning).
   * Medium effort and 16000 tokens (thinking included) are provisional until the meal plan eval runs.
   */
  meal_plan: { model: MODELS.opus, effort: 'medium', maxTokens: 16_000, maxToolRounds: 0 },
  /**
   * The AI workout program (spec 030, premium): the model picks sessions and exercises by key from the
   * allowed catalog list of the user turn, reads `guidelines-v2` with `get_guideline` (three rounds at
   * most) and answers through a non-strict `answer` tool; core checks every pick and number (AC9). Opus
   * 5.5 (planning). Medium effort and 16000 tokens are provisional until the program eval runs (AC14).
   */
  workout_program: { model: MODELS.opus, effort: 'medium', maxTokens: 16_000, maxToolRounds: 3 },
  /**
   * Explains the weekly training proposal and picks its swaps (spec 031, premium): one call, no tools; core
   * computed the changes and checks every text and pick. Opus 5.5 (adaptation). Medium effort and 6000
   * tokens (thinking included) passed the adaptation eval on 2026-12-22 (AC17).
   */
  training_adaptation: { model: MODELS.opus, effort: 'medium', maxTokens: 6000, maxToolRounds: 0 },
  /**
   * The coach (spec 033, premium): the assistant's slice plus four read-only tools, three rounds at most,
   * streamed. Opus 5.6 (D25); its eval also runs Haiku 5.5 with the same tools (AC21). Medium
   * effort and 8000 tokens (thinking included) are provisional until that eval runs.
   */
  coach: { model: MODELS.opus56, effort: 'medium', maxTokens: 8000, maxToolRounds: 3 },
  /**
   * Finds lasting facts in the user's own sentence (spec 032): one call, no tools; core screens every
   * candidate and the user confirms it. Provisional until the memory eval runs (AC20).
   */
  memory: { model: MODELS.haiku, effort: 'low', maxTokens: 2048, maxToolRounds: 0 },
  /**
   * Words the patterns of the user's weeks (spec 035, premium): one call, no tools; core found the facts and
   * checks every text. Haiku although it is premium: the numbers come done. Provisional until its eval runs
   * (AC11).
   */
  weekly_insights: { model: MODELS.haiku, effort: 'low', maxTokens: 4096, maxToolRounds: 0 },
} as const satisfies Record<string, FeatureConfig>;
/** The name stored in `ai_usage.feature`. */
export type AiFeature = keyof typeof FEATURES;

/**
 * A cached prefix against the input price: writing it (5 minutes) and reading it back. The other features
 * count every input token at the full price, an upper bound; the coach sends its prefix again in every
 * tool round, where that would count several times what is billed (spec 033).
 */
const CACHE_WRITE_RATE = 1.25;
const CACHE_READ_RATE: Record<ModelId, number> = {
  'claude-haiku-5-5': 0.1,
  'claude-opus-5-5': 0.05,
  'claude-opus-5-6': 0.05,
  'claude-fable-5-2': 0.025,
};

/** The price of one call with its cache reads and writes at their own rates. */
export function cachedCostUsd(
  model: ModelId,
  tokens: { input: number; cacheWrite: number; cacheRead: number; output: number },
): number {
  const input =
    tokens.input + tokens.cacheWrite * CACHE_WRITE_RATE + tokens.cacheRead * CACHE_READ_RATE[model];
  return costUsd(model, input, tokens.output);
}

export function costUsd(model: ModelId, inputTokens: number, outputTokens: number): number {
  const p = PRICING_USD_PER_MTOK[model];
  return (inputTokens * p.input + outputTokens * p.output) / 1_000_000;
}
