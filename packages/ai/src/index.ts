/**
 * @pt/ai — Claude integration. Imported ONLY by apps/api (enforced by ESLint).
 *
 * Layout:
 *   src/config.ts        models, pricing and the settings of each feature; changing them requires an eval run
 *   src/client.ts        SDK wrapper (injectable `CreateMessage`), usage metering type, errors
 *   src/prompts/<name>/  one folder per feature: system prompt, tools, runner
 *   src/tools/           tools shared by features, such as `get_guideline` (spec 029), which reads `guidelines-v2`
 *   evals/               fixtures + graders; run on any prompt, model or knowledge-base change
 *
 * Features: `label_scan` (spec 006), which reads a nutrition label from a photo; `meal_text` and
 * `meal_photo` (spec 007), which turn a sentence or a plate photo into catalog foods with a tool loop; `meal_correction` (spec 038), which turns "eran dos huevos, sin pan" into operations on that draft; `daily_feedback` (spec 008), which words the notes of a day; `workout_text` (spec 012), which turns a sentence into exercises with sets or an activity; `assistant` (spec 015), which answers questions about the user's targets, session and review from a context slice and `guidelines-v1`; `voice_command` (spec 021), which reads a spoken or typed command into operations with six tools; `meal_plan` (spec 025 part c), which picks the dish versions of a menu on Opus; `workout_program` (spec 030), which designs a weekly gym program on Opus with `get_guideline`; `memory` (spec 032), which finds lasting facts in the user's own sentence; `training_adaptation` (spec 031), which explains the weekly training proposal and picks its swaps on Opus; `coach` (spec 033), the premium chat, which streams an answer after reading weekly stats, `guidelines-v2`, foods and exercises with four tools; `weekly_insights` (spec 035), which words the patterns `core` found in the user's weeks. The onboarding chat
 * was retired (ADR 004, spec 002).
 *
 * Non-negotiables: grounded answers with citations; validated tool inputs; the AI picks catalog IDs +
 * quantities and @pt/core computes and validates; minimal personal data in prompts; never expose keys.
 */
export * from './client';
export * from './config';
export * from './loop';
export * from './prompts/assistant';
export * from './prompts/assistant/partial';
export * from './prompts/assistant/stream';
export * from './prompts/assistant/judge';
export * from './prompts/coach';
export * from './prompts/coach/judge';
export * from './prompts/coach/stream';
export * from './prompts/feedback';
export * from './prompts/guidelines-review';
export * from './prompts/insights';
export * from './prompts/insights/judge';
export * from './prompts/label';
export * from './prompts/meal-plan';
export * from './prompts/meal-plan/judge';
export * from './prompts/meal';
export * from './prompts/meal-correction';
export * from './prompts/memory';
export * from './prompts/memory/notes';
export * from './prompts/training-adaptation';
export * from './prompts/training-adaptation/judge';
export * from './prompts/voice';
export * from './prompts/workout';
export * from './prompts/workout-program';
export * from './prompts/workout-program/judge';
export * from './tools/coach';
export * from './tools/get-guideline';
