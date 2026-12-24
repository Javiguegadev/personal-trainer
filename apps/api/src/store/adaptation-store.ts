import type { AdaptationReason, DeloadWeek, ExportedTrainingAdaptation } from '@pt/contracts';
import { and, asc, desc, eq, isNull, schema, type Db } from '@pt/db';
import type { Store, StoredTrainingAdaptation } from '../deps';
import { writeProgramIn } from './training-store';

const { trainingAdaptations, workoutPrograms } = schema;

type Row = typeof trainingAdaptations.$inferSelect;
type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

const deloadOf = (row: Row): DeloadWeek | null =>
  row.deloadFrom && row.deloadTo ? { from: row.deloadFrom, to: row.deloadTo } : null;

const toAdaptation = (row: Row): StoredTrainingAdaptation => ({
  weekStart: row.weekStart,
  programId: row.programId,
  status: row.status,
  changes: row.changes,
  reasons: row.reasons as AdaptationReason[],
  inputs: row.inputs,
  rulesVersion: row.rulesVersion,
  aiJobId: row.aiJobId,
  texts: row.texts,
  appliedIds: row.appliedIds,
  createdAt: row.createdAt.toISOString(),
  decidedAt: row.decidedAt?.toISOString() ?? null,
  deload: deloadOf(row),
  before: row.before,
});

const ofWeek = (userId: string, weekStart: string) =>
  and(eq(trainingAdaptations.userId, userId), eq(trainingAdaptations.weekStart, weekStart));

/** The proposals, oldest first, for "Descargar mis datos" (spec 031 AC18). */
export async function exportTrainingAdaptations(
  db: Db,
  userId: string,
): Promise<ExportedTrainingAdaptation[]> {
  const rows = await db
    .select()
    .from(trainingAdaptations)
    .where(eq(trainingAdaptations.userId, userId))
    .orderBy(asc(trainingAdaptations.weekStart));
  return rows.map(toAdaptation).map(({ before: _, ...adaptation }) => adaptation);
}

/** Locks the week's row and says whether it is the user's latest one. */
async function lockWeek(tx: Tx, userId: string, weekStart: string) {
  const [row] = await tx
    .select()
    .from(trainingAdaptations)
    .where(ofWeek(userId, weekStart))
    .for('update');
  if (!row) return null;
  const [latest] = await tx
    .select({ weekStart: trainingAdaptations.weekStart })
    .from(trainingAdaptations)
    .where(eq(trainingAdaptations.userId, userId))
    .orderBy(desc(trainingAdaptations.weekStart))
    .limit(1);
  return { row, isLatest: latest?.weekStart === weekStart };
}

/** Writes the routine only while it is the one that was read. */
async function replaceProgram(
  tx: Tx,
  userId: string,
  write: NonNullable<Parameters<Store['decideTrainingAdaptation']>[3]['program']>,
): Promise<boolean> {
  const [current] = await tx
    .select({ recordedAt: workoutPrograms.recordedAt })
    .from(workoutPrograms)
    .where(
      and(
        eq(workoutPrograms.id, write.next.id),
        eq(workoutPrograms.userId, userId),
        isNull(workoutPrograms.deletedAt),
      ),
    )
    .for('update');
  if (current?.recordedAt.getTime() !== Date.parse(write.expectedRecordedAt)) return false;
  return (await writeProgramIn(tx, userId, write.next)) === null;
}

/** The weekly training proposals (spec 031). */
export function createAdaptationStore(
  db: Db,
): Pick<
  Store,
  | 'listTrainingAdaptations'
  | 'insertTrainingAdaptation'
  | 'setAdaptationJob'
  | 'setAdaptationTexts'
  | 'decideTrainingAdaptation'
  | 'reopenTrainingAdaptation'
> {
  return {
    async listTrainingAdaptations(userId, limit) {
      const rows = await db
        .select()
        .from(trainingAdaptations)
        .where(eq(trainingAdaptations.userId, userId))
        .orderBy(desc(trainingAdaptations.weekStart))
        .limit(limit);
      return rows.map(toAdaptation);
    },

    async insertTrainingAdaptation(userId, draft, at) {
      await db
        .insert(trainingAdaptations)
        .values({ userId, ...draft, createdAt: at })
        // Two first reads at once: the first one stored wins, the second reads it back.
        .onConflictDoNothing({
          target: [trainingAdaptations.userId, trainingAdaptations.weekStart],
        });
      const [row] = await db
        .select()
        .from(trainingAdaptations)
        .where(ofWeek(userId, draft.weekStart));
      return toAdaptation(row!);
    },

    async setAdaptationJob(userId, weekStart, jobId) {
      await db
        .update(trainingAdaptations)
        .set({ aiJobId: jobId })
        .where(and(ofWeek(userId, weekStart), isNull(trainingAdaptations.aiJobId)));
    },

    async setAdaptationTexts(userId, weekStart, { texts, changes }) {
      await db
        .update(trainingAdaptations)
        .set({ texts, changes })
        .where(and(ofWeek(userId, weekStart), eq(trainingAdaptations.status, 'proposed')));
    },

    async decideTrainingAdaptation(userId, weekStart, at, decision) {
      return db.transaction(async (tx) => {
        const locked = await lockWeek(tx, userId, weekStart);
        if (!locked) return 'not_found';
        if (locked.row.status !== 'proposed') return 'decided';
        if (!locked.isLatest) return 'stale';
        if (decision.program && !(await replaceProgram(tx, userId, decision.program))) {
          return 'stale';
        }
        await tx
          .update(trainingAdaptations)
          .set({
            status: decision.status,
            appliedIds: decision.appliedIds,
            before: decision.before,
            deloadFrom: decision.deload?.from ?? null,
            deloadTo: decision.deload?.to ?? null,
            decidedAt: at,
          })
          .where(eq(trainingAdaptations.id, locked.row.id));
        return 'ok';
      });
    },

    async reopenTrainingAdaptation(userId, weekStart, program) {
      return db.transaction(async (tx) => {
        const locked = await lockWeek(tx, userId, weekStart);
        if (!locked) return 'not_found';
        const decided = locked.row.status === 'accepted' || locked.row.status === 'rejected';
        if (!decided || !locked.isLatest) return 'stale';
        if (program && !(await replaceProgram(tx, userId, program))) return 'stale';
        await tx
          .update(trainingAdaptations)
          .set({
            status: 'proposed',
            appliedIds: [],
            before: null,
            deloadFrom: null,
            deloadTo: null,
            decidedAt: null,
          })
          .where(eq(trainingAdaptations.id, locked.row.id));
        return 'ok';
      });
    },
  };
}
