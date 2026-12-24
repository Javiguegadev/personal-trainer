import { INSIGHT_AI_LIMITS } from '@pt/contracts';
import type { Store, StoredWeeklyInsights } from '../deps';

type Row = StoredWeeklyInsights & { userId: string };

/** The weekly insights in memory (spec 035), with the rules of `store/insight-store.ts`. */
export class FakeInsightStore implements Pick<
  Store,
  'listWeeklyInsights' | 'insertWeeklyInsights' | 'takeInsightCall' | 'setInsightTexts'
> {
  rows: Row[] = [];

  private out({ userId: _, ...row }: Row): StoredWeeklyInsights {
    return structuredClone(row);
  }

  private find(userId: string, weekStart: string) {
    return this.rows.find((r) => r.userId === userId && r.weekStart === weekStart);
  }

  listWeeklyInsights: Store['listWeeklyInsights'] = async (userId, limit) =>
    this.rows
      .filter((r) => r.userId === userId)
      .sort((a, b) => b.weekStart.localeCompare(a.weekStart))
      .slice(0, limit)
      .map((r) => this.out(r));

  insertWeeklyInsights: Store['insertWeeklyInsights'] = async (userId, draft, at) => {
    const known = this.find(userId, draft.weekStart);
    if (known) return this.out(known);
    const row: Row = structuredClone({
      ...draft,
      userId,
      texts: null,
      aiCalls: 0,
      createdAt: at.toISOString(),
    });
    this.rows.push(row);
    return this.out(row);
  };

  takeInsightCall: Store['takeInsightCall'] = async (userId, weekStart) => {
    const row = this.find(userId, weekStart);
    if (!row || row.aiCalls >= INSIGHT_AI_LIMITS.callsPerWeek) return false;
    row.aiCalls++;
    return true;
  };

  setInsightTexts: Store['setInsightTexts'] = async (userId, weekStart, texts) => {
    const row = this.find(userId, weekStart);
    if (row) row.texts = structuredClone(texts);
  };

  export(userId: string) {
    return this.rows
      .filter((r) => r.userId === userId)
      .sort((a, b) => a.weekStart.localeCompare(b.weekStart))
      .map((r) => this.out(r))
      .map(({ aiCalls: _, ...row }) => row);
  }

  deleteUser(userId: string) {
    this.rows = this.rows.filter((r) => r.userId !== userId);
  }
}
