import type { PlanChanges } from '@pt/core';
import { useSyncExternalStore } from 'react';

/** How long a plan change can be undone (spec 013 AC6, AC11, AC12, AC20). */
export const PLAN_UNDO_MS = 5000;
/** An accepted menu: its planned meals can be removed for longer (spec 025 AC8). */
export const MENU_UNDO_MS = 10_000;

/** The last plan change that can still be undone: what to say, and the change that undoes it. */
export interface PlanUndo {
  message: string;
  /** Stamped with the time of the undo when it is sent (`stampChanges`), so it wins. */
  undo: PlanChanges;
}

// Outside React: a sheet offers the undo while it closes, and the screen behind it shows it.
let current: PlanUndo | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<() => void>();

function set(next: PlanUndo | null, ms = PLAN_UNDO_MS): void {
  if (timer) clearTimeout(timer);
  timer = next ? setTimeout(() => set(null), ms) : null;
  current = next;
  listeners.forEach((listener) => listener());
}

/** `ms`: a longer window for a bigger change (an accepted menu, spec 025 AC8: 10 s). */
export function offerPlanUndo(undo: PlanUndo, ms = PLAN_UNDO_MS): void {
  set(undo, ms);
}

export function clearPlanUndo(): void {
  set(null);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const read = (): PlanUndo | null => current;

export function usePlanUndo(): PlanUndo | null {
  return useSyncExternalStore(subscribe, read, read);
}
