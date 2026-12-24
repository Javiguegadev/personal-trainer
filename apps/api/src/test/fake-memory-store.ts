import { randomUUID } from 'node:crypto';
import { MEMORY_LIMITS } from '@pt/contracts';
import type { Store, StoredMemory } from '../deps';

type Row = StoredMemory & { userId: string };

/** The AI's memory in memory (spec 032), with the database's rules. */
export class FakeMemoryStore implements Pick<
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
  rows: Row[] = [];
  disabled = new Set<string>();

  constructor(private readonly host: { hasProfile(userId: string): boolean }) {}

  private out({ userId: _, ...memory }: Row): StoredMemory {
    return structuredClone(memory);
  }

  private find(userId: string, id: string) {
    return this.rows.find((r) => r.userId === userId && r.id === id);
  }

  private full(userId: string) {
    const active = this.rows.filter((r) => r.userId === userId && r.status === 'active');
    return active.length >= MEMORY_LIMITS.activeMax;
  }

  private taken(userId: string, textHash: string) {
    return this.rows.some((r) => r.userId === userId && r.textHash === textHash);
  }

  async listMemories(userId: string) {
    const when = (r: Row) => r.decidedAt ?? r.createdAt;
    return this.rows
      .filter((r) => r.userId === userId)
      .sort((a, b) => when(b).localeCompare(when(a)) || b.id.localeCompare(a.id))
      .map((r) => this.out(r));
  }

  async getMemoryEnabled(userId: string) {
    return this.host.hasProfile(userId) ? !this.disabled.has(userId) : null;
  }

  async setMemoryEnabled(userId: string, enabled: boolean) {
    if (!this.host.hasProfile(userId)) return false;
    if (enabled) this.disabled.delete(userId);
    else this.disabled.add(userId);
    return true;
  }

  async addMemoryProposals(...args: Parameters<Store['addMemoryProposals']>) {
    const [userId, proposals, at] = args;
    const added: StoredMemory[] = [];
    for (const proposal of proposals) {
      if (this.taken(userId, proposal.textHash)) continue;
      const row: Row = {
        ...proposal,
        id: randomUUID(),
        userId,
        patternKey: null,
        status: 'proposed',
        edited: false,
        createdAt: at.toISOString(),
        decidedAt: null,
      };
      this.rows.push(row);
      added.push(this.out(row));
    }
    return added;
  }

  async decideMemory(...args: Parameters<Store['decideMemory']>) {
    const [userId, id, decision, at] = args;
    const row = this.find(userId, id);
    if (!row || (row.status !== 'proposed' && row.status !== decision.status)) return 'not_found';
    if (row.status === decision.status) return this.out(row);
    if (decision.status === 'active') {
      if (this.full(userId)) return 'limit';
      if (decision.text !== undefined && decision.text !== row.text) {
        row.text = decision.text;
        row.edited = true;
      }
    } else {
      row.text = null;
    }
    row.status = decision.status;
    row.decidedAt = at.toISOString();
    return this.out(row);
  }

  async decideMemoryPattern(...args: Parameters<Store['decideMemoryPattern']>) {
    const [userId, pattern, at] = args;
    if (pattern.status === 'active' && this.full(userId)) return 'limit';
    if (this.taken(userId, pattern.textHash)) return 'not_found';
    const row: Row = {
      ...pattern,
      id: randomUUID(),
      userId,
      source: 'pattern',
      edited: false,
      createdAt: at.toISOString(),
      decidedAt: at.toISOString(),
    };
    this.rows.push(row);
    return this.out(row);
  }

  async updateMemoryText(userId: string, id: string, text: string) {
    const row = this.find(userId, id);
    if (row?.status !== 'active') return null;
    row.edited ||= row.text !== text;
    row.text = text;
    return this.out(row);
  }

  async deleteMemory(userId: string, id: string, at: Date) {
    const row = this.find(userId, id);
    if (row?.source === 'pattern') {
      Object.assign(row, {
        status: 'dismissed',
        text: null,
        edited: false,
        decidedAt: at.toISOString(),
      });
    } else {
      this.rows = this.rows.filter((r) => r !== row);
    }
  }

  async deleteMemories(userId: string) {
    this.rows = this.rows.filter((r) => r.userId !== userId);
  }

  async deleteMemoryProposalsBefore(before: Date) {
    const kept = this.rows.filter(
      (r) => r.status !== 'proposed' || Date.parse(r.createdAt) >= before.getTime(),
    );
    const removed = this.rows.length - kept.length;
    this.rows = kept;
    return removed;
  }

  /** Confirmed memories, as if the user had tapped "Recordar". */
  remember(userId: string, notes: readonly Pick<Row, 'category' | 'text'>[]) {
    const at = new Date(0).toISOString();
    for (const note of notes) {
      this.rows.push({
        ...note,
        id: randomUUID(),
        userId,
        source: 'assistant',
        patternKey: null,
        textHash: randomUUID(),
        status: 'active',
        edited: false,
        createdAt: at,
        decidedAt: at,
      });
    }
  }

  deleteUser(userId: string) {
    this.rows = this.rows.filter((r) => r.userId !== userId);
    this.disabled.delete(userId);
  }
}
