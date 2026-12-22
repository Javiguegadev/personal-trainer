import { createHash } from 'node:crypto';
import { AiUnavailableError } from '@pt/ai';
import {
  MEMORY_LIMITS,
  type Memory,
  type MemoryCategory,
  type MemoryDecision,
  type MemoryListQuery,
  type MemoryListResponse,
  type MemoryNote,
  type MemoryPattern,
  type MemoryPatternDecision,
  type MemoryProposeRequest,
  type MemoryProposeResponse,
  type MemoryRefusal,
} from '@pt/contracts';
import {
  addDays,
  assistantSafetySignals,
  memoryCandidates,
  memoryKey,
  memoryPatterns,
  memoryScreen,
  skipsModel,
} from '@pt/core';
import type { Deps, StoredMemory } from '../deps';
import { recordAiCall, recordAiFailure } from './ai-budget';
import { withinDailyCap } from './entitlements';
import type { Catalog } from './foods';
import { effectiveMe } from './targets';

/** Tied to the user, so equal memories of two accounts do not share a hash. */
const hashOf = (userId: string, key: string) =>
  createHash('sha256').update(`${userId}:${key}`).digest('hex');

/** A stored memory as the app reads it; null once dismissed (it has no text). */
function toMemory(row: StoredMemory): Memory | null {
  if (row.text === null || row.status === 'dismissed') return null;
  const { id, category, text, source, status, edited, createdAt, decidedAt } = row;
  return { id, category, text, source, status, edited, createdAt, decidedAt };
}

const EMPTY: MemoryProposeResponse = { proposals: [], pointers: [] };

/**
 * The confirmed memories a prompt may read (spec 032 AC12, AC14), newest first; none with the switch
 * off. `@pt/core` (`memoriesFor`) then keeps the categories of each feature.
 */
export async function memoryNotes(
  deps: Pick<Deps, 'store'>,
  userId: string,
): Promise<MemoryNote[]> {
  const [enabled, rows] = await Promise.all([
    deps.store.getMemoryEnabled(userId),
    deps.store.listMemories(userId),
  ]);
  if (enabled !== true) return [];
  return rows.flatMap((row) =>
    row.status === 'active' && row.text !== null
      ? [{ category: row.category, text: row.text }]
      : [],
  );
}

/** The daily cron: proposals nobody answered in 30 days. */
export async function deleteExpiredMemoryProposals(
  deps: Pick<Deps, 'store' | 'now'>,
): Promise<number> {
  const before = deps.now().getTime() - MEMORY_LIMITS.proposedDays * 86_400_000;
  return deps.store.deleteMemoryProposalsBefore(new Date(before));
}

const PATTERN_CATEGORY: Record<Exclude<MemoryPattern['kind'], 'training_days'>, MemoryCategory> = {
  usual_food: 'food',
  training_time: 'schedule',
};

export type MemoryWriteResult =
  | { status: 'ok'; memory: Memory | null }
  | { status: 'not_found' }
  /** 409 `memory_limit` (AC11). */
  | { status: 'limit' }
  /** 400 `memory_not_allowed` with the reason (AC10). */
  | { status: 'not_allowed'; reason: MemoryRefusal };

const written = (row: StoredMemory | 'not_found' | 'limit'): MemoryWriteResult =>
  typeof row === 'string' ? { status: row } : { status: 'ok', memory: toMemory(row) };

/**
 * The AI's memory (spec 032). The user's sentence and the memories' texts are never logged nor put in
 * an error.
 */
