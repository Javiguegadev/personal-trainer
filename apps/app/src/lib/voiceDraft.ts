/**
 * The summary of a voice command being checked (spec 021 AC15): its operations, the "¿Cuál?" choices
 * still open, what was left out and the recipe confirmations answered. It lives in memory so an
 * editor opened from a line ("Editar", a screen above the sheet) can put its draft back (D9). Nothing
 * reaches the API until "Confirmar"; closing the sheet drops it.
 */
import type {
  MealType,
  Portion,
  VoiceCandidates,
  VoiceCommandResponse,
  VoiceDropped,
  VoiceOperation,
} from '@pt/contracts';
import { editVoiceMealItem, type VoiceEditResult, type VoiceRow } from '@pt/core';
import { useSyncExternalStore } from 'react';
import { newId } from './id';

export type VoiceRecipeConfirmation = 'total_quantity' | 'oil';

/** Its key is local, for the list and the editors: an operation has no id until it is written. */
export type VoiceSummaryRow = VoiceRow;

export interface VoiceChoice {
  key: string;
  candidates: VoiceCandidates;
}

export interface VoiceSummary {
  /** In the order said; a chosen candidate goes last. */
  rows: VoiceSummaryRow[];
  choices: VoiceChoice[];
  dropped: VoiceDropped[];
  painMentioned: boolean;
  /** The recipe confirmations answered "Es correcto", by row key (AC8). */
  confirmed: Record<string, VoiceRecipeConfirmation[]>;
}

type Draft = Extract<VoiceCommandResponse, { status: 'draft' }>;

let summary: VoiceSummary | null = null;
const listeners = new Set<() => void>();

function set(next: VoiceSummary | null): void {
  summary = next;
  for (const listener of listeners) listener();
}

function update(change: (current: VoiceSummary) => VoiceSummary): void {
  if (summary) set(change(summary));
}

/** A draft just answered becomes the summary; null drops it (closing the sheet, "Corregir"). */
export function setVoiceSummary(draft: Draft | null): void {
  set(
    draft === null
      ? null
      : {
          rows: draft.operations.map((op) => ({ key: newId(), op })),
          choices: draft.candidates.map((candidates) => ({ key: newId(), candidates })),
          dropped: draft.dropped,
          painMentioned: draft.painMentioned,
          confirmed: {},
        },
  );
}

/** "Quitar" on a line (AC15). */
export function removeVoiceRow(key: string): void {
  update((s) => ({ ...s, rows: s.rows.filter((row) => row.key !== key) }));
}

/** "Quitar" on one food of a meal: the meal goes with its last food. */
export function removeVoiceMealItem(key: string, index: number): void {
  update((s) => ({
    ...s,
    rows: s.rows.flatMap((row) => {
      if (row.key !== key) return [row];
      const { op } = row;
      if (op.kind !== 'log_meal_items' && op.kind !== 'plan_meal_items') return [row];
      const items = op.items.filter((_, i) => i !== index);
      return items.length === 0 ? [] : [{ key, op: { ...op, items } }];
    }),
  }));
}

/**
 * The portion sheet of one food of a meal (D9): its portion, or another meal of the same day. Refused
 * (above 2000 g) it changes nothing and says why.
 */
export function editVoiceMealRow(
  key: string,
  index: number,
  portion: Portion,
  mealType: MealType,
): VoiceEditResult<unknown> {
  if (!summary) return { ok: false, reason: 'nothing_to_change' };
  const edited = editVoiceMealItem(summary.rows, { key, index, portion, mealType }, newId());
  if (edited.ok) set({ ...summary, rows: edited.value });
  return edited;
}

/**
 * An editor put its draft back (D9). Its values changed, so the recipe questions answered before go;
 * `confirmed` are those answered in the editor itself.
 */
export function replaceVoiceRow(
  key: string,
  op: VoiceOperation,
  confirmed: readonly VoiceRecipeConfirmation[] = [],
): void {
  update((s) => ({
    ...s,
    rows: s.rows.map((row) => (row.key === key ? { key, op } : row)),
    confirmed: { ...s.confirmed, [key]: [...confirmed] },
  }));
}

/** "¿Cuál?" (AC9): the option tapped joins the summary; null ("Ninguno") drops the choice. */
export function chooseVoiceCandidate(choiceKey: string, option: number | null): void {
  update((s) => {
    const choice = s.choices.find((c) => c.key === choiceKey);
    const picked = option === null ? undefined : choice?.candidates.options[option];
    return {
      ...s,
      choices: s.choices.filter((c) => c.key !== choiceKey),
      rows: picked ? [...s.rows, { key: newId(), op: picked }] : s.rows,
    };
  });
}

/** "Es correcto" on a recipe's question (AC8). */
export function confirmVoiceRecipe(key: string, confirmation: VoiceRecipeConfirmation): void {
  update((s) => ({
    ...s,
    confirmed: { ...s.confirmed, [key]: [...(s.confirmed[key] ?? []), confirmation] },
  }));
}

export const readVoiceSummary = (): VoiceSummary | null => summary;

/** The operation of a line, for an editor opened over the sheet (D9); null once the summary is gone. */
export function readVoiceLine<K extends VoiceOperation['kind']>(
  key: string,
  kinds: readonly K[],
): Extract<VoiceOperation, { kind: K }> | null {
  const op = summary?.rows.find((row) => row.key === key)?.op;
  return op && (kinds as readonly string[]).includes(op.kind)
    ? (op as Extract<VoiceOperation, { kind: K }>)
    : null;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useVoiceSummary(): VoiceSummary | null {
  return useSyncExternalStore(
    subscribe,
    () => summary,
    () => summary,
  );
}
