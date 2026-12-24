import type { ExportedWeeklyChallenge } from '@pt/contracts';
import type { StoredAchievement } from '@pt/core';
import type { Store, StoredChallenges } from '../deps';

type Row = StoredChallenges & { userId: string; rulesVersion: string; createdAt: string };

/** The challenges and achievements in memory (spec 036), with the rules of `store/challenge-store.ts`. */
export class FakeChallengeStore implements Pick<
  Store,
  | 'getChallengesEnabled'
  | 'setChallengesEnabled'
  | 'listChallengeWeeks'
  | 'insertChallengeWeek'
  | 'chooseChallenge'
  | 'completeChallenge'
  | 'listAchievements'
  | 'addAchievements'
  | 'markChallengesSeen'
> {
  rows: Row[] = [];
  achievements = new Map<string, StoredAchievement[]>();
  disabled = new Set<string>();

  private out({ userId: _, rulesVersion: _r, createdAt: _c, ...row }: Row): StoredChallenges {
    return structuredClone(row);
  }

  private find(userId: string, weekStart: string) {
    return this.rows.find((r) => r.userId === userId && r.weekStart === weekStart);
  }

  getChallengesEnabled: Store['getChallengesEnabled'] = async (userId) =>
    !this.disabled.has(userId);

  setChallengesEnabled: Store['setChallengesEnabled'] = async (userId, enabled) => {
    if (enabled) this.disabled.delete(userId);
    else this.disabled.add(userId);
    return true;
  };

  listChallengeWeeks: Store['listChallengeWeeks'] = async (userId) =>
    this.rows
      .filter((r) => r.userId === userId)
      .sort((a, b) => b.weekStart.localeCompare(a.weekStart))
      .map((r) => this.out(r));

  insertChallengeWeek: Store['insertChallengeWeek'] = async (userId, week, at) => {
    const known = this.find(userId, week.weekStart);
    if (known) return this.out(known);
    const row: Row = structuredClone({
      ...week,
      userId,
      chosenKind: null,
      completedOn: null,
      points: 0,
      seen: false,
      createdAt: at.toISOString(),
    });
    this.rows.push(row);
    return this.out(row);
  };

  chooseChallenge: Store['chooseChallenge'] = async (userId, weekStart, kind) => {
    const row = this.find(userId, weekStart);
    if (!row || row.completedOn !== null) return false;
    row.chosenKind = kind;
    return true;
  };

  completeChallenge: Store['completeChallenge'] = async (userId, write) => {
    const row = this.find(userId, write.weekStart);
    if (!row || row.completedOn !== null || row.chosenKind !== write.kind) return false;
    row.completedOn = write.completedOn;
    row.points = write.points;
    return true;
  };

  listAchievements: Store['listAchievements'] = async (userId) =>
    structuredClone(this.achievements.get(userId) ?? []);

  addAchievements: Store['addAchievements'] = async (userId, achievements) => {
    const stored = this.achievements.get(userId) ?? [];
    const fresh = achievements.filter((a) => !stored.some((s) => s.code === a.code));
    this.achievements.set(userId, [...stored, ...fresh.map((a) => ({ ...a, seen: false }))]);
  };

  markChallengesSeen: Store['markChallengesSeen'] = async (
    userId,
    { challenges, achievements },
  ) => {
    for (const row of this.rows) {
      if (row.userId === userId && challenges.includes(row.weekStart)) row.seen = true;
    }
    for (const a of this.achievements.get(userId) ?? []) {
      if (achievements.includes(a.code)) a.seen = true;
    }
  };

  export(userId: string) {
    return {
      weeklyChallenges: this.rows
        .filter((r) => r.userId === userId)
        .sort((a, b) => a.weekStart.localeCompare(b.weekStart))
        .map(({ userId: _, seen: _s, ...row }): ExportedWeeklyChallenge =>
          structuredClone({
            ...row,
            offers: [...row.offers],
          }),
        ),
      achievements: (this.achievements.get(userId) ?? []).map(({ seen: _, ...a }) => a),
      challengesEnabled: !this.disabled.has(userId),
    };
  }

  deleteUser(userId: string) {
    this.rows = this.rows.filter((r) => r.userId !== userId);
    this.achievements.delete(userId);
    this.disabled.delete(userId);
  }
}