export function createMemoryService(deps: Deps, getCatalog: () => Promise<Catalog>) {
  const { store } = deps;

  /**
   * The habits not decided yet (AC5), from the curated catalog's foods only (spec 025 D39). Drinks stay
   * out: "sueles desayunar café solo" would present a skipped breakfast as a habit.
   */
  async function patternsOf(
    userId: string,
    query: MemoryListQuery,
    rows: readonly StoredMemory[],
  ): Promise<MemoryPattern[]> {
    const { profile } = await effectiveMe(deps, userId);
    if (!profile) return [];
    const from = addDays(query.today, -(MEMORY_LIMITS.patternDays - 1));
    const [catalog, items, workouts] = await Promise.all([
      getCatalog(),
      store.listMealItems(userId, from, query.today),
      store.listWorkouts(userId, from, query.today),
    ]);
    return memoryPatterns({
      today: query.today,
      timeZone: query.timeZone,
      flags: profile.safetyFlags,
      mealItems: items.filter((item) => {
        const food = item.foodId === null ? undefined : catalog.byId.get(item.foodId);
        return food?.origin === 'catalog' && food.unit !== 'ml';
      }),
      workouts,
      activities: profile.plannedActivities,
      decided: new Set(rows.flatMap((row) => (row.patternKey === null ? [] : [row.patternKey]))),
    });
  }

  return {
    /** `GET /me/memories` (AC7, AC12): with the switch off, no pattern is computed. */
    async list(userId: string, query: MemoryListQuery): Promise<MemoryListResponse> {
      const [stored, rows] = await Promise.all([
        store.getMemoryEnabled(userId),
        store.listMemories(userId),
      ]);
      const enabled = stored ?? true;
      const memories = rows.flatMap((row) => toMemory(row) ?? []);
      return {
        enabled,
        proposals: memories.filter((m) => m.status === 'proposed'),
        patterns: enabled ? await patternsOf(userId, query, rows) : [],
        active: memories.filter((m) => m.status === 'active'),
      };
    },

    /**
     * `POST /me/memories/propose` (AC1–AC4, AC6): one call to the model, screened by `@pt/core`. It
     * never fails for the app: no profile, the switch off, a safety term, the cap, the budget or a
     * failed call all answer empty.
     */
    async propose(userId: string, request: MemoryProposeRequest): Promise<MemoryProposeResponse> {
      // AC3: before anything else, so a sentence with a safety term never reaches this model.
      if (skipsModel(assistantSafetySignals(request.text))) return EMPTY;
      const [enabled, { profile }] = await Promise.all([
        store.getMemoryEnabled(userId),
        effectiveMe(deps, userId),
      ]);
      if (enabled !== true || !profile) return EMPTY;
      if (!(await withinDailyCap(deps, userId, 'memory'))) return EMPTY;

      let found;
      try {
        found = await deps.findMemories(request);
      } catch (failure) {
        if (!(failure instanceof AiUnavailableError)) throw failure;
        await recordAiFailure(deps, userId, failure);
        return EMPTY;
      }
      const { proposals, pointers } = memoryCandidates(found.reading, profile.safetyFlags);
      const refused = found.reading.items.length - proposals.length - pointers.length;
      // What was refused is not kept: only how many (spec 032 Safety).
      await recordAiCall(deps, userId, {
        ...found.usage,
        ...(refused > 0 ? { status: `screened:${refused}` as const } : {}),
      });

      // AC6: the hashes hold the first wordings; an edited text is compared as it is now.
      const rows = await store.listMemories(userId);
      const known = new Set(
        rows.flatMap((row) => (row.text === null ? [] : [memoryKey(row.text)])),
      );
      const waiting = rows.filter((row) => row.status === 'proposed').length;
      const fresh = proposals
        .filter((p) => !known.has(memoryKey(p.text)))
        .slice(0, Math.max(0, MEMORY_LIMITS.proposedMax - waiting));
      const stored = await store.addMemoryProposals(
        userId,
        fresh.map((p) => ({
          ...p,
          source: request.source,
          textHash: hashOf(userId, memoryKey(p.text)),
        })),
        deps.now(),
      );
      return { proposals: stored.flatMap((row) => toMemory(row) ?? []), pointers };
    },

    /** `POST /me/memories/{id}/decision` (AC8, AC10, AC11). */
    async decide(userId: string, id: string, decision: MemoryDecision): Promise<MemoryWriteResult> {
      if (decision.decision === 'dismiss') {
        return written(await store.decideMemory(userId, id, { status: 'dismissed' }, deps.now()));
      }
      const { text } = decision;
      const reason = text === undefined ? null : memoryScreen(text);
      if (reason) return { status: 'not_allowed', reason };
      return written(await store.decideMemory(userId, id, { status: 'active', text }, deps.now()));
    },

    /** `POST /me/memories/patterns/decision`: only a habit the logs show now can be decided. */
    async decidePattern(
      userId: string,
      decision: MemoryPatternDecision,
    ): Promise<MemoryWriteResult> {
      const [enabled, rows] = await Promise.all([
        store.getMemoryEnabled(userId),
        store.listMemories(userId),
      ]);
      if (enabled !== true) return { status: 'not_found' };
      const patterns = await patternsOf(userId, decision, rows);
      const pattern = patterns.find((p) => p.key === decision.patternKey);
      if (!pattern) return { status: 'not_found' };
      const row = { patternKey: pattern.key, textHash: hashOf(userId, pattern.key) };
      if (decision.decision === 'dismiss') {
        const category =
          pattern.kind === 'training_days' ? 'schedule' : PATTERN_CATEGORY[pattern.kind];
        return written(
          await store.decideMemoryPattern(
            userId,
            { ...row, category, text: null, status: 'dismissed' },
            deps.now(),
          ),
        );
      }
      // The gym days are a pointer to "Mi semana", never a memory (AC5).
      if (pattern.kind === 'training_days') return { status: 'not_found' };
      const reason = memoryScreen(decision.text);
      if (reason) return { status: 'not_allowed', reason };
      return written(
        await store.decideMemoryPattern(
          userId,
          {
            ...row,
            category: PATTERN_CATEGORY[pattern.kind],
            text: decision.text,
            status: 'active',
          },
          deps.now(),
        ),
      );
    },

    /** `PATCH /me/memories/{id}` (AC9, AC10): an active memory. */
    async update(userId: string, id: string, text: string): Promise<MemoryWriteResult> {
      const reason = memoryScreen(text);
      if (reason) return { status: 'not_allowed', reason };
      return written((await store.updateMemoryText(userId, id, text)) ?? 'not_found');
    },
  };
}
