import type { AiJob, ExportedAiJob } from '@pt/contracts';
import type { Store } from '../deps';

interface StoredJob extends AiJob {
  userId: string;
  clientRequestId: string;
  input: unknown;
  snapshot: unknown;
  createdAt: string;
}

type JobMethods =
  | 'getAiJob'
  | 'findAiJobByRequest'
  | 'findRunningAiJob'
  | 'insertAiJob'
  | 'countAiJobs'
  | 'setAiJobStep'
  | 'finishAiJob'
  | 'markAiJobSeen'
  | 'listUnseenAiJobs'
  | 'deleteAiJobsBefore';

const view = ({
  userId: _u,
  clientRequestId: _r,
  input: _i,
  snapshot: _s,
  createdAt: _c,
  ...job
}: StoredJob): AiJob => structuredClone(job);

/** AI jobs in memory (spec 028), same semantics as `store/ai-job-store.ts`. */
export class FakeAiJobStore implements Pick<Store, JobMethods> {
  /** Every job of every user; tests may read and change them. */
  jobs: StoredJob[] = [];

  private own(userId: string, id: string) {
    return this.jobs.find((j) => j.userId === userId && j.id === id);
  }

  async getAiJob(userId: string, id: string) {
    const job = this.own(userId, id);
    return job ? view(job) : null;
  }

  async findAiJobByRequest(userId: string, clientRequestId: string) {
    const job = this.jobs.find((j) => j.userId === userId && j.clientRequestId === clientRequestId);
    return job ? view(job) : null;
  }

  async findRunningAiJob(userId: string, kind: AiJob['kind']) {
    const job = this.jobs.find(
      (j) => j.userId === userId && j.kind === kind && j.status === 'running',
    );
    return job ? view(job) : null;
  }

  insertAiJob: Store['insertAiJob'] = async (userId, job) => {
    const taken = this.jobs.some(
      (j) =>
        j.userId === userId &&
        (j.clientRequestId === job.clientRequestId ||
          (j.kind === job.kind && j.status === 'running')),
    );
    if (taken || this.jobs.some((j) => j.id === job.id)) return 'conflict';
    const at = job.startedAt.toISOString();
    this.jobs.push({
      id: job.id,
      userId,
      kind: job.kind,
      status: 'running',
      step: 'reading',
      failure: null,
      result: null,
      startedAt: at,
      finishedAt: null,
      seenAt: null,
      clientRequestId: job.clientRequestId,
      input: structuredClone(job.input),
      snapshot: structuredClone(job.snapshot ?? null),
      createdAt: at,
    });
    return 'inserted';
  };

  async countAiJobs(userId: string, kind: AiJob['kind'], since: Date) {
    const from = since.toISOString();
    return this.jobs.filter(
      (j) =>
        j.userId === userId && j.kind === kind && j.createdAt >= from && j.failure !== 'budget',
    ).length;
  }

  setAiJobStep: Store['setAiJobStep'] = async (userId, id, step) => {
    const job = this.own(userId, id);
    if (job?.status === 'running') job.step = step;
  };

  finishAiJob: Store['finishAiJob'] = async (userId, id, outcome, at) => {
    const job = this.own(userId, id);
    if (job?.status !== 'running') return false;
    job.status = outcome.status;
    job.step = null;
    job.failure = outcome.status === 'failed' ? outcome.failure : null;
    job.result = outcome.status === 'succeeded' ? structuredClone(outcome.result) : null;
    job.finishedAt = at.toISOString();
    return true;
  };

  async markAiJobSeen(userId: string, id: string, at: Date) {
    const job = this.own(userId, id);
    if (!job) return false;
    job.seenAt ??= at.toISOString();
    return true;
  }

  async listUnseenAiJobs(userId: string, since: Date) {
    const from = since.toISOString();
    return this.jobs
      .filter(
        (j) =>
          j.userId === userId &&
          j.seenAt === null &&
          ((j.finishedAt !== null && j.finishedAt >= from) || j.status === 'running'),
      )
      .sort((a, b) => b.startedAt.localeCompare(a.startedAt))
      .map(view);
  }

  async deleteAiJobsBefore(before: Date) {
    const cutoff = before.toISOString();
    const kept = this.jobs.filter((j) => j.createdAt >= cutoff);
    const deleted = this.jobs.length - kept.length;
    this.jobs = kept;
    return deleted;
  }

  export(userId: string): ExportedAiJob[] {
    return this.jobs
      .filter((j) => j.userId === userId)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      .map((j) => ({
        ...view(j),
        input: structuredClone(j.input),
        snapshot: structuredClone(j.snapshot),
        createdAt: j.createdAt,
      }));
  }

  deleteUser(userId: string) {
    this.jobs = this.jobs.filter((j) => j.userId !== userId);
  }
}
