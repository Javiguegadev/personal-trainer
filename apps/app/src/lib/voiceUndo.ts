import { VOICE_COMMAND_LIMITS, type Locale } from '@pt/contracts';
import type { VoiceWrite } from '@pt/core';
import { useSyncExternalStore } from 'react';

/**
 * The last voice command applied (spec 021 AC18): "Hecho: N cambios" with "Deshacer" for 10 seconds,
 * on the tab the sheet closed onto. `failed`: an undo whose week change could not be saved (it needs
 * the connection, and nothing else was undone), offered again.
 */
export interface VoiceUndo {
  count: number;
  /** The writes that undo the command, stamped at the tap (`restampVoiceWrites`). */
  undo: VoiceWrite[];
  locale: Locale;
  failed: boolean;
}

// Outside React: the sheet applies and closes, the tab screen behind it shows the undo.
let current: VoiceUndo | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<() => void>();

function set(next: VoiceUndo | null): void {
  if (timer) clearTimeout(timer);
  timer = next ? setTimeout(() => set(null), VOICE_COMMAND_LIMITS.undoMs) : null;
  current = next;
  listeners.forEach((listener) => listener());
}

export function offerVoiceUndo(undo: VoiceUndo): void {
  set(undo);
}

export function clearVoiceUndo(): void {
  set(null);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const read = (): VoiceUndo | null => current;

export function useVoiceUndo(): VoiceUndo | null {
  return useSyncExternalStore(subscribe, read, read);
}
