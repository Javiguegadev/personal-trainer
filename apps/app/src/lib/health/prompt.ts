import { useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

/**
 * "Ahora no" on the "Conecta Salud" card of Today (spec 027 D35): it hides the card until the user comes
 * back to the app, never for good. In memory only.
 */
let hidden = false;
const listeners = new Set<() => void>();

function set(next: boolean) {
  if (next === hidden) return;
  hidden = next;
  for (const listener of listeners) listener();
}

AppState.addEventListener('change', (state) => {
  if (state === 'background') set(false);
});

export const hideHealthPrompt = () => set(true);

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const getSnapshot = () => hidden;

export function useHealthPromptHidden(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
