import { z } from 'zod';
import { PremiumJobFeatureSchema } from './entitlements';

/**
 * AI jobs (spec 028, ADR 009): the long AI work of a premium feature runs in the request's function
 * after a 202, and the app polls the job. Each kind's spec (025c, 030) adds its request and result
 * schemas; here the result is `unknown`.
 */
export const AI_JOB_LIMITS = {
  /** The work stops itself after this long (Vercel Hobby cuts a function at 300 s). */
  runMs: 240_000,
  /** A job still `running` this long after it started is read and stored as failed `timeout` (AC3). */
  staleMs: 300_000,
  /** A job (input, snapshot, result) is deleted this many days after it was created (AC7). */
  retentionDays: 30,
  /** `GET /me/ai-jobs?unseen=true` lists the jobs that finished this many hours ago at most (AC4). */
  unseenHours: 24,
  /** How often the app reads a running job while its wait screen is open. */
  pollMs: 2_000,
} as const;

const datetime = z.iso.datetime({ offset: true });

/** One kind per premium feature that runs as a job: its name is also the feature's cap and `ai_usage.feature`. */
export const AiJobKindSchema = PremiumJobFeatureSchema;
export type AiJobKind = z.infer<typeof AiJobKindSchema>;

export const AiJobStatusSchema = z.enum(['running', 'succeeded', 'failed', 'cancelled']);
export type AiJobStatus = z.infer<typeof AiJobStatusSchema>;

/** The real progress of a job, for the wait in steps of spec 019 (AC3). */
export const AiJobStepSchema = z.enum(['reading', 'choosing', 'checking']);
export type AiJobStep = z.infer<typeof AiJobStepSchema>;

/**
 * Why a job failed (AC6): the model failed or refused; the daily budget refused its call (it does not
 * count against the cap); its output failed the schema; it ran past `staleMs`; anything else.
 */
export const AiJobFailureSchema = z.enum([
  'ai_unavailable',
  'budget',
  'invalid_output',
  'timeout',
  'error',
]);
export type AiJobFailure = z.infer<typeof AiJobFailureSchema>;

/** A job as its owner reads it (AC3). */
export const AiJobSchema = z.object({
  id: z.uuid(),
  kind: AiJobKindSchema,
  status: AiJobStatusSchema,
  /** Null once the job finished. */
  step: AiJobStepSchema.nullable(),
  failure: AiJobFailureSchema.nullable(),
  /** The kind's result once `succeeded`, validated by its schema; null otherwise. */
  result: z.unknown().nullable(),
  startedAt: datetime,
  finishedAt: datetime.nullable(),
  seenAt: datetime.nullable(),
});
export type AiJob = z.infer<typeof AiJobSchema>;

/** What every start request carries: a retry with the same id finds the same job (AC2). */
export const AiJobStartFieldsSchema = z.object({ clientRequestId: z.uuid() });
export type AiJobStartFields = z.infer<typeof AiJobStartFieldsSchema>;

/** 202 of a start route, and 409 `job_running` with the running job (AC1, AC2). */
export const AiJobStartResponseSchema = z.object({ job: AiJobSchema });
export type AiJobStartResponse = z.infer<typeof AiJobStartResponseSchema>;

/** 409 `job_running` of a start route: the error and the running job, which the app follows (AC2). */
export const AiJobRunningResponseSchema = AiJobStartResponseSchema.extend({
  code: z.literal('job_running'),
  message: z.string(),
});
export type AiJobRunningResponse = z.infer<typeof AiJobRunningResponseSchema>;

export const AiJobParamsSchema = z.object({ id: z.uuid() });

/** `GET /me/ai-jobs?unseen=true`: the only list there is (AC4). */
export const AiJobListQuerySchema = z.object({ unseen: z.literal('true') });
export type AiJobListQuery = z.infer<typeof AiJobListQuerySchema>;

export const AiJobListResponseSchema = z.object({ jobs: z.array(AiJobSchema) });
export type AiJobListResponse = z.infer<typeof AiJobListResponseSchema>;

/** `GET /internal/cron/daily` (AC7). */
export const CronDailyResponseSchema = z.object({
  deletedJobs: z.number().int().min(0),
  /** Memory proposals nobody answered in 30 days (spec 032). */
  deletedMemories: z.number().int().min(0),
  /** Push devices not refreshed in 90 days, or gone according to Expo (spec 034 AC12). */
  deletedDevices: z.number().int().min(0),
  /** Photos of meals without foods for 24 hours (spec 043 AC8). */
  deletedPhotos: z.number().int().min(0),
  /** Photo files left without their row or their account (spec 043 AC15). */
  deletedPhotoFiles: z.number().int().min(0),
});
export type CronDailyResponse = z.infer<typeof CronDailyResponseSchema>;

/** A job in "Descargar mis datos" (AC18): also what was asked and what the model saw. */
export const ExportedAiJobSchema = AiJobSchema.extend({
  input: z.unknown(),
  snapshot: z.unknown().nullable(),
  createdAt: datetime,
});
export type ExportedAiJob = z.infer<typeof ExportedAiJobSchema>;
