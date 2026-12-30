/**
 * @pt/api-client — typed client for apps/api, shared by web and mobile.
 * Every response is validated against @pt/contracts at runtime; errors carry the API's
 * `{ code, fields }` body. TanStack Query hooks live in `./hooks`.
 */
export * from './ai-jobs';
export * from './assistant';
export * from './challenges';
export * from './checkins';
export * from './client';
export * from './community';
export * from './dishes';
export * from './feedback';
export * from './foods';
export * from './health';
export * from './hooks';
export * from './memory';
export * from './meal-photos';
export * from './meal-plan';
export * from './meal-plan-ai';
export * from './workout-program-ai';
export * from './plan';
export * from './professional';
export * from './proposals';
export * from './review';
export * from './safety';
export * from './strength';
export * from './training';
export * from './training-adaptation';
export * from './insights';
export * from './voice';
export * from './water';
export * from './week';
export * from './weights';
