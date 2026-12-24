import { MEMORY_LIMITS, type ExportedMemory } from '@pt/contracts';
import { and, count, desc, eq, lt, schema, sql, type Db } from '@pt/db';
import type { Store, StoredMemory } from '../deps';

const { userMemories, profiles } = schema;

type Row = typeof userMemories.$inferSelect;
type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

const toMemory = (row: Row): StoredMemory => ({
  id: row.id,
  category: row.category,
  text: row.text,
  source: row.source,
  patternKey: row.patternKey,
  textHash: row.textHash,
  status: row.status,
  edited: row.edited,
  createdAt: row.createdAt.toISOString(),
  decidedAt: row.decidedAt?.toISOString() ?? null,
});

/** The row lock serialises the decisions of one user, so two at once cannot pass the limit (AC11). */
async function limitReached(tx: Tx, userId: string): Promise<boolean> {
  await tx.select({ id: profiles.id }).from(profiles).where(eq(profiles.id, userId)).for('update');
  const [row] = await tx
    .select({ active: count() })
    .from(userMemories)
    .where(and(eq(userMemories.userId, userId), eq(userMemories.status, 'active')));
  return (row?.active ?? 0) >= MEMORY_LIMITS.activeMax;
}

/** What the AI remembers of a user (spec 032). A dismissed row keeps its hash and never a text. */
export function createMemoryStore(
  db: Db,
): Pick<
  Store,
  | 'listMemories'
  | 'getMemoryEnabled'
  | 'setMemoryEnabled'
  | 'addMemoryProposals'
  | 'decideMemory'
  | 'decideMemoryPattern'
  | 'updateMemoryText'
  | 'deleteMemory'
  | 'deleteMemories'
  | 'deleteMemoryProposalsBefore'
> {
  const own = (userId: string, id: string) =>
    and(eq(userMemories.id, id), eq(userMemories.userId, userId));

  return {
    async listMemories(userId) {
      const rows = await db
        .select()
        .from(userMemories)
        .where(eq(userMemories.userId, userId))
        .orderBy(
          desc(sql`coalesce(${userMemories.decidedAt}, ${userMemories.createdAt})`),
          desc(userMemories.id),
        );
      return rows.map(toMemory);
    },

    async getMemoryEnabled(userId) {
      const [row] = await db
        .select({ enabled: profiles.memoryEnabled })
        .from(profiles)
        .where(eq(profiles.id, userId));
      return row?.enabled ?? null;
    },

    async setMemoryEnabled(userId, enabled, at) {
      const updated = await db
        .update(profiles)
        .set({ memoryEnabled: enabled, updatedAt: at })
        .where(eq(profiles.id, userId))
        .returning({ id: profiles.id });
      return updated.length > 0;
    },

    async addMemoryProposals(userId, proposals, at) {
      if (proposals.length === 0) return [];
      // AC6: the same proposal is stored once, also when two requests race.
      const rows = await db
        .insert(userMemories)
        .values(proposals.map((p) => ({ ...p, userId, createdAt: at })))
        .onConflictDoNothing({ target: [userMemories.userId, userMemories.textHash] })
        .returning();
      return rows.map(toMemory);
    },

    async decideMemory(userId, id, decision, at) {
      return db.transaction(async (tx) => {
        const full = decision.status === 'active' && (await limitReached(tx, userId));
        const [row] = await tx.select().from(userMemories).where(own(userId, id)).for('update');
        // A repeated decision (a retry after a lost answer) changes nothing.
        if (!row || (row.status !== 'proposed' && row.status !== decision.status)) {
          return 'not_found';
        }
        if (row.status === decision.status) return toMemory(row);
        if (full) return 'limit';
        const [stored] = await tx
          .update(userMemories)
          .set(
            decision.status === 'dismissed'
              ? { status: 'dismissed', text: null, edited: false, decidedAt: at }
              : {
                  status: 'active',
                  decidedAt: at,
                  ...(decision.text !== undefined && decision.text !== row.text
                    ? { text: decision.text, edited: true }
                    : {}),
                },
          )
          .where(own(userId, id))
          .returning();
        return stored ? toMemory(stored) : 'not_found';
      });
    },

    async decideMemoryPattern(userId, pattern, at) {
      return db.transaction(async (tx) => {
        if (pattern.status === 'active' && (await limitReached(tx, userId))) return 'limit';
        const [stored] = await tx
          .insert(userMemories)
          .values({ ...pattern, source: 'pattern', userId, createdAt: at, decidedAt: at })
          .onConflictDoNothing({ target: [userMemories.userId, userMemories.textHash] })
          .returning();
        return stored ? toMemory(stored) : 'not_found';
      });
    },

    async updateMemoryText(userId, id, text) {
      const [row] = await db
        .update(userMemories)
        .set({
          text,
          edited: sql`${userMemories.edited} or ${userMemories.text} is distinct from ${text}`,
        })
        .where(and(own(userId, id), eq(userMemories.status, 'active')))
        .returning();
      return row ? toMemory(row) : null;
    },

    async deleteMemory(userId, id, at) {
      await db.transaction(async (tx) => {
        // The logs would propose a deleted habit again at once: it is left as dismissed, without text.
        await tx
          .update(userMemories)
          .set({ status: 'dismissed', text: null, edited: false, decidedAt: at })
          .where(and(own(userId, id), eq(userMemories.source, 'pattern')));
        await tx
          .delete(userMemories)
          .where(and(own(userId, id), sql`${userMemories.source} <> 'pattern'`));
      });
    },

    async deleteMemories(userId) {
      await db.delete(userMemories).where(eq(userMemories.userId, userId));
    },

    async deleteMemoryProposalsBefore(before) {
      const rows = await db
        .delete(userMemories)
        .where(and(eq(userMemories.status, 'proposed'), lt(userMemories.createdAt, before)))
        .returning({ id: userMemories.id });
      return rows.length;
    },
  };
}

/** The memory in "Descargar mis datos" (AC18): every state; a dismissed one has no text left. */
export async function exportMemories(
  store: Pick<Store, 'listMemories' | 'getMemoryEnabled'>,
  userId: string,
): Promise<{ memories: ExportedMemory[]; memoryEnabled: boolean }> {
  const [memories, enabled] = await Promise.all([
    store.listMemories(userId),
    store.getMemoryEnabled(userId),
  ]);
  return {
    memories: memories.map(
      ({ id, category, text, source, status, edited, createdAt, decidedAt }) => ({
        id,
        category,
        text,
        source,
        status,
        edited,
        createdAt,
        decidedAt,
      }),
    ),
    memoryEnabled: enabled ?? true,
  };
}
