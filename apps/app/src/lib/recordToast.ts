import type { WorkoutRecord } from '@pt/core';
import { useSyncExternalStore } from 'react';

/** How long "Nuevo récord en …" stays after a save (spec 024 AC4). */
export const RECORD_TOAST_MS = 8000;

// Outside React: the session screen or the command sheet saves and closes, the tab behind shows it.
let current: readonly WorkoutRecord[] | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<() => void>();

function set(next: readonly WorkoutRecord[] | null): void {
  if (timer) clearTimeout(timer);
  timer = next ? setTimeout(() => set(null), RECORD_TOAST_MS) : null;
  current = next;
  listeners.forEach((listener) => listener());
}

/** The records of a save; nothing when there are none. */
export function offerRecordToast(records: readonly WorkoutRecord[]): void {
  if (records.length > 0) set(records);
}

export function clearRecordToast(): void {
  set(null);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const read = (): readonly WorkoutRecord[] | null => current;

/** The records of the last save while its toast shows, else null. */
export function useRecordToast(): readonly WorkoutRecord[] | null {
  return useSyncExternalStore(subscribe, read, read);
}
