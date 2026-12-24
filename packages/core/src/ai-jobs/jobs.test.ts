import type { AiJob } from '@pt/contracts';
import { describe, expect, it } from 'vitest';
import {
  canCancelJob,
  jobCountsForCap,
  jobsRetentionCutoff,
  jobView,
  unseenJobsCutoff,
} from './jobs';

const STARTED = '2026-12-17T10:00:00.000Z';
const at = (seconds: number) => new Date(Date.parse(STARTED) + seconds * 1000);

const running: AiJob = {
  id: '00000000-0000-4000-8000-000000000001',
  kind: 'meal_plan',
  status: 'running',
  step: 'choosing',
  failure: null,
  result: null,
  startedAt: STARTED,
  finishedAt: null,
  seenAt: null,
};

describe('a job as it is read (spec 028 AC3)', () => {
  it('keeps a running job until 300 s after it started', () => {
    expect(jobView(running, at(299))).toEqual({ job: running, timedOut: false });
  });

  it('reads a job still running at 300 s as failed with timeout, finished then', () => {
    expect(jobView(running, at(300))).toEqual({
      job: {
        ...running,
        status: 'failed',
        step: null,
        failure: 'timeout',
        finishedAt: at(300).toISOString(),
      },
      timedOut: true,
    });
  });

  it('never changes a finished job', () => {
    const done: AiJob = {
      ...running,
      status: 'succeeded',
      step: null,
      result: { days: [] },
      finishedAt: at(40).toISOString(),
    };
    expect(jobView(done, at(10_000))).toEqual({ job: done, timedOut: false });
  });
});

describe('cancel, cap, retention and unseen (spec 028 AC4, AC5, AC7, AC13)', () => {
  it('cancels only a running job', () => {
    expect(canCancelJob(running)).toBe(true);
    expect(canCancelJob({ ...running, status: 'succeeded' })).toBe(false);
    expect(canCancelJob({ ...running, status: 'cancelled' })).toBe(false);
  });

  it('counts every job against the cap but one the budget refused', () => {
    expect(jobCountsForCap({ failure: null })).toBe(true);
    expect(jobCountsForCap({ failure: 'timeout' })).toBe(true);
    expect(jobCountsForCap({ failure: 'ai_unavailable' })).toBe(true);
    expect(jobCountsForCap({ failure: 'budget' })).toBe(false);
  });

  it('keeps jobs 30 days and lists the unseen ones of the last 24 h', () => {
    const now = new Date('2026-12-31T12:00:00.000Z');
    expect(jobsRetentionCutoff(now).toISOString()).toBe('2026-12-01T12:00:00.000Z');
    expect(unseenJobsCutoff(now).toISOString()).toBe('2026-12-30T12:00:00.000Z');
  });
});
