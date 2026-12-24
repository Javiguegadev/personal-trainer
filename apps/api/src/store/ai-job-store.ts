import {
  AiJobFailureSchema,
  AiJobKindSchema,
  AiJobStepSchema,
  type AiJob,
  type ExportedAiJob,
} from '@pt/contracts';
import { and, asc, desc, eq, gte, isNull, lt, or, schema, sql, type Db } from '@pt/db';
import type { Store } from '../deps';

const { aiJobs } = schema;

type JobRow = typeof aiJobs.$inferSelect;

const iso = (at: Date | null) => (at ? at.toISOString() : null);

function toJob(row: JobRow): AiJob {
  return {
    id: row.id,
    kind: AiJobKindSchema.parse(row.kind),
    status: row.status,
    step: row.step === null ? null : AiJobStepSchema.parse(row.step),
    failure: row.failure === null ? null : AiJobFailureSchema.parse(row.failure),
    result: row.result ?? null,
    startedAt: row.startedAt.toISOString(),
    finishedAt: iso(row.finishedAt),
    seenAt: iso(row.seenAt),
  };
}

const own = (userId: string, id: string) => and(eq(aiJobs.userId, userId), eq(aiJobs.id, id));

/**
 * AI jobs (spec 028, ADR 009): the row a feature's route stores before it answers 202, updated by the
 * work that runs after the response and read by the app while it waits.
 */
export function createAiJobStore(
  db: Db,
): Pick<
  Store,
  | 'getAiJob'
  | 'findAiJobByRequest'
  | 'findRunningAiJob'
  | 'insertAiJob'
  | 'countAiJobs'
  | 'setAiJobStep'
  | 'finishAiJob'
  | 'markAiJobSeen'
  | 'listUnseenAiJobs'
  | 'deleteAiJobsBefore'
> {
  return {
    async getAiJob(userId, id) {
      const [row] = await db.select().from(aiJobs).where(own(userId, id)).limit(1);
      return row ? toJob(row) : null;
    },

    async findAiJobByRequest(userId, clientRequestId) {
      const [row] = await db
        .select()
        .from(aiJobs)
        .where(and(eq(aiJobs.userId, userId), eq(aiJobs.clientRequestId, clientRequestId)))
        .limit(1);
      return row ? toJob(row) : null;
    },

    async findRunningAiJob(userId, kind) {
      const [row] = await db
        .select()
        .from(aiJobs)
        .where(and(eq(aiJobs.userId, userId), eq(aiJobs.kind, kind), eq(aiJobs.status, 'running')))
        .limit(1);
      return row ? toJob(row) : null;
    },

    async insertAiJob(userId, job) {
      // Any unique index: the request id (a retry) or the one running job of the kind (AC2).
      const inserted = await db
        .insert(aiJobs)
        .values({
          id: job.id,
          userId,
          kind: job.kind,
          status: 'running',
          step: 'reading',
          clientRequestId: job.clientRequestId,
          input: job.input,
          snapshot: job.snapshot ?? null,
          startedAt: job.startedAt,
          createdAt: job.startedAt,
        })
        .onConflictDoNothing()
        .returning({ id: aiJobs.id });
      return inserted.length > 0 ? 'inserted' : 'conflict';
    },

    async countAiJobs(userId, kind, since) {
      const [row] = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(aiJobs)
        .where(
          and(
            eq(aiJobs.userId, userId),
            eq(aiJobs.kind, kind),
            gte(aiJobs.createdAt, since),
            // A job the budget refused never reached the model (AC13).
            sql`${aiJobs.failure} is distinct from 'budget'`,
          ),
        );
      return row?.count ?? 0;
    },

    async setAiJobStep(userId, id, step) {
      await db
        .update(aiJobs)
        .set({ step })
        .where(and(own(userId, id), eq(aiJobs.status, 'running')));
    },

    async finishAiJob(userId, id, outcome, at) {
      const updated = await db
        .update(aiJobs)
        .set({
          status: outcome.status,
          step: null,
          failure: outcome.status === 'failed' ? outcome.failure : null,
          result: outcome.status === 'succeeded' ? outcome.result : null,
          finishedAt: at,
        })
        .where(and(own(userId, id), eq(aiJobs.status, 'running')))
        .returning({ id: aiJobs.id });
      return updated.length > 0;
    },

    async markAiJobSeen(userId, id, at) {
      const updated = await db
        .update(aiJobs)
        .set({ seenAt: sql`coalesce(${aiJobs.seenAt}, ${at.toISOString()}::timestamptz)` })
        .where(own(userId, id))
        .returning({ id: aiJobs.id });
      return updated.length > 0;
    },

    async listUnseenAiJobs(userId, since) {
      const rows = await db
        .select()
        .from(aiJobs)
        .where(
          and(
            eq(aiJobs.userId, userId),
            isNull(aiJobs.seenAt),
            or(gte(aiJobs.finishedAt, since), eq(aiJobs.status, 'running')),
          ),
        )
        .orderBy(desc(aiJobs.startedAt));
      return rows.map(toJob);
    },

    async deleteAiJobsBefore(before) {
      const deleted = await db
        .delete(aiJobs)
        .where(lt(aiJobs.createdAt, before))
        .returning({ id: aiJobs.id });
      return deleted.length;
    },
  };
}

/** The user's jobs for the data export (AC18), oldest first, with their input and snapshot. */
export async function exportAiJobs(db: Db, userId: string): Promise<ExportedAiJob[]> {
  const rows = await db
    .select()
    .from(aiJobs)
    .where(eq(aiJobs.userId, userId))
    .orderBy(asc(aiJobs.createdAt));
  return rows.map((row) => ({
    ...toJob(row),
    input: row.input,
    snapshot: row.snapshot ?? null,
    createdAt: row.createdAt.toISOString(),
  }));
}
