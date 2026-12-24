import {
  MEMORY_LIMITS,
  type ExportedMemory,
  type Locale,
  type Memory,
  type MemoryCategory,
  type MemoryNote,
  type MemoryProposeRequest,
  type MemoryReading,
} from '@pt/contracts';
import { memoryKey, normalizeAssistantText } from '@pt/core';

/** A memory as the mock stores it (spec 032): `key` stands for the API's hash. */
export type StoredMockMemory = ExportedMemory & { key: string; patternKey: string | null };

export interface MockMemoryRecord {
  memories: StoredMockMemory[];
  memoryEnabled: boolean;
}

export const emptyMemoryRecord = (): MockMemoryRecord => ({ memories: [], memoryEnabled: true });

interface Rule {
  match: RegExp;
  kind: MemoryReading['items'][number]['kind'];
  text: Record<Locale, string>;
}

/**
 * The mock's stand-in for the memory model: no AI, a few phrases, screened by `@pt/core` as the API
 * does. "[503]" makes the call fail, which shows nothing (AC2).
 */
const RULES: readonly Rule[] = [
  {
    match: /no me gusta la prensa|i (don't|do not) like the leg press/,
    kind: 'training',
    text: { es: 'No te gusta la prensa', en: 'You do not like the leg press' },
  },
  {
    match: /prefiero (las )?mancuernas|i prefer dumbbells/,
    kind: 'training',
    text: { es: 'Prefieres las mancuernas', en: 'You prefer dumbbells' },
  },
  {
    match: /me (gusta|encanta) (la comida |el )?picante|i (like|love) spicy/,
    kind: 'food',
    text: { es: 'Te gusta la comida picante', en: 'You like spicy food' },
  },
  {
    match: /entre semana ceno con mis hijos|i have dinner with my kids/,
    kind: 'schedule',
    text: {
      es: 'Entre semana cenas con tus hijos',
      en: 'On weekdays you have dinner with your kids',
    },
  },
  {
    match: /prefiero respuestas cortas|i prefer short answers/,
    kind: 'other',
    text: { es: 'Prefieres respuestas cortas', en: 'You prefer short answers' },
  },
  {
    match: /no me gusta el (pescado|brocoli)|i (don't|do not) like (fish|broccoli)/,
    kind: 'dislikes',
    text: { es: 'No te gusta el pescado', en: 'You do not like fish' },
  },
  {
    match: /soy (vegetarian|vegan)|me duele|alergi|i am (vegetarian|vegan)|allergic/,
    kind: 'profile',
    text: { es: 'Está en tus datos', en: 'It is in your details' },
  },
  {
    match: /entreno los (lunes|martes|miercoles|jueves|viernes)|i train on (monday|tuesday)/,
    kind: 'week',
    text: { es: 'Entrenas entre semana', en: 'You train on weekdays' },
  },
];

export function mockMemoryReading({
  text,
  locale,
}: MemoryProposeRequest): MemoryReading | 'unavailable' {
  const plain = normalizeAssistantText(text);
  if (plain.includes('[503]')) return 'unavailable';
  return {
    items: RULES.filter((rule) => rule.match.test(plain)).map((rule) => ({
      kind: rule.kind,
      text: rule.text[locale],
    })),
  };
}

/** A stored memory as the API answers it; null once dismissed. */
export function toMockMemory(row: StoredMockMemory): Memory | null {
  const { id, category, text, source, status, edited, createdAt, decidedAt } = row;
  if (text === null || status === 'dismissed') return null;
  return { id, category, text, source, status, edited, createdAt, decidedAt };
}

export const exportMockMemories = (record: MockMemoryRecord) => ({
  memories: record.memories.map(
    ({ key: _key, patternKey: _pattern, ...memory }): ExportedMemory => memory,
  ),
  memoryEnabled: record.memoryEnabled,
});

/** What the three prompts read (AC12, AC14). */
export const mockMemoryNotes = (record: MockMemoryRecord): MemoryNote[] =>
  record.memoryEnabled
    ? newestMemories(record).flatMap((m) =>
        m.status === 'active' && m.text !== null ? [{ category: m.category, text: m.text }] : [],
      )
    : [];

/** The latest decided or proposed first, as the API. */
export const newestMemories = (record: MockMemoryRecord): StoredMockMemory[] =>
  [...record.memories].sort((a, b) =>
    (b.decidedAt ?? b.createdAt).localeCompare(a.decidedAt ?? a.createdAt),
  );

export const memoryLimitReached = (record: MockMemoryRecord): boolean =>
  record.memories.filter((m) => m.status === 'active').length >= MEMORY_LIMITS.activeMax;

/** Stores what is not known yet in any state (AC6), up to ten waiting. */
export function addMockProposals(
  record: MockMemoryRecord,
  proposals: readonly MemoryNote[],
  source: MemoryProposeRequest['source'],
  at: string,
): Memory[] {
  const added: Memory[] = [];
  for (const { category, text } of proposals) {
    const key = memoryKey(text);
    const known = record.memories.some(
      (m) => m.key === key || (m.text !== null && memoryKey(m.text) === key),
    );
    const waiting = record.memories.filter((m) => m.status === 'proposed').length;
    if (known || waiting >= MEMORY_LIMITS.proposedMax) continue;
    const row = newMockMemory({ category, text, source, status: 'proposed', key, at });
    record.memories.push(row);
    added.push(toMockMemory(row)!);
  }
  return added;
}

export function newMockMemory(input: {
  category: MemoryCategory;
  text: string | null;
  source: StoredMockMemory['source'];
  status: StoredMockMemory['status'];
  key: string;
  patternKey?: string;
  at: string;
}): StoredMockMemory {
  const { at, patternKey = null, ...row } = input;
  return {
    ...row,
    id: globalThis.crypto.randomUUID(),
    patternKey,
    edited: false,
    createdAt: at,
    decidedAt: row.status === 'proposed' ? null : at,
  };
}
