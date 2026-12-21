import type { Locale } from '@pt/contracts';
import type { WorkoutProgramSave } from '@pt/api-client';
import { useSyncExternalStore } from 'react';

/** How long "Guardar programa" can be undone (spec 030 AC12). */
export const PROGRAM_UNDO_MS = 10_000;

/** The last saved program that can still be undone: what to say, and the writes to reverse. */
export interface ProgramUndo {
  message: string;
  saved: WorkoutProgramSave;
  locale: Locale;
}

// Outside React: the program screen offers the undo while it closes, and the tab behind it shows it.
let current: ProgramUndo | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<() => void>();

function set(next: ProgramUndo | null): void {
  if (timer) clearTimeout(timer);
  timer = next ? setTimeout(() => set(null), PROGRAM_UNDO_MS) : null;
  current = next;
  listeners.forEach((listener) => listener());
}

export const offerProgramUndo = (undo: ProgramUndo): void => set(undo);
export const clearProgramUndo = (): void => set(null);

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const read = (): ProgramUndo | null => current;

export function useProgramUndo(): ProgramUndo | null {
  return useSyncExternalStore(subscribe, read, read);
}
