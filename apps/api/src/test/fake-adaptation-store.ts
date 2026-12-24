import type { Program } from '@pt/contracts';
import type { AdaptationProgramWrite, Store, StoredTrainingAdaptation } from '../deps';

interface Host {
  getProgram(userId: string): Promise<Program | null>;
  upsertProgram(userId: string, program: Program): ReturnType<Store['upsertProgram']>;
}

type Row = StoredTrainingAdaptation & { userId: string };

/** The weekly training proposals in memory (spec 031), with the rules of `store/adaptation-store.ts`. */
export class FakeAdaptationStore implements Pick<
  Store,
  | 'listTrainingAdaptations'
  | 'insertTrainingAdaptation'
  | 'setAdaptationJob'
  | 'setAdaptationTexts'
  | 'decideTrainingAdaptation'
  | 'reopenTrainingAdaptation'
> {
  rows: Row[] = [];

  constructor(private readonly host: Host) {}

  private out({ userId: _, ...row }: Row): StoredTrainingAdaptation {
    return structuredClone(row);
  }

  private find(userId: string, weekStart: string) {
    return this.rows.find((r) => r.userId === userId && r.weekStart === weekStart);
  }

  private isLatest(row: Row) {
    return !this.rows.some((r) => r.userId === row.userId && r.weekStart > row.weekStart);
  }

  private async replace(userId: string, write: AdaptationProgramWrite) {
    const current = await this.host.getProgram(userId);
    if (current?.id !== write.next.id || current.recordedAt !== write.expectedRecordedAt) {
      return false;
    }
    return typeof (await this.host.upsertProgram(userId, write.next)) !== 'string';
  }

  listTrainingAdaptations: Store['listTrainingAdaptations'] = async (userId, limit) =>
    this.rows
      .filter((r) => r.userId === userId)
      .sort((a, b) => b.weekStart.localeCompare(a.weekStart))
      .slice(0, limit)
      .map((r) => this.out(r));

  insertTrainingAdaptation: Store['insertTrainingAdaptation'] = async (userId, draft, at) => {
    let row = this.find(userId, draft.weekStart);
    if (!row) {
      row = {
        ...structuredClone(draft),
        userId,
        aiJobId: null,
        texts: null,
        appliedIds: [],
        createdAt: at.toISOString(),
        decidedAt: null,
        deload: null,
        before: null,
      };
      this.rows.push(row);
    }
    return this.out(row);
  };

  setAdaptationJob: Store['setAdaptationJob'] = async (userId, weekStart, jobId) => {
    const row = this.find(userId, weekStart);
    if (row) row.aiJobId ??= jobId;
  };

  setAdaptationTexts: Store['setAdaptationTexts'] = async (userId, weekStart, write) => {
    const row = this.find(userId, weekStart);
    if (row?.status === 'proposed') Object.assign(row, structuredClone(write));
  };

  decideTrainingAdaptation: Store['decideTrainingAdaptation'] = async (
    userId,
    weekStart,
    at,
    { program, ...decision },
  ) => {
    const row = this.find(userId, weekStart);
    if (!row) return 'not_found';
    if (row.status !== 'proposed') return 'decided';
    if (!this.isLatest(row)) return 'stale';
    if (program && !(await this.replace(userId, program))) return 'stale';
    Object.assign(row, structuredClone(decision), { decidedAt: at.toISOString() });
    return 'ok';
  };

  reopenTrainingAdaptation: Store['reopenTrainingAdaptation'] = async (
    userId,
    weekStart,
    program,
  ) => {
    const row = this.find(userId, weekStart);
    if (!row) return 'not_found';
    if (row.decidedAt === null || !this.isLatest(row)) return 'stale';
    if (program && !(await this.replace(userId, program))) return 'stale';
    Object.assign(row, {
      status: 'proposed',
      appliedIds: [],
      before: null,
      deload: null,
      decidedAt: null,
    });
    return 'ok';
  };

  export(userId: string) {
    return this.rows
      .filter((r) => r.userId === userId)
      .sort((a, b) => a.weekStart.localeCompare(b.weekStart))
      .map((r) => this.out(r))
      .map(({ before: _, ...row }) => row);
  }

  deleteUser(userId: string) {
    this.rows = this.rows.filter((r) => r.userId !== userId);
  }
}
